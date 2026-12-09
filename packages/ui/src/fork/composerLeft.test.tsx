import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { useUIStore } from '@/stores/useUIStore';

import { leftToInboxFork } from './composerLeft';
import { useForkSidebarViewStore } from './sidebarView';
import { useInboxFrameFocus } from './useInboxFrameFocus';

const dom = new Window({ url: 'http://host.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();

let root: Root | null = null;
let pane: HTMLElement;
let frame: HTMLIFrameElement;
let editor: HTMLElement;
let pinnedEditor: HTMLElement;

const shown = (element: Element) => Object.defineProperty(element, 'getClientRects', { configurable: true, value: () => [new DOMRect(0, 0, 10, 10)] });

const Sidebar: React.FC = () => {
  const paneRef = React.useRef<HTMLElement | null>(pane);
  useInboxFrameFocus(true, paneRef);
  return null;
};

const emptyComposer = { text: '', hasContent: false, mode: 'normal', popupOpen: false, mobile: false };

const press = (init: KeyboardEventInit, composer = emptyComposer, target: HTMLElement = editor) => {
  const event = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true, ...init });
  let moved = false;
  target.addEventListener('keydown', (keydown) => { moved = leftToInboxFork(keydown, composer); }, { once: true });
  act(() => { target.dispatchEvent(event); });
  return { moved, prevented: event.defaultPrevented };
};

beforeAll(() => {
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage, KeyboardEvent: dom.KeyboardEvent,
    MutationObserver: dom.MutationObserver, Element: dom.Element, DOMRect: dom.DOMRect, IS_REACT_ACT_ENVIRONMENT: true,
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
  pane = document.createElement('div');
  pane.setAttribute('data-fork-inbox-pane', '');
  frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  shown(frame);
  pane.append(frame);
  const main = document.createElement('div');
  main.setAttribute('data-chat-column', 'main');
  editor = document.createElement('div');
  editor.tabIndex = 0;
  main.append(editor);
  const pinned = document.createElement('div');
  pinned.setAttribute('data-chat-column', 'pinned');
  pinnedEditor = document.createElement('div');
  pinned.append(pinnedEditor);
  document.body.append(pane, main, pinned);
  useUIStore.setState({ isSidebarOpen: true });
  useForkSidebarViewStore.setState({ view: 'inbox' });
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

describe('← from the composer', () => {
  test('from an empty composer moves the keyboard to the sidebar Inbox, as ⌘. does', () => {
    const before = useForkSidebarViewStore.getState().frameFocusRequest;
    expect(press({})).toEqual({ moved: true, prevented: true });
    expect(useForkSidebarViewStore.getState().frameFocusRequest).toBe(before + 1);
    expect(document.activeElement).toBe(frame);
  });

  test('moves the caret as usual while the composer holds anything', () => {
    for (const composer of [
      { ...emptyComposer, text: 'a' },
      { ...emptyComposer, text: ' ' },
      { ...emptyComposer, hasContent: true },
      { ...emptyComposer, mode: 'shell' },
      { ...emptyComposer, mode: 'btw' },
    ]) expect(press({}, composer)).toEqual({ moved: false, prevented: false });
    expect(document.activeElement).toBe(editor);
  });

  test('leaves the key alone with a popup, during IME, with modifiers, on the phone and in a pinned column', () => {
    expect(press({}, { ...emptyComposer, popupOpen: true }).moved).toBe(false);
    expect(press({ isComposing: true }).moved).toBe(false);
    expect(press({ keyCode: 229 }).moved).toBe(false);
    for (const modifier of ['shiftKey', 'altKey', 'ctrlKey', 'metaKey']) expect(press({ [modifier]: true }).moved).toBe(false);
    expect(press({ repeat: true }).moved).toBe(false);
    expect(press({}, { ...emptyComposer, mobile: true }).moved).toBe(false);
    expect(press({}, emptyComposer, pinnedEditor).moved).toBe(false);
    expect(press({ key: 'ArrowRight' }).moved).toBe(false);
    expect(document.activeElement).toBe(editor);
  });

  test('leaves the key alone when the Inbox is not shown in the sidebar or a dialog owns the keys', () => {
    act(() => useForkSidebarViewStore.setState({ view: 'sessions' }));
    expect(press({}).moved).toBe(false);
    act(() => useForkSidebarViewStore.setState({ view: 'inbox' }));
    act(() => useUIStore.setState({ isSidebarOpen: false }));
    expect(press({}).moved).toBe(false);
    act(() => useUIStore.setState({ isSidebarOpen: true }));
    Object.defineProperty(frame, 'getClientRects', { configurable: true, value: () => [] });
    expect(press({}).moved).toBe(false);
    shown(frame);
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    shown(dialog);
    document.body.append(dialog);
    expect(press({}).moved).toBe(false);
    dialog.remove();
    expect(press({}).moved).toBe(true);
  });
});
