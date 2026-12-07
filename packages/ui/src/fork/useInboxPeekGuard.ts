import React from 'react';

import type { SidebarPeek } from '@/components/layout/useSidebarPeek';

const isPortalled = (target: Node): boolean => !document.getElementById('root')?.contains(target);

export const useInboxPeekGuard = (
  enabled: boolean,
  peek: SidebarPeek,
  paneRef: React.RefObject<HTMLElement | null>,
) => {
  const peeking = peek.state === 'in';
  const overlayRef = peek.overlayRef;

  React.useEffect(() => {
    if (!enabled || !peeking) return;
    let exitReported = false;
    const handlePointerOut = (event: PointerEvent) => {
      if (event.relatedTarget !== null || !(event.target instanceof Node)) return;
      if (!paneRef.current?.contains(event.target)) return;
      event.stopImmediatePropagation();
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || isPortalled(event.target)) return;
      if (overlayRef.current?.contains(event.target)) {
        exitReported = false;
        return;
      }
      if (exitReported) return;
      exitReported = true;
      document.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: null }));
    };
    window.addEventListener('pointerout', handlePointerOut, true);
    window.addEventListener('pointermove', handlePointerMove, true);
    return () => {
      window.removeEventListener('pointerout', handlePointerOut, true);
      window.removeEventListener('pointermove', handlePointerMove, true);
    };
  }, [enabled, overlayRef, paneRef, peeking]);
};
