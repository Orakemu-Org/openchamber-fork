// Fork test: Escape never stops a running agent; Control-Option-X does, once.
// The mount follows useKeyboardShortcuts.test.tsx (upstream), whose double-Escape
// case fails on purpose in the fork (fork/README.md).
import { expect, test } from 'bun:test';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { opencodeClient } from '@/lib/opencode/client';
import { SyncProvider } from '@/sync/sync-context';

const directory = '/workspace/stop-key-test';

async function withShortcutsMounted(run: (requests: string[], waitForRequest: (pathFragment: string) => Promise<void>) => Promise<void>) {
  const dom = new Window({ url: 'http://shortcut.test' });
  const requests: string[] = [];
  const requestListeners = new Map<string, () => void>();
  const waitForRequest = (pathFragment: string) => new Promise<void>((resolve) => {
    requestListeners.set(pathFragment, resolve);
  });
  const fetchResponse = async (request: Request | URL | string) => {
    const path = new URL(request instanceof Request ? request.url : request.toString(), 'http://shortcut.test').pathname;
    requests.push(path);
    for (const [fragment, resolve] of requestListeners) {
      if (path.includes(fragment)) {
        requestListeners.delete(fragment);
        resolve();
      }
    }
    if (path.endsWith('/event')) {
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    }
    const data = path === '/api/session-warming' ? { revision: 0, enabled: false, minutes: 0, sessions: [] }
      : path === '/api/fs/home' ? { home: '/home/stop-key-test' }
      : path.endsWith('/location')
      ? { directory, project: { id: 'project', directory, canonical: directory } }
      : path.endsWith('/vcs') ? { data: { branch: { current: 'main', default: 'main' } } }
      : path.endsWith('/session/active') ? { data: {} }
      : path.endsWith('/config') || path.endsWith('/project') ? [] : { data: [] };
    return Response.json(data);
  };
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement, Node: dom.Node, Event: dom.Event,
    KeyboardEvent: dom.KeyboardEvent, CustomEvent: dom.CustomEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: fetchResponse,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  opencodeClient.reconnectToRuntimeBaseUrl();
  const sdk = OpenCode.make({ baseUrl: 'https://shortcut.test', fetch: fetchResponse });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);

  function ShortcutOwner() {
    useKeyboardShortcuts();
    return null;
  }

  try {
    await act(async () => root.render(
      <ThemeSystemProvider>
        <SyncProvider sdk={sdk} directory={directory}><ShortcutOwner /></SyncProvider>
      </ThemeSystemProvider>,
    ));
    await run(requests, waitForRequest);
  } finally {
    await act(async () => root.unmount());
    document.body.replaceChildren();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    opencodeClient.reconnectToRuntimeBaseUrl();
    await dom.happyDOM.close();
  }
}

test('Escape never stops a running chat; Control-Option-X stops it once, from the composer or anywhere in the window', async () => {
  await withShortcutsMounted(async (requests, waitForRequest) => {
    const column = document.createElement('div');
    column.dataset.chatColumn = 'pinned';
    column.dataset.chatSessionId = 'ses_pinned';
    column.dataset.chatWorking = 'true';
    document.body.append(column);
    const chatInput = document.createElement('div');
    chatInput.dataset.chatInput = 'true';
    const composer = document.createElement('div');
    composer.className = 'cm-content';
    composer.tabIndex = 0;
    chatInput.append(composer);
    column.append(chatInput);
    const panelButton = document.createElement('button');
    column.append(panelButton);

    const press = async (target: HTMLElement, init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      await act(async () => { target.dispatchEvent(event); await Promise.resolve(); });
      return event;
    };
    const escape = { key: 'Escape', code: 'Escape' };
    // Option-X types "≈" on a Mac keyboard; the binding matches the physical key.
    const stopKey = { key: '≈', code: 'KeyX', ctrlKey: true, altKey: true };
    const aborts = () => requests.filter((path) => path.includes('ses_pinned')).length;

    for (const target of [composer, composer, panelButton, composer, composer]) {
      expect((await press(target, escape)).defaultPrevented).toBe(false);
    }
    expect(aborts()).toBe(0);

    expect((await press(composer, { ...stopKey, shiftKey: true })).defaultPrevented).toBe(false);
    expect((await press(composer, { key: '.', code: 'Period', metaKey: true })).defaultPrevented).toBe(false);
    expect(aborts()).toBe(0);

    const fromComposer = waitForRequest('ses_pinned');
    expect((await press(composer, stopKey)).defaultPrevented).toBe(true);
    await act(async () => { await fromComposer; });
    expect(aborts()).toBe(1);

    const fromPanel = waitForRequest('ses_pinned');
    expect((await press(panelButton, stopKey)).defaultPrevented).toBe(true);
    await act(async () => { await fromPanel; });
    expect(aborts()).toBe(2);

    column.dataset.chatWorking = 'false';
    expect((await press(composer, stopKey)).defaultPrevented).toBe(false);
    expect(aborts()).toBe(2);
  });
});
