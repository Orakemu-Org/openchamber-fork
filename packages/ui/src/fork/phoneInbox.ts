import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { isGuestActive } from '@/lib/guests/capabilities';
import { mayGuestShowOnPhone } from '@/lib/guests/phone';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';

import { INBOX_GUEST_ID } from './inboxGuest';

export const inboxOnPhone = (guest: InstalledGuest | undefined): boolean => (
  guest !== undefined
  && isGuestActive(guest)
  && mayGuestShowOnPhone(guest, 'page')
  && mayGuestShowOnPhone(guest, 'panel')
);

export const useInboxOnPhone = (): boolean => useGuestsStore((state) => inboxOnPhone(state.guests.find((guest) => guest.id === INBOX_GUEST_ID)));

const phoneSidebarViewSchema = z.enum(['sessions', 'inbox']);

type PhoneSidebarView = z.infer<typeof phoneSidebarViewSchema>;

type PhoneSidebarViewState = {
  view: PhoneSidebarView;
  setView: (view: PhoneSidebarView) => void;
};

const persistedSchema = z.object({ view: phoneSidebarViewSchema });

export const usePhoneSidebarViewStore = create<PhoneSidebarViewState>()(
  persist(
    (set) => ({
      view: 'inbox',
      setView: (view) => set({ view }),
    }),
    {
      name: 'fork-phone-sidebar-view',
      version: 1,
      partialize: (state) => ({ view: state.view }),
      merge: (persisted, current) => {
        const parsed = persistedSchema.safeParse(persisted);
        return parsed.success ? { ...current, view: parsed.data.view } : current;
      },
    },
  ),
);

export const shownPhoneSidebarView = (chosen: PhoneSidebarView, inboxAvailable: boolean): PhoneSidebarView => (
  inboxAvailable ? chosen : 'sessions'
);
