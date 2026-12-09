import { INBOX_FRAME_CHANNEL, inboxFrames } from './inboxFrames';

const FRAME_EVENTS = ['message-sent', 'tabs-changed'] as const;

type FrameEvent = (typeof FRAME_EVENTS)[number];

const isFrameEvent = (name: string): name is FrameEvent => FRAME_EVENTS.some((event) => event === name);

const listening = new WeakMap<HTMLIFrameElement, ReadonlySet<FrameEvent>>();

export const listenToFrameEvents = (frame: HTMLIFrameElement, names: readonly string[]): FrameEvent[] => {
  const events = [...new Set(names.filter(isFrameEvent))];
  listening.set(frame, new Set(events));
  return events;
};

export const postFrameEvent = (event: FrameEvent, payload: Record<string, string>): number => {
  let posted = 0;
  for (const frame of inboxFrames()) {
    if (!listening.get(frame)?.has(event)) continue;
    frame.contentWindow?.postMessage({ channel: INBOX_FRAME_CHANNEL, v: 2, event, payload }, '*');
    posted += 1;
  }
  return posted;
};
