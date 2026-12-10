import { useBackgroundShellsStore } from '@/sync/background-shells';
import { useExtensionWaitsStore } from '@/sync/extension-waits';

import { INBOX_FRAME_CHANNEL, inboxFrames } from './inboxFrames';

const lastSent = new WeakMap<HTMLIFrameElement, string>();

type Counts = [background: number, unclassified: number, scriptWaits: number];
type Snapshot = [sessionId: string, ...Counts][];

const snapshot = (): Snapshot => {
  const counts = new Map<string, Counts>();
  const countFor = (id: string): Counts => {
    const count: Counts = counts.get(id) ?? [0, 0, 0];
    counts.set(id, count);
    return count;
  };
  for (const [id, waits] of useExtensionWaitsStore.getState().bySession) {
    const waiting = waits.filter((wait) => wait.source === 'script' && wait.status === 'waiting').length;
    if (waiting > 0) countFor(id)[2] = waiting;
  }
  for (const shell of useBackgroundShellsStore.getState().byId.values()) {
    if (!shell.background) continue;
    countFor(shell.sessionID)[shell.backgroundUnconfirmed ? 1 : 0] += 1;
  }
  return [...counts].slice(0, 2_000).map(([id, count]) => [id, ...count]);
};

const send = (frame: HTMLIFrameElement, payload: Snapshot): void => {
  frame.contentWindow?.postMessage({
    channel: INBOX_FRAME_CHANNEL, v: 2, event: 'background-activity', payload,
  }, '*');
};

export const subscribeInboxBackgroundActivity = (frame: HTMLIFrameElement): void => {
  const counts = snapshot();
  lastSent.set(frame, JSON.stringify(counts));
  send(frame, counts);
};

export const watchInboxBackgroundActivity = (): (() => void) => {
  const publish = () => {
    const frames = inboxFrames().filter((frame) => lastSent.has(frame));
    if (frames.length === 0) return;
    const counts = snapshot();
    const signature = JSON.stringify(counts);
    for (const frame of frames) {
      if (lastSent.get(frame) === signature) continue;
      lastSent.set(frame, signature);
      send(frame, counts);
    }
  };
  const stopShells = useBackgroundShellsStore.subscribe((state, previous) => {
    if (state.byId !== previous.byId) publish();
  });
  const stopWaits = useExtensionWaitsStore.subscribe(publish);
  return () => {
    stopShells();
    stopWaits();
  };
};
