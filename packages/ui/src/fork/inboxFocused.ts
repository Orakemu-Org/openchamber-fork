import { useSessionUIStore } from '@/sync/session-ui-store';

import { postFrameEventTo } from './frameEvents';
import { isSidebarPaneFrame } from './inboxFrames';
import { useForkSidebarViewStore } from './sidebarView';

export type InboxFocusedBy = 'shortcut' | 'composer-arrow';

const LATE_OPT_IN_MS = 5_000;

let announced: { by: InboxFocusedBy; sessionId: string | null; request: number; at: number } | null = null;

export const noteInboxFocusRequest = (by: InboxFocusedBy): void => {
  announced = {
    by,
    sessionId: useSessionUIStore.getState().currentSessionId,
    request: useForkSidebarViewStore.getState().frameFocusRequest,
    at: Date.now(),
  };
};

const announceTo = (frame: HTMLIFrameElement): void => {
  const pending = announced;
  if (!pending || pending.request !== useForkSidebarViewStore.getState().frameFocusRequest || !isSidebarPaneFrame(frame)) return;
  if (postFrameEventTo(frame, 'inbox-focused', { by: pending.by, sessionId: pending.sessionId })) announced = null;
};

export const announceInboxFocus = (frame: HTMLIFrameElement): void => announceTo(frame);

export const announceAfterOptIn = (frame: HTMLIFrameElement): void => {
  if (announced && Date.now() - announced.at <= LATE_OPT_IN_MS && document.activeElement === frame) announceTo(frame);
};
