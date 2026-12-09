import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { Session } from '@/lib/opencode/model';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { GLOBAL_SESSION_TAB_SCOPE, useSessionTabsStore } from '@/stores/useSessionTabsStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';

import { listenToFrameEvents } from './frameEvents';
import { sessionTabStates, watchSessionTabsForInbox } from './sessionTabs';

const dom = new Window({ url: 'http://host.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();

const session = (id: string, directory: string): Session => ({
  id, projectID: 'p1', directory, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
});

const scopeOf = (directory: string) => `${getRuntimeKey()}|${directory}`;

beforeAll(async () => {
  for (const [key, value] of Object.entries({ window: dom, document: dom.document, localStorage: dom.localStorage })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  await useSessionTabsStore.persist.rehydrate();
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
  useUIStore.setState({ sessionTabsEnabled: true, sessionTabsPerWorkspace: false });
  useGlobalSessionsStore.setState({ entityById: new Map([
    ['ses_a1', session('ses_a1', '/work/a')], ['ses_a2', session('ses_a2', '/work/a')],
    ['ses_b1', session('ses_b1', '/work/b')], ['ses_c1', session('ses_c1', '/work/c')],
  ]) });
  useSessionTabsStore.setState({ scope: GLOBAL_SESSION_TAB_SCOPE, tabIds: ['ses_a1'], previewTabId: null, sets: {} });
});

describe('which sessions have an open tab', () => {
  test('with one tab strip for every folder, a session is open or closed', () => {
    expect(sessionTabStates(['ses_a1', 'ses_a2', 'ses_unloaded'])).toEqual({ open: ['ses_a1'], closed: ['ses_a2', 'ses_unloaded'] });
    useSessionTabsStore.getState().closeTab('ses_a1');
    expect(sessionTabStates(['ses_a1'])).toEqual({ open: [], closed: ['ses_a1'] });
  });

  test('with tabs per folder, only folders this window has shown tabs for are judged', () => {
    useUIStore.setState({ sessionTabsPerWorkspace: true });
    useSessionTabsStore.setState({
      scope: scopeOf('/work/a'), tabIds: ['ses_a1'],
      sets: { [scopeOf('/work/b')]: { tabIds: [], previewTabId: null } },
    });
    expect(sessionTabStates(['ses_a1', 'ses_a2', 'ses_b1', 'ses_c1', 'ses_unloaded'])).toEqual({ open: ['ses_a1'], closed: ['ses_a2', 'ses_b1'] });
  });

  test('with tabs off nothing is judged', () => {
    useUIStore.setState({ sessionTabsEnabled: false });
    expect(sessionTabStates(['ses_a1', 'ses_a2'])).toEqual({ open: [], closed: [] });
  });

  test('tells the Inbox frames that asked once per change of the tabs', async () => {
    const wrapper = document.createElement('div');
    wrapper.setAttribute('data-fork-inbox-pane', '');
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    wrapper.append(frame);
    document.body.append(wrapper);
    const events: (string | undefined)[] = [];
    Object.defineProperty(frame, 'contentWindow', { value: { postMessage: (message: { event?: string }) => { events.push(message.event); } } });
    listenToFrameEvents(frame, ['tabs-changed']);
    const stop = watchSessionTabsForInbox();
    useSessionTabsStore.getState().ensureTab('ses_a2');
    useSessionTabsStore.getState().closeTab('ses_a1');
    await Promise.resolve();
    expect(events).toEqual(['tabs-changed']);
    useSessionTabsStore.getState().closeTab('ses_unknown');
    useUIStore.setState({ sessionTabsEnabled: false });
    await Promise.resolve();
    expect(events).toEqual(['tabs-changed', 'tabs-changed']);
    stop();
    useUIStore.setState({ sessionTabsEnabled: true });
    await Promise.resolve();
    expect(events).toHaveLength(2);
  });
});
