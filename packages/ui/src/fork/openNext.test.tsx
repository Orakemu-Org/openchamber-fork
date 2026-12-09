import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { Toaster } from 'sonner';

import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { listenToFrameEvents } from './frameEvents';
import { INBOX_FRAME_CHANNEL } from './inboxFrames';
import { cancelOpenNext, OPEN_NEXT_DELAY_MS, openNext, openNextDelay, openNextText, type OpenNextResult } from './openNext';
import { composerSentFork, ownerAnsweredFork } from './ownerSent';

const dom = new Window({ url: 'http://host.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();

type Posted = { channel?: string; v?: number; event?: string; payload?: { sessionId?: string; kind?: string } };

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
  await act(async () => root?.render(<Toaster />));
});

afterEach(async () => {
  cancelOpenNext('navigation');
  await act(async () => root?.unmount());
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
});

describe('open-next', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  const request = { sessionId: 'ses_next', title: 'Tidy the exports', left: 3, delayMs: 0 };

  test('waits at least 500 ms and at most 5 s, then opens the thread', async () => {
    expect([openNextDelay(0), openNextDelay(2_000), openNextDelay(60_000), openNextDelay(-5)]).toEqual([500, 2_000, 5_000, 500]);
    expect(OPEN_NEXT_DELAY_MS).toEqual({ min: 500, max: 5_000 });
    const result = openNext(request);
    expect(await settled(result, 300)).toBe('pending');
    expect(document.body.textContent).toContain('Next: Tidy the exports · 3 need you');
    expect(await settled(result, 400)).toEqual({ outcome: 'opened' });
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_next');
  });

  test('says how many need the owner only when some do', () => {
    expect(openNextText({ title: 'Tidy', left: 0 })).toBe('Next: Tidy');
  });

  test('is cancelled by a key, input, a click elsewhere, a thread switch, another page, Stay and the Inbox', async () => {
    const cases: [() => void, string][] = [
      [() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' })), 'key'],
      [() => document.body.dispatchEvent(new InputEvent('input', { bubbles: true })), 'input'],
      [() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 'click'],
      [() => useSessionUIStore.setState({ currentSessionId: 'ses_other' }), 'navigation'],
      [() => useUIStore.setState({ openGuestPageId: 'inbox' }), 'navigation'],
      [() => { cancelOpenNext('inbox'); }, 'inbox'],
      [() => Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Stay')?.click(), 'stay'],
    ];
    for (const [cancel, reason] of cases) {
      useSessionUIStore.setState({ currentSessionId: 'ses_done' });
      useUIStore.setState({ openGuestPageId: null });
      const result = openNext(request);
      advance(50);
      act(cancel);
      expect(await settled(result, 600)).toEqual({ outcome: 'cancelled', reason });
      expect(useSessionUIStore.getState().currentSessionId).not.toBe('ses_next');
    }
  });

  test('a click on its own toast does not cancel it', async () => {
    const result = openNext(request);
    advance(50);
    const toast = document.querySelector('.fork-open-next');
    expect(toast).not.toBeNull();
    act(() => { toast?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
    expect(await settled(result, 600)).toEqual({ outcome: 'opened' });
  });

  test('holds its countdown while the pointer rests on it', async () => {
    const result = openNext(request);
    advance(50);
    act(() => { document.querySelector('.fork-open-next')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); });
    expect(await settled(result, 700)).toBe('pending');
    act(() => { document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); });
    expect(await settled(result, 600)).toEqual({ outcome: 'opened' });
  });

  test('a new request replaces the pending one', async () => {
    const first = openNext(request);
    const second = openNext({ ...request, sessionId: 'ses_other', title: 'Other' });
    expect(await first).toEqual({ outcome: 'cancelled', reason: 'replaced' });
    expect(await settled(second, 700)).toEqual({ outcome: 'opened' });
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses_other');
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
