import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const sidebarViewSchema = z.enum(['sessions', 'inbox']);

type ForkSidebarView = z.infer<typeof sidebarViewSchema>;

type InboxFrameEvent = { name: 'new-thread'; seq: number; at: number };

type ForkSidebarViewState = {
  view: ForkSidebarView;
  frameFocusRequest: number;
  frameEvent: InboxFrameEvent | null;
  setView: (view: ForkSidebarView) => void;
  requestFrameFocus: () => void;
  sendFrameEvent: (name: InboxFrameEvent['name']) => void;
  takeFrameEvent: (now: number) => InboxFrameEvent | null;
};

const FRAME_EVENT_KEPT_MS = 5_000;

const persistedSchema = z.object({ view: sidebarViewSchema });

export const useForkSidebarViewStore = create<ForkSidebarViewState>()(
  persist(
    (set, get) => ({
      view: 'sessions',
      frameFocusRequest: 0,
      setView: (view) => set({ view }),
      requestFrameFocus: () => set((state) => ({ view: 'inbox', frameFocusRequest: state.frameFocusRequest + 1 })),
      frameEvent: null,
      sendFrameEvent: (name) => set((state) => ({ frameEvent: { name, seq: (state.frameEvent?.seq ?? 0) + 1, at: Date.now() } })),
      takeFrameEvent: (now) => {
        const event = get().frameEvent;
        if (!event || now - event.at > FRAME_EVENT_KEPT_MS) return null;
        set({ frameEvent: { ...event, at: 0 } });
        return event;
      },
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
