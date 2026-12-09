import { isIMECompositionEvent } from '@/lib/ime';
import { useUIStore } from '@/stores/useUIStore';

import { focusSidebarInbox } from './forkFocus';
import { sidebarPaneFrame } from './inboxFrames';
import { keysOwnedElsewhere } from './keysOwned';
import { useForkSidebarViewStore } from './sidebarView';

type ComposerAtKeydown = { text: string; hasContent: boolean; mode: string; popupOpen: boolean; mobile: boolean };

const isEmpty = (composer: ComposerAtKeydown): boolean => composer.mode === 'normal' && composer.text.length === 0 && !composer.hasContent;

const isPlainLeft = (event: KeyboardEvent): boolean => (
  event.key === 'ArrowLeft' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !event.repeat
);

const inboxShownInSidebar = (): boolean => {
  if (!useUIStore.getState().isSidebarOpen || useForkSidebarViewStore.getState().view !== 'inbox') return false;
  const frame = sidebarPaneFrame();
  return frame !== null && frame.getClientRects().length > 0;
};

const inPinnedColumn = (target: EventTarget | null): boolean => (
  target instanceof Element && target.closest('[data-chat-column="pinned"]') !== null
);

export const leftToInboxFork = (event: KeyboardEvent, composer: ComposerAtKeydown): boolean => {
  if (!isPlainLeft(event) || isIMECompositionEvent(event)) return false;
  if (!isEmpty(composer) || composer.popupOpen || composer.mobile || inPinnedColumn(event.target)) return false;
  if (!inboxShownInSidebar() || keysOwnedElsewhere()) return false;
  event.preventDefault();
  event.stopPropagation();
  focusSidebarInbox('composer-arrow');
  return true;
};
