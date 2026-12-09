import { afterAll, beforeAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';

import { useGuestsStore } from '@/lib/guests/store';
import { getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { persistLastActiveSession } from '@/sync/last-session-cache';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { isHomeOpen } from './home';
import { useForkHome } from './useForkHome';

const dom = new Window({ url: 'http://host.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();

const Shell: React.FC<{ restoreClosesHome: boolean }> = ({ restoreClosesHome }) => {
  useForkHome(true, () => false, restoreClosesHome);
  return null;
};

const launch = async (runtimeKey: string, restoreClosesHome: boolean): Promise<boolean> => {
  switchRuntimeEndpoint({ apiBaseUrl: `http://${runtimeKey}.test`, runtimeKey });
  useGuestsStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  useGuestsStore.getState().replaceCatalog([{
    id: 'inbox', name: 'Inbox', icon: 'inbox-2', entry: 'panel/index.html', pageEntry: 'panel/index.html',
    capabilities: { requested: [], granted: [] },
  }], getRuntimeKey());
  useUIStore.setState({ openGuestPageId: null });
  useSessionUIStore.setState({ currentSessionId: null });
  useGlobalSessionsStore.setState({ hasLoaded: false, status: 'idle', activeSessions: [] });
  persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_remembered', directory: null });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<Shell restoreClosesHome={restoreClosesHome} />));
  const open = isHomeOpen();
  await act(async () => root.unmount());
  return open;
};

beforeAll(() => {
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    MutationObserver: dom.MutationObserver, CustomEvent: dom.CustomEvent, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true,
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

test('the phone opens home at launch while the remembered thread is still being restored', async () => {
  expect(await launch('phone', false)).toBe(true);
});

test('the desktop waits for the restore, which would close home when it selects the thread', async () => {
  expect(await launch('desktop', true)).toBe(false);
});

const homeFrameAppearsAfter = async (runtimeKey: string, pageEntry: string | undefined, beforeFrame: () => void): Promise<boolean> => {
  switchRuntimeEndpoint({ apiBaseUrl: `http://${runtimeKey}.test`, runtimeKey });
  useGuestsStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  useGuestsStore.getState().replaceCatalog([{
    id: 'inbox', name: 'Inbox', icon: 'inbox-2', entry: 'panel/index.html', pageEntry,
    capabilities: { requested: [], granted: [] },
  }], getRuntimeKey());
  useUIStore.setState({ openGuestPageId: null });
  useSessionUIStore.setState({ currentSessionId: 'ses_open' });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<Shell restoreClosesHome />));
  await act(async () => beforeFrame());
  const home = document.createElement('div');
  home.setAttribute('data-fork-home', '');
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  home.append(frame);
  await act(async () => {
    document.body.append(home);
    await Promise.resolve();
  });
  const focused = document.activeElement === frame;
  await act(async () => root.unmount());
  home.remove();
  container.remove();
  return focused;
};

test('home focuses its frame when the frame comes after home opened', async () => {
  expect(await homeFrameAppearsAfter('focus-open', 'panel/index.html', () => undefined)).toBe(true);
});

test('home stops waiting for its frame once it closes, and never waits without a page', async () => {
  expect(await homeFrameAppearsAfter('focus-closed', 'panel/index.html', () => useUIStore.setState({ openGuestPageId: null }))).toBe(false);
  expect(await homeFrameAppearsAfter('focus-no-page', undefined, () => undefined)).toBe(false);
});
