import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { Toaster } from 'sonner';

import type { Session } from '@/lib/opencode/model';
import { answerRenderedPage } from '@/lib/renderPageAnswer';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { listenToFrameEvents } from './frameEvents';
import { useInboxFrameChannel } from './inboxFrameChannel';
import { INBOX_FRAME_CHANNEL } from './inboxFrames';
import { cancelOpenNext, OPEN_NEXT_DELAY_MS, openNext, openNextDelay, type OpenNextResult } from './openNext';
import { composerSentFork, ownerAnsweredFork } from './ownerSent';
import { ForkOpenNextNotice } from './ForkOpenNextNotice';

const dom = new Window({ url: 'http://host.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();

type Posted = { channel?: string; v?: number; event?: string; payload?: { sessionId?: string; kind?: string }; replyTo?: string; result?: unknown };

let root: Root | null = null;

const session = (id: string): Session => ({
  id, projectID: 'p1', directory: '/work/a', title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
});

const advance = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

const settled = async (result: Promise<OpenNextResult>, ms: number): Promise<OpenNextResult | 'pending'> => {
  let value: OpenNextResult | 'pending' = 'pending';
  void result.then((outcome) => { value = outcome; });
  advance(ms);
  await act(async () => { await Promise.resolve(); });
  return value;
};

const start = (request: Parameters<typeof openNext>[0]): Promise<OpenNextResult> => {
  let result: Promise<OpenNextResult> = Promise.resolve({ outcome: 'cancelled', reason: 'unavailable' });
  act(() => { result = openNext(request); });
  return result;
};

const inboxFrame = (container: string) => {
  const wrapper = document.createElement('div');
  wrapper.setAttribute(container, '');
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  wrapper.append(frame);
  document.body.append(wrapper);
  const posts: Posted[] = [];
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: { postMessage: (message: Posted) => { posts.push(message); } } });
  return { frame, posts };
};

const Harness = () => {
  const pane = React.useRef<HTMLElement | null>(null);
  useInboxFrameChannel(true, pane, 'desktop');
  return <><Toaster /><ForkOpenNextNotice /></>;
};

beforeAll(() => {
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage, sessionStorage: dom.sessionStorage,
    KeyboardEvent: dom.KeyboardEvent, PointerEvent: dom.PointerEvent, InputEvent: dom.InputEvent, Event: dom.Event, MouseEvent: dom.MouseEvent, CustomEvent: dom.CustomEvent,
    MutationObserver: dom.MutationObserver, Element: dom.Element, HTMLElement: dom.HTMLElement, DOMRect: dom.DOMRect,
    getComputedStyle: dom.getComputedStyle.bind(dom), matchMedia: dom.matchMedia.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = new URL(input instanceof Request ? input.url : String(input), 'http://host.test').pathname;
    return Response.json(path === '/api/fs/home' ? { home: '/home/test' } : {});
  });
});

afterAll(async () => {
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  await dom.happyDOM.close();
});

beforeEach(async () => {
  document.body.innerHTML = '';
  useProjectsStore.setState({ projects: [{ id: 'p1', path: '/work/a' }], activeProjectId: 'p1' });
  useGlobalSessionsStore.setState({ entityById: new Map([['ses_next', session('ses_next')], ['ses_other', session('ses_other')]]) });
  useSessionUIStore.setState({ currentSessionId: 'ses_done' });
  useUIStore.setState({ openGuestPageId: null, isSettingsDialogOpen: false, isCommandPaletteOpen: false });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root?.render(<React.StrictMode><Harness /></React.StrictMode>));
});

afterEach(async () => {
  await act(async () => {
    cancelOpenNext('navigation');
    root?.unmount();
  });
  root = null;
});

describe('message-sent', () => {
  test('reaches only the Inbox frames that asked for it', () => {
    const sidebar = inboxFrame('data-fork-inbox-pane');
    const home = inboxFrame('data-fork-home');
    const quiet = inboxFrame('data-fork-inbox-panel');
    const stranger = inboxFrame('data-chat-column');
    expect(listenToFrameEvents(sidebar.frame, ['message-sent', 'nonsense'])).toEqual(['message-sent']);
    listenToFrameEvents(home.frame, ['message-sent']);
    listenToFrameEvents(stranger.frame, ['message-sent']);
    composerSentFork({ sessionId: 'ses_done', btw: false, queuedOnly: false });
    const sent = { channel: INBOX_FRAME_CHANNEL, v: 2, event: 'message-sent', payload: { sessionId: 'ses_done', kind: 'message' } };
    expect(sidebar.posts).toEqual([sent]);
    expect(home.posts).toEqual([sent]);
    expect(quiet.posts).toEqual([]);
    expect(stranger.posts).toEqual([]);
  });

  test('names questions and permissions the owner answered, and nothing else the composer sends', () => {
    const sidebar = inboxFrame('data-fork-inbox-pane');
    listenToFrameEvents(sidebar.frame, ['message-sent']);
    ownerAnsweredFork('ses_child', 'question');
    ownerAnsweredFork('ses_child', 'permission');
    composerSentFork({ sessionId: 'ses_done', btw: true, queuedOnly: false });
    composerSentFork({ sessionId: 'ses_done', btw: false, queuedOnly: true });
    composerSentFork({ sessionId: null, btw: false, queuedOnly: false });
    expect(sidebar.posts.map((post) => post.payload)).toEqual([
      { sessionId: 'ses_child', kind: 'question' },
      { sessionId: 'ses_child', kind: 'permission' },
    ]);
    listenToFrameEvents(sidebar.frame, []);
    ownerAnsweredFork('ses_child', 'question');
    expect(sidebar.posts).toHaveLength(2);
  });

  test('a successful answer to a blocking page tells Inbox, even while the turn is running', async () => {
    const sidebar = inboxFrame('data-fork-inbox-pane');
    listenToFrameEvents(sidebar.frame, ['message-sent']);
    const answer = { sessionId: 'ses_done', callId: 'call_question', summary: 'Continue', data: null };
    await answerRenderedPage(answer, { blocksTurn: false });
    await answerRenderedPage({ sessionId: answer.sessionId, callId: answer.callId, notDrawn: ['Invalid program'] }, { blocksTurn: true });
    spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ error: 'Already answered' }, { status: 409 }));
    await expect(answerRenderedPage(answer, { blocksTurn: true })).rejects.toThrow('Already answered');
    expect(sidebar.posts).toEqual([]);

    await answerRenderedPage(answer, { blocksTurn: true });
    expect(sidebar.posts.map((post) => post.payload)).toEqual([{ sessionId: 'ses_done', kind: 'question' }]);
  });
});

describe('open-next', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  const request = { sessionId: 'ses_next', title: 'Tidy the exports', left: 3, delayMs: 0 };

  test('waits at least 500 ms and at most 5 s, then opens the thread', async () => {
    expect([openNextDelay(0), openNextDelay(2_000), openNextDelay(60_000), openNextDelay(-5)]).toEqual([500, 2_000, 5_000, 500]);
    expect(OPEN_NEXT_DELAY_MS).toEqual({ min: 500, max: 5_000 });
    const result = start(request);
    expect(await settled(result, 300)).toBe('pending');
    expect(document.body.textContent).toContain('Tidy the exports');
    expect(document.body.textContent).toContain('· 3 need you');
    expect(await settled(result, 400)).toEqual({ outcome: 'opened' });
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_next');
  });

  test('is cancelled by a key, input, a click elsewhere, a thread switch, another page, Stay and the Inbox', async () => {
    const cases: [() => void, string][] = [
      [() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })), 'key'],
      [() => document.body.dispatchEvent(new InputEvent('input', { bubbles: true })), 'input'],
      [() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 'click'],
      [() => useSessionUIStore.setState({ currentSessionId: 'ses_other' }), 'navigation'],
      [() => useUIStore.setState({ openGuestPageId: 'inbox' }), 'navigation'],
      [() => { cancelOpenNext('inbox'); }, 'inbox'],
      [() => document.querySelector<HTMLButtonElement>('[data-fork-stay]')?.click(), 'stay'],
    ];
    for (const [cancel, reason] of cases) {
      useSessionUIStore.setState({ currentSessionId: 'ses_done' });
      useUIStore.setState({ openGuestPageId: null });
      const result = start(request);
      advance(50);
      act(cancel);
      expect(await settled(result, 600)).toEqual({ outcome: 'cancelled', reason });
      expect(useSessionUIStore.getState().currentSessionId).not.toBe('ses_next');
    }
  });

  test('a click on its own toast does not cancel it', async () => {
    const result = start(request);
    advance(50);
    const toast = document.querySelector('.fork-open-next');
    expect(toast).not.toBeNull();
    act(() => { toast?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
    expect(await settled(result, 600)).toEqual({ outcome: 'opened' });
  });

  test('holds its countdown while the pointer rests on it', async () => {
    const result = start(request);
    advance(50);
    act(() => { document.querySelector('.fork-open-next')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); });
    expect(await settled(result, 700)).toBe('pending');
    act(() => { document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); });
    expect(await settled(result, 600)).toEqual({ outcome: 'opened' });
  });

  test('a new request replaces the pending one', async () => {
    const first = start(request);
    const second = start({ ...request, sessionId: 'ses_other', title: 'Other' });
    expect(await first).toEqual({ outcome: 'cancelled', reason: 'replaced' });
    expect(await settled(second, 700)).toEqual({ outcome: 'opened' });
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_other');
  });

  test('a focused Inbox frame can open exactly the host preview; stale messages cannot open again', async () => {
    const sidebar = inboxFrame('data-fork-inbox-pane');
    const home = inboxFrame('data-fork-home');
    const send = async (frame: HTMLIFrameElement, id: string, action: string, payload: Record<string, string | number>) => {
      await act(async () => {
        const event = new Event('message');
        Object.defineProperties(event, {
          source: { value: frame.contentWindow },
          data: { value: { channel: INBOX_FRAME_CHANNEL, v: 2, id, action, payload } },
        });
        window.dispatchEvent(event);
      });
    };
    const next = { ...request, fromSessionId: 'ses_done', delayMs: 5_000 };
    await send(sidebar.frame, 'preview', 'open-next', next);
    await send(home.frame, 'key', 'countdown-key', { key: 'next', sessionId: 'ses_done' });
    expect(sidebar.posts.find((post) => post.replyTo === 'preview')?.result).toEqual({ outcome: 'opened' });
    expect(home.posts.find((post) => post.replyTo === 'key')?.result).toEqual({ handled: true });
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_next');
    await send(home.frame, 'late-key', 'countdown-key', { key: 'next', sessionId: 'ses_done' });
    await send(home.frame, 'late-preview', 'open-next', next);
    expect(home.posts.find((post) => post.replyTo === 'late-key')?.result).toEqual({ handled: true });
    expect(home.posts.find((post) => post.replyTo === 'late-preview')?.result).toEqual({ outcome: 'cancelled', reason: 'navigation' });
    expect(document.querySelector('[data-fork-go]')).toBeNull();
  });

  test('never starts under a dialog, or for a thread this window cannot open', async () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    Object.defineProperty(dialog, 'getClientRects', { value: () => [new DOMRect(0, 0, 10, 10)] });
    document.body.append(dialog);
    expect(await openNext(request)).toEqual({ outcome: 'cancelled', reason: 'dialog' });
    dialog.remove();
    expect(await openNext({ ...request, sessionId: 'ses_gone' })).toEqual({ outcome: 'cancelled', reason: 'unavailable' });
  });
});

describe('open-next above the composer', () => {
  const request = { sessionId: 'ses_next', title: 'Tidy the exports', left: 3, delayMs: 2_000 };
  let column: HTMLElement;
  let slot: HTMLElement;
  let editor: HTMLElement;

  const composer = () => {
    column = document.createElement('div');
    column.setAttribute('data-chat-column', 'main');
    slot = document.createElement('div');
    slot.setAttribute('data-composer-slot', 'floating');
    const input = document.createElement('div');
    input.setAttribute('data-chat-input', 'true');
    Object.defineProperty(input, 'getClientRects', { value: () => [new DOMRect(0, 0, 600, 80)] });
    editor = document.createElement('div');
    editor.tabIndex = 0;
    input.append(editor);
    slot.append(input);
    column.append(slot);
    document.body.append(column);
    editor.focus();
  };
  const notice = () => slot.querySelector<HTMLElement>('.fork-open-next');
  const countdown = () => slot.querySelector('[data-fork-countdown]')?.textContent;
  const key = (init: KeyboardEventInit, target: Element = document.activeElement ?? document.body) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    act(() => { target.dispatchEvent(event); });
    return event;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    composer();
  });
  afterEach(() => { jest.useRealTimers(); });

  test('sits in the composer slot above the composer, reserves its height and leaves the toast corner empty', async () => {
    const result = start(request);
    advance(10);
    expect(notice()?.textContent).toContain('Opening');
    expect(notice()?.textContent).toContain('Tidy the exports');
    expect(notice()?.textContent).toContain('· 3 need you');
    expect(document.querySelector('[data-sonner-toast]')).toBeNull();
    expect(column.style.getPropertyValue('--fork-open-next-reserve')).not.toBe('');
    expect(await settled(result, 2_100)).toEqual({ outcome: 'opened' });
    expect(notice()).toBeNull();
    expect(column.style.getPropertyValue('--fork-open-next-reserve')).toBe('');
  });

  test('falls back to the toast when no composer shows', async () => {
    column.remove();
    const result = start(request);
    advance(10);
    expect(document.querySelector('[data-sonner-toast] .fork-open-next')?.textContent).toContain('Tidy the exports');
    expect(document.querySelector('[data-sonner-toast] [role="status"]')?.textContent).toContain('Escape or Stay keeps this thread.');
    expect(await settled(result, 2_100)).toEqual({ outcome: 'opened' });
  });

  test('Tab can leave the toast when there is no composer to return to', async () => {
    editor.blur();
    column.remove();
    const result = start(request);
    advance(10);
    act(() => { document.querySelector<HTMLButtonElement>('[data-fork-go]')?.focus(); });
    expect(document.activeElement?.hasAttribute('data-fork-go')).toBe(true);
    expect(key({ key: 'Tab' }).defaultPrevented).toBe(false);
    act(() => {
      const other = document.createElement('button');
      document.body.append(other);
      other.focus();
    });
    expect(await settled(result, 2_100)).toEqual({ outcome: 'opened' });
  });

  test('counts down the seconds left', async () => {
    const result = start(request);
    advance(10);
    expect(countdown()).toBe('in 2 s');
    advance(1_000);
    expect(countdown()).toBe('in 1 s');
    expect(await settled(result, 1_100)).toEqual({ outcome: 'opened' });
  });

  test('holds while the pointer rests on it and resumes where it was', async () => {
    const result = start(request);
    advance(1_000);
    act(() => { notice()?.querySelector('[role="status"]')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); });
    expect(await settled(result, 5_000)).toBe('pending');
    expect(countdown()).toBe('in 1 s');
    act(() => { document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); });
    expect(await settled(result, 900)).toBe('pending');
    expect(await settled(result, 200)).toEqual({ outcome: 'opened' });
  });

  test('Tab and Shift+Tab traverse both buttons and return to the composer; Stay restores composer focus', async () => {
    const result = start(request);
    advance(500);
    expect(key({ key: 'Tab' }).defaultPrevented).toBe(true);
    expect(document.activeElement?.hasAttribute('data-fork-stay')).toBe(true);
    expect(await settled(result, 5_000)).toBe('pending');
    key({ key: 'Tab' });
    expect(document.activeElement?.hasAttribute('data-fork-go')).toBe(true);
    key({ key: 'Tab' });
    expect(document.activeElement).toBe(editor);
    key({ key: 'Tab', shiftKey: true });
    expect(document.activeElement?.hasAttribute('data-fork-go')).toBe(true);
    key({ key: 'Tab', shiftKey: true });
    expect(document.activeElement?.hasAttribute('data-fork-stay')).toBe(true);
    act(() => { slot.querySelector<HTMLButtonElement>('[data-fork-stay]')?.click(); });
    expect(await settled(result, 0)).toEqual({ outcome: 'cancelled', reason: 'stay' });
    expect(document.activeElement).toBe(editor);
  });

  for (const surface of ['composer', 'toast']) {
    test(`Go to next in the ${surface} opens the preview immediately and only once`, async () => {
      if (surface === 'toast') column.remove();
      const result = start(request);
      advance(10);
      const go = document.querySelector<HTMLButtonElement>('[data-fork-go]');
      expect(go?.textContent).toContain('Go to next');
      expect(document.querySelector('[data-fork-stay] kbd')?.textContent).toBe('Esc');
      act(() => { go?.click(); });
      expect(await settled(result, 0)).toEqual({ outcome: 'opened' });
      expect(useSessionUIStore.getState().currentSessionId).toBe('ses_next');
      act(() => { useSessionUIStore.setState({ currentSessionId: 'ses_other' }); go?.click(); });
      advance(5_100);
      expect(useSessionUIStore.getState().currentSessionId).toBe('ses_other');
    });
  }

  test('the physical Next needs me chord opens the preview before the global handler can jump', async () => {
    const result = start(request);
    advance(10);
    expect(document.activeElement).toBe(editor);
    key({ key: 'Control' });
    key({ key: 'Shift', ctrlKey: true });
    let globalJumps = 0;
    const globalJump = () => { globalJumps += 1; };
    window.addEventListener('keydown', globalJump);
    const chord = key({ key: '>', code: 'Period', ctrlKey: true, shiftKey: true });
    window.removeEventListener('keydown', globalJump);
    expect(chord.defaultPrevented).toBe(true);
    expect(globalJumps).toBe(0);
    expect(await settled(result, 0)).toEqual({ outcome: 'opened' });
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_next');
  });

  test('Escape keeps the thread and reaches nothing else, so it neither goes home nor reaches the composer', async () => {
    const result = start(request);
    advance(10);
    const afterward: string[] = [];
    const bubble = (event: KeyboardEvent) => afterward.push(event.key);
    window.addEventListener('keydown', bubble);
    editor.addEventListener('keydown', bubble);
    const escape = key({ key: 'Escape' }, editor);
    window.removeEventListener('keydown', bubble);
    expect(escape.defaultPrevented).toBe(true);
    expect(afterward).toEqual([]);
    expect(await settled(result, 0)).toEqual({ outcome: 'cancelled', reason: 'stay' });
    expect(useUIStore.getState().openGuestPageId).toBeNull();
  });

  test('with reduced motion keeps the text countdown and drops the line', async () => {
    const reduced = spyOn(globalThis, 'matchMedia').mockImplementation((query: string) => ({
      matches: query.includes('reduce'), media: query, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    }));
    const result = start(request);
    advance(10);
    expect(countdown()).toBe('in 2 s');
    expect(slot.querySelector('[data-fork-countdown-line]')).toBeNull();
    act(() => { cancelOpenNext('navigation'); });
    await result;
    reduced.mockRestore();
    const plain = start(request);
    advance(10);
    expect(slot.querySelector('[data-fork-countdown-line]')).not.toBeNull();
    act(() => { cancelOpenNext('navigation'); });
    await plain;
  });
});
