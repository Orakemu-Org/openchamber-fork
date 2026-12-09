import { isVSCodeRuntime } from '@/lib/desktop';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { GLOBAL_SESSION_TAB_SCOPE, useSessionTabsStore } from '@/stores/useSessionTabsStore';
import { sessionTabScopeFor } from '@/lib/sessionTabScope';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { getAllSyncSessionMap } from '@/sync/sync-refs';

import { postFrameEvent } from './frameEvents';

export type SessionTabsReply = { open: string[]; closed: string[] };

const tabsShown = (): boolean => (
  useUIStore.getState().sessionTabsEnabled && !isVSCodeRuntime() && useSessionTabsStore.persist.hasHydrated()
);

const directoryOf = (sessionId: string): string | null => (
  (getAllSyncSessionMap().get(sessionId) ?? useGlobalSessionsStore.getState().entityById.get(sessionId))?.directory ?? null
);

const tabsOfScope = (scope: string): readonly string[] | null => {
  const tabs = useSessionTabsStore.getState();
  return scope === tabs.scope ? tabs.tabIds : tabs.sets[scope]?.tabIds ?? null;
};

const tabsHolding = (sessionId: string): readonly string[] | null => {
  if (!useUIStore.getState().sessionTabsPerWorkspace) return tabsOfScope(GLOBAL_SESSION_TAB_SCOPE);
  const scope = sessionTabScopeFor(getRuntimeKey(), directoryOf(sessionId));
  return scope ? tabsOfScope(scope) : null;
};

export const sessionTabStates = (sessionIds: readonly string[]): SessionTabsReply => {
  const reply: SessionTabsReply = { open: [], closed: [] };
  if (!tabsShown()) return reply;
  for (const sessionId of new Set(sessionIds)) {
    const tabs = tabsHolding(sessionId);
    if (tabs) reply[tabs.includes(sessionId) ? 'open' : 'closed'].push(sessionId);
  }
  return reply;
};

const tabsSignature = (): string => {
  const ui = useUIStore.getState();
  const tabs = useSessionTabsStore.getState();
  return JSON.stringify([tabsShown(), ui.sessionTabsPerWorkspace, tabs.scope, tabs.tabIds, Object.entries(tabs.sets).map(([scope, set]) => [scope, set.tabIds])]);
};

export const watchSessionTabsForInbox = (): (() => void) => {
  let last = tabsSignature();
  let queued = false;
  const changed = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const next = tabsSignature();
      if (next === last) return;
      last = next;
      postFrameEvent('tabs-changed', {});
    });
  };
  const stops = [
    useSessionTabsStore.subscribe(changed),
    useUIStore.subscribe((state, previous) => {
      if (state.sessionTabsEnabled !== previous.sessionTabsEnabled || state.sessionTabsPerWorkspace !== previous.sessionTabsPerWorkspace) changed();
    }),
    useSessionTabsStore.persist.onFinishHydration(changed),
  ];
  return () => {
    for (const stop of stops) stop();
  };
};
