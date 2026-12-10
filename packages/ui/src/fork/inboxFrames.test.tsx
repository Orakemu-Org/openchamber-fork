import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { useUIStore } from '@/stores/useUIStore';
import { useBackgroundShellsStore, type TrackedShell } from '@/sync/background-shells';
import { useExtensionWaitsStore, type ExtensionWait } from '@/sync/extension-waits';

import { useForkHomeStore } from './home';
import { useInboxFrameChannel } from './inboxFrameChannel';
import { ForkInboxPanelMark } from './ForkInboxPanelMark';
import { homeFrame, INBOX_FRAME_CHANNEL, inboxFrameOf } from './inboxFrames';
import { INBOX_GUEST_ID, INBOX_PANEL_MODE } from './inboxGuest';
import { createNumberKeys, mountedInboxFrame } from './inboxNumbers';
import { useForkSidebarViewStore } from './sidebarView';

const dom = new Window({ url: 'http://host.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();

type Posted = { channel?: string; v?: number; id?: string; action?: string; payload?: object; event?: string; replyTo?: string; ok?: boolean; result?: object };

const posts = new Map<HTMLIFrameElement, Posted[]>();

const frame = (sandbox: string | null): HTMLIFrameElement => {
  const element = document.createElement('iframe');
  element.title = 'Inbox';
  if (sandbox !== null) element.setAttribute('sandbox', sandbox);
  Object.defineProperty(element, 'getClientRects', { value: () => [new DOMRect(0, 0, 10, 10)] });
  return element;
};

const record = (element: HTMLIFrameElement) => {
  const sent: Posted[] = [];
  posts.set(element, sent);
  const stand = { postMessage: (message: Posted) => { sent.push(message); } };
  Object.defineProperty(element, 'contentWindow', { configurable: true, value: stand });
};

const inside = (attributes: Record<string, string>, child: Element, parent: Element = document.body): HTMLElement => {
  const wrapper = document.createElement('div');
  for (const [name, value] of Object.entries(attributes)) wrapper.setAttribute(name, value);
  wrapper.append(child);
  parent.append(wrapper);
  return wrapper;
};

const Channel: React.FC<{ pane: React.RefObject<HTMLElement | null>; device: 'desktop' | 'phone' }> = ({ pane, device }) => {
  useInboxFrameChannel(true, pane, device);
  return null;
};

const ALL_REQUESTS: Posted[] = [
  { action: 'hello' },
  { action: 'return-focus' },
  { action: 'switch-view' },
  { action: 'new-thread' },
  { action: 'go-home' },
  { action: 'worktree-names' },
  { action: 'get-usage' },
  { action: 'open-usage' },
  { action: 'rename', payload: { sessionId: 'ses_1', title: 'Taken' } },
  { action: 'rename-task', payload: { directory: '/work/a', title: 'Taken' } },
  { action: 'home-settings', payload: { set: { escapeGoesHome: false, openAtLaunch: false } } },
  { action: 'page-status', payload: { text: 'Taken', attention: true } },
  { action: 'page-events', payload: { events: ['new-list'] } },
  { action: 'background-activity' },
  { action: 'open-draft', payload: { projectId: 'p1', worktree: true } },
  { action: 'list-skills', payload: { directory: '/work/a', text: '$writer' } },
];

const send = async (from: HTMLIFrameElement, data: Posted) => {
  await act(async () => {
    window.dispatchEvent(new MessageEvent('message', { data, source: from.contentWindow }));
    await new Promise((resolve) => queueMicrotask(() => resolve(null)));
  });
};

let root: Root | null = null;
let main: HTMLElement;
let sidebarPane: HTMLElement;
let sidebarFrame: HTMLIFrameElement;
let home: HTMLIFrameElement;
let transcriptFake: HTMLIFrameElement;
let dialogFake: HTMLIFrameElement;
let receivedFake: HTMLIFrameElement;
let browserFake: HTMLIFrameElement;
let agentPageFake: HTMLIFrameElement;

const render = async (element: React.ReactElement) => {
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(element));
  return container;
};

beforeAll(() => {
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    MutationObserver: dom.MutationObserver, CustomEvent: dom.CustomEvent, Event: dom.Event, MessageEvent: dom.MessageEvent,
    KeyboardEvent: dom.KeyboardEvent, DOMRect: dom.DOMRect, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
});

afterAll(async () => {
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  await dom.happyDOM.close();
});

beforeEach(() => {
  document.body.innerHTML = '';
  posts.clear();
  main = document.createElement('main');
  document.body.append(main);
  transcriptFake = frame('allow-scripts');
  agentPageFake = frame('allow-scripts allow-forms');
  const transcript = inside({ 'data-chat-column': 'main' }, transcriptFake, main);
  transcript.append(agentPageFake);
  home = frame('allow-scripts');
  inside({ 'data-fork-home': '' }, home, main);
  dialogFake = frame('allow-scripts');
  inside({ 'data-slot': 'dialog-content' }, dialogFake);
  receivedFake = frame(null);
  browserFake = frame('allow-scripts allow-forms allow-same-origin allow-popups');
  inside({}, receivedFake);
  inside({}, browserFake);
  sidebarFrame = frame('allow-scripts');
  sidebarPane = inside({ 'data-fork-inbox-pane': '' }, sidebarFrame);
  for (const element of document.querySelectorAll('iframe')) record(element);
  useForkHomeStore.setState({ settings: { openAtLaunch: true, escapeGoesHome: true } });
  useForkSidebarViewStore.setState({ view: 'inbox', frameEvent: null });
  useUIStore.setState({ openGuestPageId: INBOX_GUEST_ID, isSidebarOpen: true });
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
});

describe('Inbox frames', () => {
  test('a frame titled like the Inbox outside the fork\'s containers is refused for every action', async () => {
    await render(<Channel pane={{ current: sidebarPane }} device="desktop" />);
    for (const fake of [transcriptFake, agentPageFake, dialogFake, receivedFake, browserFake]) {
      for (const request of ALL_REQUESTS) await send(fake, { channel: INBOX_FRAME_CHANNEL, v: 2, id: 'r1', ...request });
      await send(fake, { channel: INBOX_FRAME_CHANNEL, v: 1, action: 'switch-view' });
      expect(posts.get(fake)).toEqual([]);
    }
    expect(useForkHomeStore.getState().settings).toEqual({ openAtLaunch: true, escapeGoesHome: true });
    expect(useForkSidebarViewStore.getState().view).toBe('inbox');
    expect(useUIStore.getState().openGuestPageId).toBe(INBOX_GUEST_ID);
  });

  test('a fork container around a transcript or a dialog does not let its frames in', () => {
    const nested = frame('allow-scripts');
    const transcript = inside({ 'data-chat-column': 'main' }, nested);
    inside({ 'data-fork-inbox-panel': '' }, transcript);
    expect(inboxFrameOf(nested.contentWindow)).toBeNull();
  });

  test('home focus and the number keys find home\'s frame, never a same-titled frame before it in main', () => {
    expect(homeFrame()).toBe(home);
    expect(mountedInboxFrame()).toBe(home);
    const keys = createNumberKeys(false);
    keys.keydown(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    keys.keydown(new KeyboardEvent('keydown', { key: '3', code: 'Digit3', ctrlKey: true }));
    expect(posts.get(home)?.map((message) => message.event)).toEqual(['numbers', 'numbers', 'open-number']);
    for (const fake of [transcriptFake, agentPageFake, dialogFake, receivedFake, browserFake]) expect(posts.get(fake)).toEqual([]);
  });

  test('the sidebar pane, home and the rail panel still answer on the desktop', async () => {
    const rail = frame('allow-scripts');
    const container = await render(
      <>
        <Channel pane={{ current: sidebarPane }} device="desktop" />
        <ForkInboxPanelMark mode={INBOX_PANEL_MODE}><div ref={(node) => { if (node && !node.contains(rail)) node.append(rail); }} /></ForkInboxPanelMark>
      </>,
    );
    record(rail);
    expect(container.querySelector('[data-fork-inbox-panel]')).not.toBeNull();
    for (const real of [sidebarFrame, home, rail]) {
      await send(real, { channel: INBOX_FRAME_CHANNEL, v: 2, id: 'h1', action: 'hello' });
      expect(posts.get(real)?.[0]).toMatchObject({ replyTo: 'h1', ok: true, result: { version: 2 } });
    }
    await send(home, { channel: INBOX_FRAME_CHANNEL, v: 2, id: 's1', action: 'home-settings', payload: { set: { escapeGoesHome: false } } });
    expect(useForkHomeStore.getState().settings.escapeGoesHome).toBe(false);
  });

  test('another extension\'s rail panel gets no mark', async () => {
    const container = await render(<ForkInboxPanelMark mode="plugin:tracker"><span /></ForkInboxPanelMark>);
    expect(container.querySelector('[data-fork-inbox-panel]')).toBeNull();
  });

  test('the phone\'s home and drawer frames still answer', async () => {
    const phoneHome = frame('allow-scripts');
    inside({ 'data-fork-phone-home': '' }, phoneHome);
    record(phoneHome);
    await render(<Channel pane={{ current: null }} device="phone" />);
    for (const real of [phoneHome, sidebarFrame]) {
      await send(real, { channel: INBOX_FRAME_CHANNEL, v: 2, id: 'p1', action: 'page-status', payload: { text: '2 need you', attention: true } });
      expect(posts.get(real)?.[0]).toMatchObject({ replyTo: 'p1', ok: true });
    }
    await send(transcriptFake, { channel: INBOX_FRAME_CHANNEL, v: 2, id: 'p2', action: 'hello' });
    expect(posts.get(transcriptFake)).toEqual([]);
  });

  for (const device of ['desktop', 'phone'] as const) {
    test(`shares only active shells and armed script counts with the Inbox frame that asks (${device})`, async () => {
      const shell = (id: string, sessionID: string, background: boolean): TrackedShell => ({
        id, sessionID, directory: '/work/example', command: 'example-command', file: '/work/example/output', startedAt: 1, background,
      });
      const foreground = shell('shell-c', 'ses_b', false);
      const active = [shell('shell-a', 'ses_a', true), shell('shell-b', 'ses_a', true), foreground];
      const script: ExtensionWait = {
        waitId: 'watch-a', sessionID: 'ses_a', directory: '/work/example', source: 'script',
        extension: 'OpenChamber', title: 'Script', label: null, args: { code: 'example script', minutes: 30 }, startedAt: 1, status: 'waiting',
      };
      const timer: ExtensionWait = { ...script, waitId: 'timer-a', sessionID: 'ses_b', source: 'timer' };
      try {
        await render(<Channel pane={{ current: sidebarPane }} device={device} />);
        await act(async () => {
          useBackgroundShellsStore.setState({ byId: new Map(active.map((entry) => [entry.id, entry])) });
          useExtensionWaitsStore.setState({ bySession: new Map([['ses_a', [script]], ['ses_b', [timer]]]) });
        });
        await send(sidebarFrame, { channel: INBOX_FRAME_CHANNEL, v: 2, id: 'background', action: 'background-activity' });
        const snapshots = () => posts.get(sidebarFrame)?.filter((message) => message.event === 'background-activity');
        expect(snapshots()).toEqual([{ channel: INBOX_FRAME_CHANNEL, v: 2, event: 'background-activity', payload: [['ses_a', 2, 0, 1]] }]);
        expect(posts.get(home)).toEqual([]);
        await act(async () => useBackgroundShellsStore.setState({ byId: new Map([[foreground.id, foreground]]) }));
        await act(async () => useExtensionWaitsStore.setState({ bySession: new Map([['ses_a', [{ ...script, status: 'waking' }]], ['ses_b', [timer]]]) }));
        expect(snapshots()?.map((message) => message.payload)).toEqual([[['ses_a', 2, 0, 1]], [['ses_a', 0, 0, 1]], []]);
        expect(posts.get(home)).toEqual([]);
      } finally {
        useBackgroundShellsStore.setState({ byId: new Map() });
        useExtensionWaitsStore.setState({ bySession: new Map() });
      }
    });
  }


  test('a pending new-thread event goes to the sidebar pane\'s hello only', async () => {
    await render(<Channel pane={{ current: sidebarPane }} device="desktop" />);
    act(() => useForkSidebarViewStore.getState().sendFrameEvent('new-thread'));
    posts.get(sidebarFrame)?.splice(0);
    await send(home, { channel: INBOX_FRAME_CHANNEL, v: 2, id: 'h1', action: 'hello' });
    expect(posts.get(home)?.[0]).toMatchObject({ result: { pending: [] } });
    await send(sidebarFrame, { channel: INBOX_FRAME_CHANNEL, v: 2, id: 'h2', action: 'hello' });
    expect(posts.get(sidebarFrame)?.[0]).toMatchObject({ result: { pending: ['new-thread'] } });
  });
});
