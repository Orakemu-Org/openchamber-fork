import { focusChatInput } from '@/components/chat/composer/editor/dom';
import { useUIStore } from '@/stores/useUIStore';

import { noteInboxFocusRequest, type InboxFocusedBy } from './inboxFocused';
import { useForkSidebarViewStore } from './sidebarView';

export const openSidebar = () => {
  const ui = useUIStore.getState();
  if (!ui.isSidebarOpen) ui.setSidebarOpen(true);
};

export const returnKeyboardToChat = () => {
  window.focus();
  focusChatInput();
};

export const focusSidebarInbox = (by: InboxFocusedBy) => {
  openSidebar();
  useForkSidebarViewStore.getState().requestFrameFocus();
  noteInboxFocusRequest(by);
};

export const toggleSidebarView = () => {
  const store = useForkSidebarViewStore.getState();
  const next = store.view === 'inbox' ? 'sessions' : 'inbox';
  store.setView(next);
  openSidebar();
  if (next === 'sessions') returnKeyboardToChat();
};
