import { eventMatchesShortcut } from '@/lib/shortcuts';
import { useGuestsStore } from '@/lib/guests/store';
import { useUIStore } from '@/stores/useUIStore';
import { isMacOS } from '@/lib/utils';

import { isHomeOpen } from './home';
import { INBOX_FRAME_CHANNEL } from './inboxFrameChannel';
import { INBOX_GUEST_ID } from './inboxGuest';
import { useForkSidebarViewStore } from './sidebarView';

export const NUMBER_PREFIX = { combo: 'mod', upstreamAction: 'switch_session_tab' } as const;

export const numberOf = (event: KeyboardEvent): number | null => {
  const match = /^Digit([1-9])$/.exec(event.code);
  if (!match || event.repeat) return null;
  return eventMatchesShortcut(event, `mod+${match[1]}`) ? Number(match[1]) : null;
};

export const isModifierAlone = (event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>, mac: boolean): boolean => (
  mac
    ? event.key === 'Meta' && !event.shiftKey && !event.altKey && !event.ctrlKey
    : event.key === 'Control' && !event.shiftKey && !event.altKey && !event.metaKey
);

const isModifierKey = (key: string, mac: boolean): boolean => key === (mac ? 'Meta' : 'Control');

const shown = (frame: HTMLIFrameElement): boolean => frame.getClientRects().length > 0;

const visibleInboxFrame = (): HTMLIFrameElement | null => {
  const name = useGuestsStore.getState().guests.find((guest) => guest.id === INBOX_GUEST_ID)?.name;
  if (isHomeOpen() && name) {
    const home = Array.from(document.querySelectorAll<HTMLIFrameElement>('main iframe')).find((frame) => frame.title === name && shown(frame));
    if (home) return home;
  }
  if (!useUIStore.getState().isSidebarOpen || useForkSidebarViewStore.getState().view !== 'inbox') return null;
  const pane = document.querySelector<HTMLIFrameElement>('[data-fork-inbox-pane] iframe');
  return pane && shown(pane) ? pane : null;
};

export const mountedInboxFrame = (): HTMLIFrameElement | null => {
  const visible = visibleInboxFrame();
  if (visible) return visible;
  const name = useGuestsStore.getState().guests.find((guest) => guest.id === INBOX_GUEST_ID)?.name;
  const home = name ? Array.from(document.querySelectorAll<HTMLIFrameElement>('main iframe')).find((frame) => frame.title === name) : undefined;
  return home ?? document.querySelector<HTMLIFrameElement>('[data-fork-inbox-pane] iframe');
};

export const postInboxEvent = (frame: HTMLIFrameElement, event: string, payload: Record<string, boolean | number | string>) => {
  frame.contentWindow?.postMessage({ channel: INBOX_FRAME_CHANNEL, v: 2, event, payload }, '*');
};

const post = postInboxEvent;

export const createNumberKeys = (mac = isMacOS()) => {
  let held: HTMLIFrameElement | null = null;
  const release = () => {
    if (held) post(held, 'numbers', { held: false });
    held = null;
  };
  return {
    keydown: (event: KeyboardEvent): 'opened' | null => {
      if (isModifierAlone(event, mac) && !event.repeat) {
        const frame = visibleInboxFrame();
        if (!frame) return null;
        if (held !== frame) release();
        held = frame;
        post(frame, 'numbers', { held: true });
        return null;
      }
      const number = numberOf(event);
      if (number === null) {
        release();
        return null;
      }
      const frame = visibleInboxFrame();
      if (!frame) return null;
      release();
      post(frame, 'open-number', { n: number });
      return 'opened';
    },
    keyup: (event: KeyboardEvent) => {
      if (isModifierKey(event.key, mac)) release();
    },
    release,
  };
};
