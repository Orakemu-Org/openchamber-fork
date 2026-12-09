import { postFrameEvent } from './frameEvents';

type OwnerAnswer = 'message' | 'question' | 'permission';

export const ownerAnsweredFork = (sessionId: string | null | undefined, kind: OwnerAnswer): void => {
  if (sessionId) postFrameEvent('message-sent', { sessionId, kind });
};

export const composerSentFork = (send: { sessionId: string | null | undefined; btw: boolean; queuedOnly: boolean }): void => {
  if (!send.btw && !send.queuedOnly) ownerAnsweredFork(send.sessionId, 'message');
};
