import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const sidebarViewSchema = z.enum(['sessions', 'inbox']);

type ForkSidebarView = z.infer<typeof sidebarViewSchema>;

type ForkSidebarViewState = {
  view: ForkSidebarView;
  frameFocusRequest: number;
  setView: (view: ForkSidebarView) => void;
  requestFrameFocus: () => void;
};

const persistedSchema = z.object({ view: sidebarViewSchema });

export const useForkSidebarViewStore = create<ForkSidebarViewState>()(
  persist(
    (set) => ({
      view: 'sessions',
      frameFocusRequest: 0,
      setView: (view) => set({ view }),
      requestFrameFocus: () => set((state) => ({ view: 'inbox', frameFocusRequest: state.frameFocusRequest + 1 })),
    }),
    {
      name: 'fork-sidebar-view',
      version: 1,
      partialize: (state) => ({ view: state.view }),
      merge: (persisted, current) => {
        const parsed = persistedSchema.safeParse(persisted);
        return parsed.success ? { ...current, view: parsed.data.view } : current;
      },
    },
  ),
);
