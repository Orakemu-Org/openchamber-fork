import React from 'react';

import { useGuestsStore } from '@/lib/guests/store';
import { isIMECompositionEvent } from '@/lib/ime';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { afterDelay } from '@/lib/timing/afterDelay';
import { isChatCoveredByPage } from '@/stores/ui/navigationActions';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { readLastActiveSession } from '@/sync/last-session-cache';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { escapeGoesHome, escapeTargetOf, goHome, isHomeOpen, keepHomeThroughAutoDraft, restoreSidebarAfterHome, useForkHomeStore } from './home';
import { INBOX_GUEST_ID } from './inboxGuest';
import { homeFrame } from './inboxFrames';
import { useRelayDocumentsPerConnection } from './relayDocuments';

const lastSessionRestoreSettled = (): boolean => {
  if (useSessionUIStore.getState().currentSessionId) return true;
  const remembered = readLastActiveSession(getRuntimeKey());
  if (!remembered) return true;
  const sessions = useGlobalSessionsStore.getState();
  return sessions.status === 'error' || (sessions.hasLoaded && !sessions.activeSessions.some((session) => session.id === remembered.sessionId));
};

const HOME_FRAME_WAIT_MS = 10_000;

const useHomeFrameFocus = (enabled: boolean) => {
  const request = useForkHomeStore((state) => state.focusRequest);
  React.useEffect(() => {
    if (!enabled || request === 0) return;
    let focused: HTMLIFrameElement | null = null;
    const refocusAfterLoad = () => {
      if (focused && isHomeOpen()) focused.focus();
    };
    const focusFrame = (): boolean => {
      const frame = homeFrame();
      if (!frame) return false;
      focused = frame;
      frame.addEventListener('load', refocusAfterLoad, { once: true });
      frame.focus();
      return true;
    };
    const waits: (() => void)[] = [];
    const stopWaiting = () => {
      for (const stop of waits.splice(0)) stop();
    };
    if (!focusFrame() && isHomeOpen()) {
      const observer = new MutationObserver(() => {
        if (focusFrame()) stopWaiting();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      const cancelTimeout = afterDelay(HOME_FRAME_WAIT_MS, stopWaiting);
      const unsubscribe = useUIStore.subscribe(() => {
        if (!isHomeOpen()) stopWaiting();
      });
      waits.push(() => observer.disconnect(), cancelTimeout, unsubscribe);
    }
    return () => {
      stopWaiting();
      focused?.removeEventListener('load', refocusAfterLoad);
    };
  }, [enabled, request]);
};

const launchedFor = new Set<string>();

export const useForkHome = (available: boolean, keysOwnedElsewhere: () => boolean, restoreClosesHome: boolean) => {
  const hasHomePage = useGuestsStore((state) => Boolean(state.guests.find((guest) => guest.id === INBOX_GUEST_ID)?.pageEntry));
  useHomeFrameFocus(available && hasHomePage);
  useRelayDocumentsPerConnection();

  React.useEffect(() => {
    const runtime = getRuntimeKey();
    if (!available || launchedFor.has(runtime)) return;
    launchedFor.add(runtime);
    if (!useForkHomeStore.getState().settings.openAtLaunch) {
      restoreSidebarAfterHome();
      return;
    }
    let pending = true;
    const unsubscribers: (() => void)[] = [];
    const goHomeOnceSettled = () => {
      if (!pending || (restoreClosesHome && !lastSessionRestoreSettled())) return;
      pending = false;
      for (const unsubscribe of unsubscribers) unsubscribe();
      goHome();
    };
    unsubscribers.push(useSessionUIStore.subscribe(goHomeOnceSettled), useGlobalSessionsStore.subscribe(goHomeOnceSettled));
    goHomeOnceSettled();
    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
    };
  }, [available, restoreClosesHome]);

  React.useEffect(() => {
    if (!available) return;
    const unsubscribeSession = useSessionUIStore.subscribe((state, prev) => {
      if (!prev.currentSessionId || state.currentSessionId) return;
      const ownerOpenedDraft = state.newSessionDraft.open && state.newSessionDraft !== prev.newSessionDraft;
      if (ownerOpenedDraft) return;
      if (isHomeOpen()) keepHomeThroughAutoDraft();
      else goHome();
    });
    const unsubscribeUI = useUIStore.subscribe((state, prev) => {
      const wasHome = prev.openGuestPageId === INBOX_GUEST_ID;
      const isHome = state.openGuestPageId === INBOX_GUEST_ID;
      if (wasHome && !isHome) restoreSidebarAfterHome();
      else if (isHome && state.isSidebarOpen && !prev.isSidebarOpen) useForkHomeStore.setState({ hiddenByHome: false });
    });
    return () => {
      unsubscribeSession();
      unsubscribeUI();
    };
  }, [available]);

  const keysOwnedRef = React.useRef(keysOwnedElsewhere);
  keysOwnedRef.current = keysOwnedElsewhere;
  React.useEffect(() => {
    if (!available) return;
    let armed: KeyboardEvent | null = null;
    const onCapture = (event: KeyboardEvent) => {
      armed = null;
      if (event.key !== 'Escape' || event.repeat || event.defaultPrevented || isIMECompositionEvent(event)) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const ui = useUIStore.getState();
      const goes = escapeGoesHome({
        setting: useForkHomeStore.getState().settings.escapeGoesHome,
        inboxAvailable: true,
        homeOpen: isHomeOpen(),
        pageOpen: isChatCoveredByPage(ui),
        settingsOpen: ui.isSettingsDialogOpen,
        imagePreviewOpen: ui.isImagePreviewOpen,
        dialogOpen: ui.isCommandPaletteOpen || ui.isHelpDialogOpen,
        keysOwnedElsewhere: keysOwnedRef.current(),
        target: escapeTargetOf(event.target),
      });
      if (goes) armed = event;
    };
    const onBubble = (event: KeyboardEvent) => {
      if (armed !== event) return;
      armed = null;
      if (!event.defaultPrevented) goHome('owner');
    };
    window.addEventListener('keydown', onCapture, true);
    window.addEventListener('keydown', onBubble);
    return () => {
      window.removeEventListener('keydown', onCapture, true);
      window.removeEventListener('keydown', onBubble);
    };
  }, [available]);
};
