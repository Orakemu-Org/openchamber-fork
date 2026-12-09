import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { leftToInboxFork } from './composerLeft';
import { focusSidebarInbox } from './forkFocus';
import { useInboxFrameChannel } from './inboxFrameChannel';
import { INBOX_FRAME_CHANNEL } from './inboxFrames';
import { useForkSidebarViewStore } from './sidebarView';
import { useInboxFrameFocus } from './useInboxFrameFocus';

const dom = new Window({ url: 'http://host.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();

type Posted = { event?: string; payload?: { by?: string; sessionId?: string | null }; replyTo?: string };

let root: Root | null = null;
let pane: HTMLElement;
let frame: HTMLIFrameElement;
let editor: HTMLElement;
let posts: Posted[];

const Sidebar: React.FC = () => {
  const paneRef = React.useRef<HTMLElement | null>(pane);
  useInboxFrameFocus(true, paneRef);
  useInboxFrameChannel(true, paneRef, 'desktop');
  return null;
};

const focused = () => posts.filter((post) => post.event === 'inbox-focused').map((post) => post.payload);

const pressLeft = () => {
  editor.addEventListener('keydown', (event) => {
    leftToInboxFork(event, { text: '', hasContent: false, mode: 'normal', popupOpen: false, mobile: false });
  }, { once: true });
  act(() => { editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })); });
};

const optIn = async () => {
  await act(async () => {
    window.dispatchEvent(new MessageEvent('message', {
      data: { channel: INBOX_FRAME_CHANNEL, v: 2, id: 'e1', action: 'frame-events', payload: { events: ['inbox-focused'] } },
      source: frame.contentWindow,
    }));
    await Promise.resolve();
  });
};

beforeAll(() => {
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage, KeyboardEvent: dom.KeyboardEvent,
    MessageEvent: dom.MessageEvent, MutationObserver: dom.MutationObserver, Element: dom.Element, DOMRect: dom.DOMRect,
    IS_REACT_ACT_ENVIRONMENT: true,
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

beforeEach(async () => {
  document.body.innerHTML = '';
  posts = [];
  pane = document.createElement('div');
  pane.setAttribute('data-fork-inbox-pane', '');
  frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  Object.defineProperty(frame, 'getClientRects', { value: () => [new DOMRect(0, 0, 10, 10)] });
  Object.defineProperty(frame, 'contentWindow', { value: { postMessage: (message: Posted) => { posts.push(message); } } });
  pane.append(frame);
  editor = document.createElement('div');
  editor.tabIndex = 0;
  const main = document.createElement('div');
  main.setAttribute('data-chat-column', 'main');
  main.append(editor);
  document.body.append(pane, main);
  useUIStore.setState({ isSidebarOpen: true });
  useForkSidebarViewStore.setState({ view: 'inbox' });
  useSessionUIStore.setState({ currentSessionId: 'ses_open' });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root?.render(<Sidebar />));
  editor.focus();
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
});

describe('inbox-focused', () => {
  test('← from an empty composer tells the opted-in sidebar frame, with the open thread', async () => {
    await optIn();
    pressLeft();
    expect(document.activeElement).toBe(frame);
    expect(focused()).toEqual([{ by: 'composer-arrow', sessionId: 'ses_open' }]);
  });

  test('⌘.\'s path tells it too, with no thread when none is open', async () => {
    await optIn();
    useSessionUIStore.setState({ currentSessionId: null });
    act(() => focusSidebarInbox('shortcut'));
    expect(focused()).toEqual([{ by: 'shortcut', sessionId: null }]);
  });

  test('other focus of the frame tells nothing: the new-thread focus, a popover closing, a click', async () => {
    await optIn();
    act(() => useForkSidebarViewStore.getState().requestFrameFocus());
    expect(document.activeElement).toBe(frame);
    act(() => { editor.focus(); });
    act(() => { frame.focus(); });
    expect(focused()).toEqual([]);
  });

  test('a frame that has not opted in gets nothing, and gets it once when it opts in while still focused', async () => {
    pressLeft();
    expect(focused()).toEqual([]);
    await optIn();
    await optIn();
    expect(focused()).toEqual([{ by: 'composer-arrow', sessionId: 'ses_open' }]);
  });

  test('a later opt-in after the focus moved on, or after another focus request, tells nothing', async () => {
    pressLeft();
    act(() => { editor.focus(); });
    await optIn();
    pressLeft();
    act(() => useForkSidebarViewStore.getState().requestFrameFocus());
    await optIn();
    expect(focused()).toEqual([{ by: 'composer-arrow', sessionId: 'ses_open' }]);
  });
});
