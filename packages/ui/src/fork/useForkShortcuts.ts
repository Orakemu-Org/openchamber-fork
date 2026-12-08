import React from 'react';

import { toast } from '@/components/ui/toast';
import { useGuestActions } from '@/hooks/useGuestSurfaces';
import { hasActiveSelectionToolbar } from '@/lib/addSelectionToChat';
import { guestSessionActions, type GuestActionEntry } from '@/lib/guests/actions';
import { runGuestSessionAction } from '@/lib/guests/session-action';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { shortcutRegistry } from '@/lib/shortcuts';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionMessageRecordsForExport } from '@/sync/use-sync';

import { matchForkShortcut, matchTakenOverShortcut, type ForkShortcutCommand } from './forkShortcuts';
import { openSidebar, returnKeyboardToChat, toggleSidebarView } from './forkFocus';
import { toggleHome } from './home';
import { createNumberKeys, mountedInboxFrame, postInboxEvent } from './inboxNumbers';
import { INBOX_GUEST_ID } from './inboxGuest';
import { useForkSidebarViewStore } from './sidebarView';

const POPUPS = '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]';

const ownsKeys = (popup: Element): boolean => (
  popup.getClientRects().length > 0
  && (popup.getAttribute('aria-modal') === 'true' || !document.getElementById('root')?.contains(popup))
);

export const keysOwnedElsewhere = (): boolean => (
  shortcutRegistry.isSuspended()
  || hasActiveSelectionToolbar()
  || Array.from(document.querySelectorAll(POPUPS)).some(ownsKeys)
);

type ShortcutContext = {
  inboxAvailable: boolean;
  actions: readonly GuestActionEntry[];
  t: ReturnType<typeof useI18n>['t'];
  loadSessionRecords: ReturnType<typeof useSessionMessageRecordsForExport>;
};

const INBOX_INACTIVE = 'The Inbox extension is not installed or not enabled.';

const runInboxSessionAction = (actionId: string, context: ShortcutContext) => {
  const entry = guestSessionActions(context.actions)
    .find((candidate) => candidate.guest.id === INBOX_GUEST_ID && candidate.action.id === actionId);
  if (!entry) {
    toast.info(INBOX_INACTIVE);
    return;
  }
  const { currentSessionId: sessionId, currentSessionDirectory } = useSessionUIStore.getState();
  if (!sessionId) {
    toast.info('Open a session first.');
    return;
  }
  const session = useGlobalSessionsStore.getState().entityById.get(sessionId);
  const directory = (session ? resolveGlobalSessionDirectory(session) : null) ?? currentSessionDirectory;
  void runGuestSessionAction({
    entry,
    t: context.t,
    session: { id: sessionId, title: session?.title, directory },
    loadRecords: async () => {
      if (!directory) return null;
      try {
        return await context.loadSessionRecords({ sessionID: sessionId, directory });
      } catch {
        return null;
      }
    },
    onLoadFailed: () => toast.error(context.t('sessions.sidebar.session.export.failedLoadHistory')),
  });
};

const runCommand = (command: ForkShortcutCommand, context: ShortcutContext) => {
  const viewStore = useForkSidebarViewStore.getState();
  switch (command) {
    case 'toggle-view':
      if (!context.inboxAvailable) {
        toast.info(INBOX_INACTIVE);
        return;
      }
      toggleSidebarView();
      return;
    case 'focus-inbox':
      if (!context.inboxAvailable) {
        toast.info(INBOX_INACTIVE);
        return;
      }
      openSidebar();
      viewStore.requestFrameFocus();
      return;
    case 'go-home':
      if (!context.inboxAvailable) {
        toast.info(INBOX_INACTIVE);
        return;
      }
      if (toggleHome() === 'return') returnKeyboardToChat();
      return;
    case 'new-thread':
      openSidebar();
      viewStore.requestFrameFocus();
      viewStore.sendFrameEvent('new-thread');
      return;
    case 'mark-handled': {
      if (!context.inboxAvailable) {
        toast.info(INBOX_INACTIVE);
        return;
      }
      const sessionId = useSessionUIStore.getState().currentSessionId;
      if (!sessionId) {
        toast.info('Open a session first.');
        return;
      }
      const frame = mountedInboxFrame();
      if (!frame) {
        toast.info('Show the Inbox in the sidebar or on home to mark threads handled from the chat.');
        return;
      }
      postInboxEvent(frame, 'mark-handled', { sessionId });
      return;
    }
    case 'next-needs-me':
    case 'snooze-card':
    case 'settle-card':
      runInboxSessionAction(command, context);
  }
};

export const useForkShortcuts = (inboxAvailable: boolean) => {
  const { t } = useI18n();
  const actions = useGuestActions();
  const loadSessionRecords = useSessionMessageRecordsForExport();
  const contextRef = React.useRef<ShortcutContext>({ inboxAvailable, actions, t, loadSessionRecords });
  contextRef.current = { inboxAvailable, actions, t, loadSessionRecords };

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || isIMECompositionEvent(event)) return;
      const command = matchForkShortcut(event);
      if (!command || keysOwnedElsewhere()) return;
      event.preventDefault();
      runCommand(command, contextRef.current);
    };
    const numberKeys = createNumberKeys();
    const handleNumberKeyUp = (event: KeyboardEvent) => numberKeys.keyup(event);
    const handleBlur = () => numberKeys.release();
    const handleTakenOverKeyDown = (event: KeyboardEvent) => {
      if (!contextRef.current.inboxAvailable || event.defaultPrevented || isIMECompositionEvent(event)) return;
      if (keysOwnedElsewhere()) numberKeys.release();
      else if (numberKeys.keydown(event) === 'opened') {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (event.repeat) return;
      const command = matchTakenOverShortcut(event) ?? (matchForkShortcut(event) === 'go-home' ? 'go-home' : null);
      if (!command || keysOwnedElsewhere()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      runCommand(command, contextRef.current);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keydown', handleTakenOverKeyDown, true);
    window.addEventListener('keyup', handleNumberKeyUp, true);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keydown', handleTakenOverKeyDown, true);
      window.removeEventListener('keyup', handleNumberKeyUp, true);
      window.removeEventListener('blur', handleBlur);
      numberKeys.release();
    };
  }, []);
};
