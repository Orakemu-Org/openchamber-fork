import { focusChatInput } from '@/components/chat/composer/editor/dom';
import { useUIStore } from '@/stores/useUIStore';

import { useForkSidebarViewStore } from './sidebarView';

export const openSidebar = () => {
  const ui = useUIStore.getState();
  if (!ui.isSidebarOpen) ui.setSidebarOpen(true);
};

export const returnKeyboardToChat = () => {
  window.focus();
  focusChatInput();
};

export const focusSidebarInbox = () => {
  openSidebar();
  useForkSidebarViewStore.getState().requestFrameFocus();
};

export const toggleSidebarView = () => {
  const store = useForkSidebarViewStore.getState();
  const next = store.view === 'inbox' ? 'sessions' : 'inbox';
  store.setView(next);
  openSidebar();
  if (next === 'sessions') returnKeyboardToChat();
};
