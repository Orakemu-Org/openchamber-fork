import React from 'react';
import { createPortal } from 'react-dom';

import { registerFloatingPanelClearanceReader } from '@/components/chat/composer/state/composerInsetReaders';
import { buttonVariants } from '@/components/ui/button-variants';
import { prefersReducedMotion } from '@/lib/layoutAnimation';
import { everyDelay } from '@/lib/timing/everyDelay';

import { cancelOpenNext, OPEN_NEXT_CLASS, remainingOf, secondsLeft, useOpenNextNoticeStore, type OpenNextNotice } from './openNext';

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

const NoticeView: React.FC<{ notice: OpenNextNotice }> = ({ notice }) => {
  const [panel, setPanel] = React.useState<HTMLDivElement | null>(null);
  const [line, setLine] = React.useState<HTMLDivElement | null>(null);
  const [reducedMotion] = React.useState(prefersReducedMotion);
  const seconds = useSecondsLeft(notice);
  useDrainingLine(notice, reducedMotion ? null : line);
  useTailReserve(panel);

  return (
    <div
      ref={registerFloatingPanelClearanceReader}
      className={`${OPEN_NEXT_CLASS} pointer-events-none absolute bottom-full inset-x-0 z-30 mb-3`}
      style={{ transform: 'translateY(calc(-1 * var(--chat-floating-panel-clearance, 0px)))' }}
    >
      <div className="chat-input-column">
        <div ref={setPanel} role="status" className="oc-glass-popover oc-glass-floating pointer-events-auto overflow-hidden rounded-xl">
          <div className="flex min-h-9 items-center gap-2 ps-3 pe-1.5 py-1">
            <p className="flex min-w-0 flex-1 items-baseline gap-1 typography-ui-label text-foreground">
              <span className="shrink-0">Opening</span>
              <span dir="auto" className="min-w-0 truncate font-medium">{notice.title}</span>
              <span data-fork-countdown="" className="shrink-0 tabular-nums" aria-hidden="true">in {seconds} s</span>
              {notice.left > 0 ? <span className="shrink-0 typography-micro text-muted-foreground">· {notice.left} need you</span> : null}
              <span className="sr-only">Escape or Stay keeps this thread.</span>
            </p>
            <button
              type="button"
              data-fork-stay=""
              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
              onClick={() => cancelOpenNext('stay')}
            >
              Stay
            </button>
          </div>
          {reducedMotion ? null : (
            <div ref={setLine} data-fork-countdown-line="" className="h-0.5 origin-left bg-[var(--primary)] rtl:origin-right" />
          )}
        </div>
      </div>
    </div>
  );
};

export const ForkOpenNextNotice: React.FC = () => {
  const notice = useOpenNextNoticeStore((state) => state.notice);
  return notice ? createPortal(<NoticeView key={notice.key} notice={notice} />, notice.slot) : null;
};
