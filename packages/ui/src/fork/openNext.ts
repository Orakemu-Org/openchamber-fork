import type { CSSProperties } from 'react';

import { toast } from '@/components/ui/toast';
import { openGuestSession } from '@/lib/guests/workspace';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getAllSyncSessionMap } from '@/sync/sync-refs';

import { returnKeyboardToChat } from './forkFocus';
import { keysOwnedElsewhere } from './keysOwned';

export const OPEN_NEXT_DELAY_MS = { min: 500, max: 5_000 } as const;

const TOAST_CLASS = 'fork-open-next';

const TOAST_STYLE: CSSProperties = {};

type OpenNextRequest = { sessionId: string; title: string; left: number; delayMs: number };

type CancelReason = 'stay' | 'key' | 'input' | 'click' | 'navigation' | 'replaced' | 'inbox' | 'dialog' | 'unavailable';

export type OpenNextResult = { outcome: 'opened' } | { outcome: 'cancelled'; reason: CancelReason };

export const openNextDelay = (ms: number): number => Math.min(OPEN_NEXT_DELAY_MS.max, Math.max(OPEN_NEXT_DELAY_MS.min, Math.round(ms)));

export const openNextText = (request: Pick<OpenNextRequest, 'title' | 'left'>): string => (
  `Next: ${request.title}${request.left > 0 ? ` · ${request.left} need you` : ''}`
);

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

const inToast = (target: EventTarget | null): boolean => target instanceof Element && target.closest(`.${TOAST_CLASS}`) !== null;

const cancelled = (reason: CancelReason): Promise<OpenNextResult> => Promise.resolve({ outcome: 'cancelled', reason });

export const openNext = (request: OpenNextRequest): Promise<OpenNextResult> => {
  cancelOpenNext('replaced');
  if (keysOwnedElsewhere()) return cancelled('dialog');
  if (!canOpen(request.sessionId)) return cancelled('unavailable');
  return new Promise((resolve) => {
    const toastId = `${TOAST_CLASS}-${++shown}`;
    const stops: (() => void)[] = [];
    let remaining = openNextDelay(request.delayMs);
    let startedAt = 0;
    let stopTimer: (() => void) | null = null;

    const finish = (result: OpenNextResult): boolean => {
      if (pending !== entry) return false;
      pending = null;
      stopTimer?.();
      for (const stop of stops.splice(0)) stop();
      toast.dismiss(toastId);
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
    };
    const hold = () => {
      if (!stopTimer) return;
      stopTimer();
      stopTimer = null;
      remaining = Math.max(0, remaining - (performance.now() - startedAt));
    };

    const onKey = () => entry.cancel('key');
    const onInput = () => entry.cancel('input');
    const onPointerDown = (event: PointerEvent) => {
      if (!inToast(event.target)) entry.cancel('click');
    };
    const onPointerOver = (event: PointerEvent) => {
      if (inToast(event.target)) hold();
      else if (!stopTimer) run();
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('input', onInput, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerover', onPointerOver, true);
    stops.push(
      () => window.removeEventListener('keydown', onKey, true),
      () => document.removeEventListener('input', onInput, true),
      () => window.removeEventListener('pointerdown', onPointerDown, true),
      () => window.removeEventListener('pointerover', onPointerOver, true),
      useSessionUIStore.subscribe((state, previous) => {
        if (state.currentSessionId !== previous.currentSessionId || state.newSessionDraft.open !== previous.newSessionDraft.open) entry.cancel('navigation');
      }),
      useUIStore.subscribe((state, previous) => {
        if (state.openGuestPageId !== previous.openGuestPageId || state.isSettingsDialogOpen !== previous.isSettingsDialogOpen
          || state.isCommandPaletteOpen !== previous.isCommandPaletteOpen) entry.cancel('navigation');
      }),
    );

    pending = entry;
    toast.info(openNextText(request), {
      id: toastId,
      duration: Infinity,
      className: `oc-toast-timed ${TOAST_CLASS}`,
      style: Object.assign({}, TOAST_STYLE, { '--oc-toast-duration': `${remaining}ms` }),
      action: { label: 'Stay', onClick: () => entry.cancel('stay') },
      onDismiss: () => entry.cancel('stay'),
    });
    run();
  });
};
