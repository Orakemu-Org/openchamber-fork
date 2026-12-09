import { INBOX_FRAME_CHANNEL, inboxFrames } from './inboxFrames';

const FRAME_EVENTS = ['message-sent', 'tabs-changed', 'inbox-focused'] as const;

type FrameEvent = (typeof FRAME_EVENTS)[number];

const isFrameEvent = (name: string): name is FrameEvent => FRAME_EVENTS.some((event) => event === name);

const listening = new WeakMap<HTMLIFrameElement, ReadonlySet<FrameEvent>>();

export const listenToFrameEvents = (frame: HTMLIFrameElement, names: readonly string[]): FrameEvent[] => {
  const events = [...new Set(names.filter(isFrameEvent))];
  listening.set(frame, new Set(events));
  return events;
};

type FramePayload = Record<string, string | null>;

export const postFrameEventTo = (frame: HTMLIFrameElement, event: FrameEvent, payload: FramePayload): boolean => {
  if (!listening.get(frame)?.has(event) || !frame.contentWindow) return false;
  frame.contentWindow.postMessage({ channel: INBOX_FRAME_CHANNEL, v: 2, event, payload }, '*');
  return true;
};

export const postFrameEvent = (event: FrameEvent, payload: FramePayload): number => (
  inboxFrames().filter((frame) => postFrameEventTo(frame, event, payload)).length
);
