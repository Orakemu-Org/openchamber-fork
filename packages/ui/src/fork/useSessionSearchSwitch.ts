import React from 'react';

import { useForkSidebarViewStore } from './sidebarView';

const SESSION_SEARCH_EVENT = 'openchamber:sidebar-session-search';

export const useSessionSearchSwitch = (showingInbox: boolean) => {
  const pendingRef = React.useRef(false);

  React.useEffect(() => {
    if (!showingInbox) return;
    const switchToSessions = () => {
      pendingRef.current = true;
      useForkSidebarViewStore.getState().setView('sessions');
    };
    window.addEventListener(SESSION_SEARCH_EVENT, switchToSessions);
    return () => window.removeEventListener(SESSION_SEARCH_EVENT, switchToSessions);
  }, [showingInbox]);

  React.useEffect(() => {
    if (showingInbox || !pendingRef.current) return;
    pendingRef.current = false;
    window.dispatchEvent(new CustomEvent(SESSION_SEARCH_EVENT));
  }, [showingInbox]);
};
