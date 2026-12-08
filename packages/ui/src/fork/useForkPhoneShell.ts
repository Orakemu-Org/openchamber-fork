import React from 'react';

import { useSessionUIStore } from '@/sync/session-ui-store';

import { goHome, isHomeOpen, useForkHomeStore } from './home';
import { useInboxFrameChannel } from './inboxFrameChannel';
import { useInboxOnPhone } from './phoneInbox';
import { useForkHome } from './useForkHome';

const noKeysOwnedElsewhere = () => false;

export const homeOnReturn = (scene: { openAtLaunch: boolean; homeOpen: boolean; threadOpen: boolean; draftOpen: boolean }): boolean => (
  scene.openAtLaunch && !scene.homeOpen && !scene.threadOpen && !scene.draftOpen
);

export const useForkPhoneShell = () => {
  const available = useInboxOnPhone();
  useForkHome(available, noKeysOwnedElsewhere, false);
  const noPane = React.useRef<HTMLElement | null>(null);
  useInboxFrameChannel(available, noPane, 'phone');

  React.useEffect(() => {
    if (!available) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const sessions = useSessionUIStore.getState();
      const goes = homeOnReturn({
        openAtLaunch: useForkHomeStore.getState().settings.openAtLaunch,
        homeOpen: isHomeOpen(),
        threadOpen: sessions.currentSessionId !== null,
        draftOpen: sessions.newSessionDraft.open,
      });
      if (goes) goHome();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [available]);
};
