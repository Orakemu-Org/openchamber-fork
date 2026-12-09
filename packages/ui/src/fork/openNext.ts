import type { CSSProperties } from 'react';
import { create } from 'zustand';

import { toast } from '@/components/ui/toast';
import { openGuestSession } from '@/lib/guests/workspace';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { isChatCoveredByPage } from '@/stores/ui/navigationActions';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getAllSyncSessionMap } from '@/sync/sync-refs';

import { returnKeyboardToChat } from './forkFocus';
import { keysOwnedElsewhere } from './keysOwned';

export const OPEN_NEXT_DELAY_MS = { min: 500, max: 5_000 } as const;

export const OPEN_NEXT_CLASS = 'fork-open-next';

const TOAST_STYLE: CSSProperties = {};

const STAY_BUTTON = `.${OPEN_NEXT_CLASS} [data-fork-stay], .${OPEN_NEXT_CLASS} [data-button]`;

type OpenNextRequest = { sessionId: string; title: string; left: number; delayMs: number };

type CancelReason = 'stay' | 'key' | 'input' | 'click' | 'navigation' | 'replaced' | 'inbox' | 'dialog' | 'unavailable';

export type OpenNextResult = { outcome: 'opened' } | { outcome: 'cancelled'; reason: CancelReason };

export type OpenNextNotice = {
  key: number;
  slot: HTMLElement;
  title: string;
  left: number;
  totalMs: number;
  remainingMs: number;
  since: number | null;
};

export const useOpenNextNoticeStore = create<{ notice: OpenNextNotice | null }>(() => ({ notice: null }));

export const openNextDelay = (ms: number): number => Math.min(OPEN_NEXT_DELAY_MS.max, Math.max(OPEN_NEXT_DELAY_MS.min, Math.round(ms)));

export const openNextText = (request: Pick<OpenNextRequest, 'title' | 'left'>): string => (
  `Next: ${request.title}${request.left > 0 ? ` · ${request.left} need you` : ''}`
);

export const remainingOf = (notice: Pick<OpenNextNotice, 'remainingMs' | 'since'>, now: number): number => (
  notice.since === null ? notice.remainingMs : Math.max(0, notice.remainingMs - (now - notice.since))
);

export const secondsLeft = (remainingMs: number): number => Math.max(1, Math.ceil(remainingMs / 1000));

let pending: { cancel: (reason: CancelReason) => void } | null = null;
let shown = 0;

export const cancelOpenNext = (reason: CancelReason): boolean => {
  const current = pending;
  current?.cancel(reason);
  return current !== null;
};

const canOpen = (sessionId: string): boolean => Boolean(
  (getAllSyncSessionMap().get(sessionId) ?? useGlobalSessionsStore.getState().entityById.get(sessionId))?.directory,
);

const inNotice = (target: EventTarget | null): boolean => target instanceof Element && target.closest(`.${OPEN_NEXT_CLASS}`) !== null;

const shownComposerSlot = (): HTMLElement | null => {
  const ui = useUIStore.getState();
  if (ui.openGuestPageId !== null || isChatCoveredByPage(ui)) return null;
  const slot = document.querySelector<HTMLElement>('[data-chat-column="main"] [data-composer-slot="floating"]');
  const input = slot?.querySelector('[data-chat-input="true"]');
  if (!slot || !input || input.getClientRects().length === 0 || slot.closest('[inert]')) return null;
  return slot;
};

const cancelled = (reason: CancelReason): Promise<OpenNextResult> => Promise.resolve({ outcome: 'cancelled', reason });

export const openNext = (request: OpenNextRequest): Promise<OpenNextResult> => {
  cancelOpenNext('replaced');
  if (keysOwnedElsewhere()) return cancelled('dialog');
  if (!canOpen(request.sessionId)) return cancelled('unavailable');
  const slot = shownComposerSlot();
  return new Promise((resolve) => {
    const key = ++shown;
    const toastId = `${OPEN_NEXT_CLASS}-${key}`;
    const totalMs = openNextDelay(request.delayMs);
    const stops: (() => void)[] = [];
    const holds = new Set<'pointer' | 'focus'>();
    let remaining = totalMs;
    let startedAt = 0;
    let stopTimer: (() => void) | null = null;
    let focusBefore: HTMLElement | null = null;

    const publish = () => {
      if (!slot) return;
      useOpenNextNoticeStore.setState({ notice: {
        key, slot, title: request.title, left: request.left, totalMs, remainingMs: remaining, since: stopTimer ? startedAt : null,
      } });
    };
    const finish = (result: OpenNextResult): boolean => {
      if (pending !== entry) return false;
      pending = null;
      stopTimer?.();
      stopTimer = null;
      for (const stop of stops.splice(0)) stop();
      if (slot) useOpenNextNoticeStore.setState({ notice: null });
      else toast.dismiss(toastId);
      resolve(result);
      return true;
    };
    const entry = { cancel: (reason: CancelReason) => { finish({ outcome: 'cancelled', reason }); } };

    const open = () => {
      stopTimer = null;
      if (keysOwnedElsewhere()) return entry.cancel('dialog');
      if (!canOpen(request.sessionId)) return entry.cancel('unavailable');
      if (!finish({ outcome: 'opened' })) return;
      openGuestSession(request.sessionId);
      onNextFrame(returnKeyboardToChat);
    };
    const run = () => {
      startedAt = performance.now();
      stopTimer = afterDelay(remaining, open);
      publish();
    };
    const hold = () => {
      if (!stopTimer) return;
      stopTimer();
      stopTimer = null;
      remaining = Math.max(0, remaining - (performance.now() - startedAt));
      publish();
    };
    const holdWhile = (reason: 'pointer' | 'focus', on: boolean) => {
      if (on) holds.add(reason);
      else holds.delete(reason);
      if (holds.size > 0) hold();
      else if (!stopTimer && pending === entry) run();
    };

    const toggleStayFocus = () => {
      const stay = document.querySelector<HTMLElement>(STAY_BUTTON);
      if (stay && document.activeElement !== stay) {
        focusBefore = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        stay.focus();
        return;
      }
      const back = focusBefore;
      focusBefore = null;
      if (back?.isConnected) back.focus();
      else returnKeyboardToChat();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        entry.cancel('stay');
        return;
      }
      if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        toggleStayFocus();
        return;
      }
      if ((event.key === 'Enter' || event.key === ' ') && inNotice(event.target)) return;
      entry.cancel('key');
    };
    const onInput = () => entry.cancel('input');
    const onPointerDown = (event: PointerEvent) => {
      if (!inNotice(event.target)) entry.cancel('click');
    };
    const onPointerOver = (event: PointerEvent) => holdWhile('pointer', inNotice(event.target));
    const onFocusIn = (event: FocusEvent) => holdWhile('focus', inNotice(event.target));
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('input', onInput, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('focusin', onFocusIn, true);
    stops.push(
      () => window.removeEventListener('keydown', onKey, true),
      () => document.removeEventListener('input', onInput, true),
      () => window.removeEventListener('pointerdown', onPointerDown, true),
      () => window.removeEventListener('pointerover', onPointerOver, true),
      () => document.removeEventListener('focusin', onFocusIn, true),
      useSessionUIStore.subscribe((state, previous) => {
        if (state.currentSessionId !== previous.currentSessionId || state.newSessionDraft.open !== previous.newSessionDraft.open) entry.cancel('navigation');
      }),
      useUIStore.subscribe((state, previous) => {
        if (state.openGuestPageId !== previous.openGuestPageId || state.isSettingsDialogOpen !== previous.isSettingsDialogOpen
          || state.isCommandPaletteOpen !== previous.isCommandPaletteOpen) entry.cancel('navigation');
      }),
    );

    pending = entry;
    if (!slot) {
      toast.info(openNextText(request), {
        id: toastId,
        duration: Infinity,
        className: `oc-toast-timed ${OPEN_NEXT_CLASS}`,
        style: Object.assign({}, TOAST_STYLE, { '--oc-toast-duration': `${remaining}ms` }),
        action: { label: 'Stay', onClick: () => entry.cancel('stay') },
        onDismiss: () => entry.cancel('stay'),
      });
    }
    run();
  });
};
