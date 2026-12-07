import { isGuestActive } from '@/lib/guests/capabilities';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';

export const INBOX_GUEST_ID = 'inbox';
export const INBOX_PANEL_MODE = `plugin:${INBOX_GUEST_ID}` as const;

type InboxSidebarAvailability = 'available' | 'pending' | 'unavailable';

const inboxSidebarAvailability = (
  status: ReturnType<typeof useGuestsStore.getState>['status'],
  guest: InstalledGuest | undefined,
  isMobile: boolean,
): InboxSidebarAvailability => {
  if (isMobile) return 'unavailable';
  if (!guest) return status === 'idle' || status === 'loading' ? 'pending' : 'unavailable';
  return isGuestActive(guest) && guest.entry ? 'available' : 'unavailable';
};

export const useInboxSidebarAvailability = (isMobile: boolean): InboxSidebarAvailability => {
  const status = useGuestsStore((state) => state.status);
  const guest = useGuestsStore((state) => state.guests.find((entry) => entry.id === INBOX_GUEST_ID));
  return inboxSidebarAvailability(status, guest, isMobile);
};
