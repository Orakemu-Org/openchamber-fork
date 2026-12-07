import React from 'react';

import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { guestPackageIconSrc, resolveGuestIconName } from '@/lib/guests/icon';
import { useGuestsStore } from '@/lib/guests/store';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { formatShortcutForDisplay } from '@/lib/shortcuts';
import { cn } from '@/lib/utils';

import { forkShortcutCombo } from './forkShortcuts';
import { INBOX_GUEST_ID } from './inboxGuest';
import { useForkSidebarViewStore } from './sidebarView';

const BUTTON_CLASS = 'inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const SidebarViewToggle: React.FC = () => {
  const view = useForkSidebarViewStore((state) => state.view);
  const setView = useForkSidebarViewStore((state) => state.setView);
  const guestIcon = useGuestsStore((state) => state.guests.find((guest) => guest.id === INBOX_GUEST_ID)?.icon ?? '');
  const showingInbox = view === 'inbox';
  const label = showingInbox ? 'Show sessions' : 'Show Inbox';
  const shortcut = formatShortcutForDisplay(forkShortcutCombo('toggle-view'));

  return (
    <div className={cn('order-first flex items-center', showingInbox ? 'pe-2.5' : 'pe-1.5')}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            aria-pressed={showingInbox}
            onClick={() => setView(showingInbox ? 'sessions' : 'inbox')}
            className={cn(BUTTON_CLASS, showingInbox ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}
          >
            <GuestIcon
              icon={resolveGuestIconName(guestIcon)}
              iconSrc={guestPackageIconSrc(INBOX_GUEST_ID, guestIcon, getRuntimeUrlResolver().authenticatedAsset)}
              className="h-4 w-4"
            />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4}><p>{`${label} (${shortcut})`}</p></TooltipContent>
      </Tooltip>
    </div>
  );
};
