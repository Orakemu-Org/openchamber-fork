import React from 'react';
import { z } from 'zod';

import { useGuestsStore } from '@/lib/guests/store';

import { returnKeyboardToChat, toggleSidebarView } from './forkFocus';
import { INBOX_GUEST_ID } from './inboxGuest';

export const INBOX_FRAME_CHANNEL = 'openchamber-inbox-fork';

export const inboxFrameMessageSchema = z.strictObject({
  channel: z.literal(INBOX_FRAME_CHANNEL),
  v: z.literal(1),
  action: z.enum(['return-focus', 'switch-view']),
});

export const isInboxFrame = (frame: { inPane: boolean; title: string }, inboxName: string | undefined) =>
  frame.inPane || (inboxName !== undefined && frame.title === inboxName);

export const useInboxFrameChannel = (enabled: boolean, paneRef: React.RefObject<HTMLElement | null>) => {
  React.useEffect(() => {
    if (!enabled) return;
    const handleMessage = (event: MessageEvent) => {
      if (event.source === null) return;
      const frame = Array.from(document.querySelectorAll('iframe')).find((candidate) => candidate.contentWindow === event.source);
      const inboxName = useGuestsStore.getState().guests.find((guest) => guest.id === INBOX_GUEST_ID)?.name;
      if (!frame || !isInboxFrame({ inPane: Boolean(paneRef.current?.contains(frame)), title: frame.title }, inboxName)) return;
      const parsed = inboxFrameMessageSchema.safeParse(event.data);
      if (!parsed.success) return;
      if (parsed.data.action === 'return-focus') returnKeyboardToChat();
      else toggleSidebarView();
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [enabled, paneRef]);
};
