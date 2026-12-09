import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';

import { PluginPane } from '@/components/layout/PluginPane';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { I18nProvider } from '@/lib/i18n';
import { adoptRelayTunnel, deactivateRelayTunnel } from '@/lib/relay/runtime-tunnel';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { getDefaultTheme } from '@/lib/theme/themes';
import { SyncProvider } from '@/sync/sync-context';

import { homeFrame } from './inboxFrames';
import { noteEventStreamReady } from './relayDocuments';

const relay = { relayUrl: 'wss://relay.test', serverId: 'home-document', hostEncPubJwk: {} };
const runtimeKey = 'server:home-document';
const inbox = (revision: number): InstalledGuest => ({
  id: 'inbox', name: 'Inbox', icon: 'inbox-2', version: '0.3.0', revision, entry: 'panel/index.html', pageEntry: 'panel/index.html',
  capabilities: { requested: [], granted: [] },
});
const other: InstalledGuest = { ...inbox(0), id: 'other', name: 'Other' };

const reads: string[] = [];
const inlined = (script: string) => `base64,${btoa(script)}`;
let scriptBody = 'window.version = 1;';
const answer = (input: string | URL | Request): Response => {
  const path = new URL(input instanceof Request ? input.url : String(input), 'http://host.test').pathname;
  if (path.endsWith('/panel/index.html')) {
    reads.push(path);
    return new Response('<html><head></head><body><script src="main.js"></script></body></html>', { headers: { 'content-type': 'text/html' } });
  }
  if (path.endsWith('/panel/main.js')) {
    reads.push(path);
    return new Response(scriptBody, { headers: { 'content-type': 'text/javascript' } });
  }
  if (path === '/api/session-warming') return Response.json({ revision: 0, enabled: false, minutes: 0, sessions: [] });
  if (path.endsWith('/event') || path.endsWith('/events')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
  return Response.json({ data: [] });
};

const dom = new Window({ url: 'http://host.test', settings: { disableIframePageLoading: true } });
const originals = new Map<string, PropertyDescriptor | undefined>();
let root: Root;
let container: HTMLElement;

const theme = getDefaultTheme(false);
const themeContext: ThemeContextValue = {
  currentTheme: theme, availableThemes: [theme], customThemeIds: [], setTheme: () => {}, customThemesLoading: false,
  reloadCustomThemes: async () => {}, importTheme: async () => theme, deleteImportedTheme: async () => {},
  isSystemPreference: false, setSystemPreference: () => {}, themeMode: 'light', setThemeMode: () => {},
  lightThemeId: theme.metadata.id, darkThemeId: theme.metadata.id, setLightThemePreference: () => {}, setDarkThemePreference: () => {},
};
const sdk = OpenCode.make({ baseUrl: 'http://host.test', fetch: async (input) => answer(input) });

const shownDocument = (): string | null => container.querySelector('iframe')?.getAttribute('srcdoc') || null;

const showPage = async (guestId: string | null): Promise<string | null> => {
  await act(async () => {
    root.render(
      <I18nProvider><ThemeSystemContext.Provider value={themeContext}>
        <SyncProvider sdk={sdk} directory="/project">
          {guestId ? <PluginPane key={guestId} mode={`plugin:${guestId}`} surface="page" item={null} /> : null}
        </SyncProvider>
      </ThemeSystemContext.Provider></I18nProvider>,
    );
  });
  for (let flush = 0; flush < 100 && guestId && !shownDocument(); flush += 1) {
    await act(async () => { await Promise.resolve(); });
  }
  return shownDocument();
};

beforeAll(() => {
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    getComputedStyle: dom.getComputedStyle.bind(dom), CustomEvent: dom.CustomEvent, MessageEvent: dom.MessageEvent,
    DOMParser: dom.DOMParser, MutationObserver: dom.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  spyOn(globalThis, 'fetch').mockImplementation(async (input) => answer(input));
  adoptRelayTunnel(relay, {
    fetch: async (input) => answer(input),
    openWebSocket() { throw new Error('unused'); },
    getStatus: () => ({ state: 'connected' }),
    subscribeStatus: () => () => undefined,
    retry: () => undefined,
    close: () => undefined,
  });
  switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey, relay });
  useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
  useGuestsStore.getState().replaceCatalog([inbox(0), other], runtimeKey);
  container = document.createElement('div');
  container.setAttribute('data-fork-home', '');
  document.body.append(container);
  root = createRoot(container);
});

afterAll(async () => {
  await act(async () => root.unmount());
  deactivateRelayTunnel();
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  await dom.happyDOM.close();
});

describe('the home page document over the relay', () => {
  test('home opened again shows the kept document and reads nothing', async () => {
    const first = await showPage('inbox');
    expect(first).toContain(inlined('window.version = 1;'));
    expect(reads).toEqual(['/api/guests/inbox/panel/index.html', '/api/guests/inbox/panel/main.js']);
    await showPage(null);
    expect(await showPage('inbox')).toBe(first);
    expect(reads).toHaveLength(2);
    expect(homeFrame()).toBe(container.querySelector('iframe'));
  });

  test('a new revision of the extension reads its files again', async () => {
    await showPage(null);
    scriptBody = 'window.version = 2;';
    useGuestsStore.getState().replaceCatalog([inbox(1), other], runtimeKey);
    expect(await showPage('inbox')).toContain(inlined('window.version = 2;'));
    expect(reads).toHaveLength(4);
  });

  test('another extension never gets the Inbox document', async () => {
    await showPage(null);
    scriptBody = 'window.version = "other";';
    expect(await showPage('other')).toContain(inlined('window.version = "other";'));
    expect(reads.slice(4)).toEqual(['/api/guests/other/panel/index.html', '/api/guests/other/panel/main.js']);
  });

  test('a new connection to the server reads the document again, the same connection does not', async () => {
    await showPage(null);
    noteEventStreamReady('connection-1');
    noteEventStreamReady('connection-1');
    expect(await showPage('inbox')).toContain(inlined('window.version = 2;'));
    expect(reads).toHaveLength(6);
    await showPage(null);
    scriptBody = 'window.version = "after restart";';
    noteEventStreamReady('connection-2');
    expect(await showPage('inbox')).toContain(inlined('window.version = "after restart";'));
    expect(reads).toHaveLength(8);
  });
});
