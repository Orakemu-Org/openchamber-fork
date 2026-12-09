import React from 'react';

import { announceInboxFocus } from './inboxFocused';
import { useForkSidebarViewStore } from './sidebarView';

export const useInboxFrameFocus = (enabled: boolean, paneRef: React.RefObject<HTMLElement | null>) => {
  const request = useForkSidebarViewStore((state) => state.frameFocusRequest);
  const handledRef = React.useRef(request);

  React.useEffect(() => {
    const pane = paneRef.current;
    if (!enabled || !pane || handledRef.current === request) return;
    let loadedFrame: HTMLIFrameElement | null = null;
    const refocusAfterLoad = () => {
      if (loadedFrame && document.activeElement === loadedFrame) {
        loadedFrame.blur();
        loadedFrame.focus();
      }
    };
    const focusFrame = (): boolean => {
      const frame = pane.querySelector('iframe');
      if (!frame) return false;
      handledRef.current = request;
      loadedFrame = frame;
      frame.addEventListener('load', refocusAfterLoad, { once: true });
      announceInboxFocus(frame);
      frame.focus();
      return true;
    };
    const observer = new MutationObserver(() => {
      if (focusFrame()) observer.disconnect();
    });
    if (!focusFrame()) observer.observe(pane, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      loadedFrame?.removeEventListener('load', refocusAfterLoad);
    };
  }, [enabled, paneRef, request]);
};
