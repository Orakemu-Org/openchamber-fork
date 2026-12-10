import { create } from 'zustand';

import { openGuestSession } from '@/lib/guests/workspace';
import { isIMECompositionEvent } from '@/lib/ime';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { isChatCoveredByPage } from '@/stores/ui/navigationActions';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getAllSyncSessionMap } from '@/sync/sync-refs';

import { returnKeyboardToChat } from './forkFocus';
import { matchForkShortcut } from './forkShortcuts';
import { keysOwnedElsewhere } from './keysOwned';

export const OPEN_NEXT_DELAY_MS = { min: 500, max: 5_000 } as const;

export const OPEN_NEXT_CLASS = 'fork-open-next';

type OpenNextRequest = { sessionId: string; title: string; left: number; delayMs: number };

type CancelReason = 'stay' | 'key' | 'input' | 'click' | 'navigation' | 'replaced' | 'inbox' | 'dialog' | 'unavailable';

export type OpenNextResult = { outcome: 'opened' } | { outcome: 'cancelled'; reason: CancelReason };

export type OpenNextNotice = {
  key: number;
  slot: HTMLElement | null;
  title: string;
  left: number;
  totalMs: number;
  remainingMs: number;
  since: number | null;
  stay: () => void;
  go: () => void;
};

export const useOpenNextNoticeStore = create<{ notice: OpenNextNotice | null }>(() => ({ notice: null }));

export const openNextDelay = (ms: number): number => Math.min(OPEN_NEXT_DELAY_MS.max, Math.max(OPEN_NEXT_DELAY_MS.min, Math.round(ms)));

export const remainingOf = (notice: Pick<OpenNextNotice, 'remainingMs' | 'since'>, now: number): number => (
  notice.since === null ? notice.remainingMs : Math.max(0, notice.remainingMs - (now - notice.since))
);

export const secondsLeft = (remainingMs: number): number => Math.max(1, Math.ceil(remainingMs / 1000));

let pending: { cancel: (reason: CancelReason) => void; go: () => void } | null = null;
let shown = 0;

export const cancelOpenNext = (reason: CancelReason): boolean => {
  const current = pending;
  current?.cancel(reason);
  return current !== null;
};

export const openNextNow = (): boolean => {
  const current = pending;
  current?.go();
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
    const totalMs = openNextDelay(request.delayMs);
    const stops: (() => void)[] = [];
    const holds = new Set<'pointer' | 'focus'>();
    let remaining = totalMs;
    let startedAt = 0;
    let stopTimer: (() => void) | null = null;
    let focusBefore = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const publish = () => {
      useOpenNextNoticeStore.setState({ notice: {
        key, slot, title: request.title, left: request.left, totalMs, remainingMs: remaining, since: stopTimer ? startedAt : null,
        stay, go: open,
      } });
    };
    const finish = (result: OpenNextResult): boolean => {
      if (pending !== entry) return false;
      pending = null;
      stopTimer?.();
      stopTimer = null;
      for (const stop of stops.splice(0)) stop();
      useOpenNextNoticeStore.setState({ notice: null });
      resolve(result);
      return true;
    };
    const restoreFocus = () => {
      const active = document.activeElement;
      if (focusBefore?.isConnected && focusBefore !== document.body) focusBefore.focus();
      else if (slot) returnKeyboardToChat();
      return document.activeElement !== active;
    };
    const stay = () => entry.cancel('stay');
    const entry = {
      cancel: (reason: CancelReason) => {
        const restore = reason === 'stay' && inNotice(document.activeElement);
        if (finish({ outcome: 'cancelled', reason }) && restore) restoreFocus();
      },
      go: () => open(),
    };

    const open = () => {
      if (pending !== entry) return;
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

    const moveFocus = (backward: boolean): boolean => {
      const active = document.activeElement;
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(
        `[data-fork-open-next-key="${key}"] [data-fork-open-next-action]`,
      ));
      if (!buttons.length) return false;
      const index = buttons.findIndex((button) => button === active);
      if (index < 0 && active !== document.body && !slot?.contains(active)) return false;
      const next = index < 0 ? (backward ? buttons.length - 1 : 0) : index + (backward ? -1 : 1);
      if (!buttons[next]) return restoreFocus();
      buttons[next].focus();
      return true;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isIMECompositionEvent(event) || keysOwnedElsewhere()) {
        entry.cancel('key');
        return;
      }
      if (matchForkShortcut(event) === 'next-needs-me') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) open();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        entry.cancel('stay');
        return;
      }
      if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
        if (moveFocus(event.shiftKey)) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
      if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta') return;
      if ((event.key === 'Enter' || event.key === ' ') && inNotice(event.target)) return;
      entry.cancel('key');
    };
    const onInput = () => entry.cancel('input');
    const onPointerDown = (event: PointerEvent) => {
      if (!inNotice(event.target)) entry.cancel('click');
    };
    const onPointerOver = (event: PointerEvent) => holdWhile('pointer', inNotice(event.target));
    const onPointerOut = (event: PointerEvent) => holdWhile('pointer', inNotice(event.relatedTarget));
    const onFocusIn = (event: FocusEvent) => {
      if (inNotice(event.target) && !inNotice(event.relatedTarget) && event.relatedTarget instanceof HTMLElement) {
        focusBefore = event.relatedTarget;
      }
      holdWhile('focus', inNotice(event.target));
    };
    const onFocusOut = (event: FocusEvent) => holdWhile('focus', inNotice(event.relatedTarget));
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('compositionstart', onInput, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerover', onPointerOver, true);
    window.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    stops.push(
      () => window.removeEventListener('keydown', onKey, true),
      () => document.removeEventListener('input', onInput, true),
      () => document.removeEventListener('compositionstart', onInput, true),
      () => window.removeEventListener('pointerdown', onPointerDown, true),
      () => window.removeEventListener('pointerover', onPointerOver, true),
      () => window.removeEventListener('pointerout', onPointerOut, true),
      () => document.removeEventListener('focusin', onFocusIn, true),
      () => document.removeEventListener('focusout', onFocusOut, true),
      useSessionUIStore.subscribe((state, previous) => {
        if (state.currentSessionId !== previous.currentSessionId || state.newSessionDraft.open !== previous.newSessionDraft.open) entry.cancel('navigation');
      }),
      useUIStore.subscribe((state, previous) => {
        if (state.openGuestPageId !== previous.openGuestPageId || state.isSettingsDialogOpen !== previous.isSettingsDialogOpen
          || state.isCommandPaletteOpen !== previous.isCommandPaletteOpen) entry.cancel('navigation');
      }),
    );

    pending = entry;
    run();
  });
};
