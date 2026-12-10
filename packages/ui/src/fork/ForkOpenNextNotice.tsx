import React from 'react';
import { createPortal } from 'react-dom';

import { registerFloatingPanelClearanceReader } from '@/components/chat/composer/state/composerInsetReaders';
import { Icon } from '@/components/icon/Icon';
import { buttonVariants } from '@/components/ui/button-variants';
import { toast } from '@/components/ui/toast';
import { prefersReducedMotion } from '@/lib/layoutAnimation';
import { formatShortcutForDisplay } from '@/lib/shortcuts';
import { afterDelay } from '@/lib/timing/afterDelay';
import { everyDelay } from '@/lib/timing/everyDelay';

import { forkShortcutCombo } from './forkShortcuts';
import { OPEN_NEXT_CLASS, remainingOf, secondsLeft, useOpenNextNoticeStore, type OpenNextNotice } from './openNext';

const RESERVE_PROPERTY = '--fork-open-next-reserve';
const RESERVE_GAP_PX = 8;
const TICK_MS = 200;

const useSecondsLeft = (notice: OpenNextNotice): number => {
  const [now, setNow] = React.useState(() => performance.now());
  React.useEffect(() => {
    setNow(performance.now());
    if (notice.since === null) return;
    return everyDelay(TICK_MS, () => setNow(performance.now()));
  }, [notice.since, notice.remainingMs]);
  return secondsLeft(remainingOf(notice, now));
};

const useDrainingLine = (notice: OpenNextNotice, line: HTMLElement | null) => {
  const animationRef = React.useRef<Animation | null>(null);
  React.useEffect(() => {
    const animation = line?.animate?.([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: notice.totalMs, easing: 'linear', fill: 'forwards' });
    if (!animation) return;
    animationRef.current = animation;
    return () => {
      animation.cancel();
      animationRef.current = null;
    };
  }, [line, notice.totalMs]);
  React.useEffect(() => {
    const animation = animationRef.current;
    if (!animation) return;
    animation.currentTime = notice.totalMs - remainingOf(notice, performance.now());
    if (notice.since === null) animation.pause();
    else animation.play();
  }, [line, notice]);
};

const useTailReserve = (panel: HTMLElement | null) => {
  React.useLayoutEffect(() => {
    const column = panel?.closest<HTMLElement>('[data-chat-column]');
    if (!panel || !column) return;
    const update = () => column.style.setProperty(RESERVE_PROPERTY, `${Math.ceil(panel.getBoundingClientRect().height) + RESERVE_GAP_PX}px`);
    update();
    const observer = globalThis.ResizeObserver ? new ResizeObserver(update) : null;
    observer?.observe(panel);
    return () => {
      observer?.disconnect();
      column.style.removeProperty(RESERVE_PROPERTY);
    };
  }, [panel]);
};

const NoticePanel: React.FC<{ notice: OpenNextNotice; panelRef?: React.Ref<HTMLDivElement> }> = ({ notice, panelRef }) => {
  const [line, setLine] = React.useState<HTMLDivElement | null>(null);
  const [reducedMotion] = React.useState(prefersReducedMotion);
  const seconds = useSecondsLeft(notice);
  const shortcut = formatShortcutForDisplay(forkShortcutCombo('next-needs-me'));
  useDrainingLine(notice, reducedMotion ? null : line);

  return (
    <div
      ref={panelRef}
      data-fork-open-next-key={notice.key}
      className={`${OPEN_NEXT_CLASS} ${notice.slot ? 'oc-glass-popover oc-glass-floating' : 'oc-surface-elevated w-[var(--width)]'} pointer-events-auto overflow-hidden rounded-xl`}
    >
      <div className="flex min-h-9 flex-wrap items-center gap-x-2 gap-y-1 py-1 ps-3 pe-1.5">
        <p role="status" className="flex min-w-[min(100%,12rem)] flex-1 items-baseline gap-1 typography-ui-label text-foreground">
          <span className="shrink-0">{notice.slot ? 'Opening' : 'Next:'}</span>
          <span dir="auto" className="min-w-0 truncate font-medium">{notice.title}</span>
          <span data-fork-countdown="" className="shrink-0 tabular-nums" aria-hidden="true">in {seconds} s</span>
          {notice.left > 0 ? <span className="shrink-0 typography-micro text-muted-foreground">· {notice.left} need you</span> : null}
          <span className="sr-only">Opens in {secondsLeft(notice.totalMs)} s. Escape or Stay keeps this thread.</span>
        </p>
        <div className="ms-auto flex max-w-full flex-wrap justify-end gap-1">
          <button
            type="button"
            data-fork-open-next-action=""
            data-fork-stay=""
            className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--interactive-focus-ring)]' })}
            aria-keyshortcuts="Escape"
            onClick={notice.stay}
          >
            Stay <kbd aria-hidden="true" className="typography-micro opacity-75">Esc</kbd>
          </button>
          <button
            type="button"
            data-fork-open-next-action=""
            data-fork-go=""
            className={buttonVariants({ size: 'sm', className: 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--interactive-focus-ring)]' })}
            onClick={notice.go}
          >
            Go to next <kbd className="typography-micro opacity-75">{shortcut}</kbd>
            <Icon name="arrow-right-s" className="size-4 rtl:rotate-180" />
          </button>
        </div>
      </div>
      {reducedMotion ? null : (
        <div ref={setLine} data-fork-countdown-line="" className="h-0.5 origin-left bg-[var(--primary)] rtl:origin-right" />
      )}
    </div>
  );
};

const ComposerNotice: React.FC<{ notice: OpenNextNotice }> = ({ notice }) => {
  const [panel, setPanel] = React.useState<HTMLDivElement | null>(null);
  useTailReserve(panel);

  return (
    <div
      ref={registerFloatingPanelClearanceReader}
      className="pointer-events-none absolute bottom-full inset-x-0 z-30 mb-3"
      style={{ transform: 'translateY(calc(-1 * var(--chat-floating-panel-clearance, 0px)))' }}
    >
      <div className="chat-input-column">
        <NoticePanel notice={notice} panelRef={setPanel} />
      </div>
    </div>
  );
};

const ToastPanel: React.FC<{ noticeKey: number }> = ({ noticeKey }) => {
  const notice = useOpenNextNoticeStore((state) => state.notice?.key === noticeKey ? state.notice : null);
  return notice ? <NoticePanel notice={notice} /> : null;
};

const CountdownToast: React.FC<{ noticeKey: number; stay: () => void }> = ({ noticeKey, stay }) => {
  React.useEffect(() => {
    let id: string | number | undefined;
    const stop = afterDelay(0, () => {
      id = toast.custom(() => <ToastPanel noticeKey={noticeKey} />, {
        duration: Infinity,
        closeButton: false,
        onDismiss: stay,
      });
    });
    return () => {
      stop();
      if (id !== undefined) toast.dismiss(id);
    };
  }, [noticeKey, stay]);
  return null;
};

export const ForkOpenNextNotice: React.FC = () => {
  const notice = useOpenNextNoticeStore((state) => state.notice);
  if (!notice) return null;
  return notice.slot
    ? createPortal(<ComposerNotice key={notice.key} notice={notice} />, notice.slot)
    : <CountdownToast noticeKey={notice.key} stay={notice.stay} />;
};
