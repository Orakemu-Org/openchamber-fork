import React from 'react';

import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { guestPackageIconSrc, resolveGuestIconName } from '@/lib/guests/icon';
import { useGuestsStore } from '@/lib/guests/store';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { INBOX_GUEST_ID, INBOX_PANEL_MODE } from './inboxGuest';
import { shownPhoneSidebarView, useInboxOnPhone, usePhoneSidebarViewStore } from './phoneInbox';
import { useForkPhoneShell } from './useForkPhoneShell';

const PluginPane = React.lazy(() => import('@/components/layout/PluginPane').then((module) => ({ default: module.PluginPane })));

export const ForkPhoneSidebarSwitch: React.FC = () => {
  const available = useInboxOnPhone();
  const chosen = usePhoneSidebarViewStore((state) => state.view);
  const setView = usePhoneSidebarViewStore((state) => state.setView);
  const guestIcon = useGuestsStore((state) => state.guests.find((guest) => guest.id === INBOX_GUEST_ID)?.icon ?? '');
  if (!available) return null;
  const showingInbox = chosen === 'inbox';
  return (
    <button
      type="button"
      aria-label={showingInbox ? 'Show sessions' : 'Show Inbox'}
      aria-pressed={showingInbox}
      onClick={() => setView(showingInbox ? 'sessions' : 'inbox')}
      className={cn(
        'inline-flex size-10 shrink-0 items-center justify-center rounded-xl transition-colors',
        showingInbox ? 'bg-muted text-foreground' : 'text-muted-foreground',
      )}
      style={{ touchAction: 'manipulation' }}
    >
      <GuestIcon
        icon={resolveGuestIconName(guestIcon)}
        iconSrc={guestPackageIconSrc(INBOX_GUEST_ID, guestIcon, getRuntimeUrlResolver().authenticatedAsset)}
        className="size-5"
      />
    </button>
  );
};

export const ForkPhoneSessionsOnly: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const available = useInboxOnPhone();
  const chosen = usePhoneSidebarViewStore((state) => state.view);
  return shownPhoneSidebarView(chosen, available) === 'sessions' ? children : null;
};

const useCloseWhenLeaving = (watching: boolean, onClose: () => void) => {
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;
  React.useEffect(() => {
    if (!watching) return;
    const unsubscribeSession = useSessionUIStore.subscribe((state, prev) => {
      const openedThread = state.currentSessionId !== null && state.currentSessionId !== prev.currentSessionId;
      const openedDraft = state.newSessionDraft.open && state.newSessionDraft !== prev.newSessionDraft;
      if (openedThread || openedDraft) onCloseRef.current();
    });
    const unsubscribeUI = useUIStore.subscribe((state, prev) => {
      if (state.openGuestPageId === INBOX_GUEST_ID && prev.openGuestPageId !== INBOX_GUEST_ID) onCloseRef.current();
    });
    return () => {
      unsubscribeSession();
      unsubscribeUI();
    };
  }, [watching]);
};

type ForkPhoneSidebarBodyProps = {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
};

export const ForkPhoneSidebarBody: React.FC<ForkPhoneSidebarBodyProps> = ({ open, onClose, children }) => {
  const available = useInboxOnPhone();
  const chosen = usePhoneSidebarViewStore((state) => state.view);
  const view = shownPhoneSidebarView(chosen, available);
  useForkPhoneShell();
  const [frameWanted, setFrameWanted] = React.useState(false);
  if (open && view === 'inbox' && !frameWanted) setFrameWanted(true);

  useCloseWhenLeaving(open && view === 'inbox', onClose);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        className={view === 'inbox' ? 'pointer-events-none absolute inset-0 -z-10 flex flex-col opacity-0' : 'contents'}
        inert={view === 'inbox' || undefined}
      >
        {children}
      </div>
      {available && frameWanted ? (
        <div data-fork-inbox-pane="" className={cn('min-h-0 flex-1', view !== 'inbox' && 'hidden')}>
          <React.Suspense fallback={null}>
            <PluginPane mode={INBOX_PANEL_MODE} item={null} />
          </React.Suspense>
        </div>
      ) : null}
    </div>
  );
};
