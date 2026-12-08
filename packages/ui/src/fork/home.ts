import { z } from 'zod';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { getAdmissionNavigationRevision, useSessionUIStore } from '@/sync/session-ui-store';

import { INBOX_GUEST_ID } from './inboxGuest';

const homeSettingsSchema = z.strictObject({ openAtLaunch: z.boolean(), escapeGoesHome: z.boolean() });

export type HomeSettings = z.infer<typeof homeSettingsSchema>;

export const homeSettingsPatchSchema = homeSettingsSchema.partial();

type ForkHomeState = {
  settings: HomeSettings;
  hiddenByHome: boolean;
  focusRequest: number;
  setSettings: (patch: Partial<HomeSettings>) => HomeSettings;
};

const persistedSchema = z.object({ settings: homeSettingsSchema, hiddenByHome: z.boolean() });

export const useForkHomeStore = create<ForkHomeState>()(
  persist(
    (set, get) => ({
      settings: { openAtLaunch: true, escapeGoesHome: true },
      hiddenByHome: false,
      focusRequest: 0,
      setSettings: (patch) => {
        set((state) => ({ settings: { ...state.settings, ...patch } }));
        return get().settings;
      },
    }),
    {
      name: 'fork-home',
      version: 1,
      partialize: (state) => ({ settings: state.settings, hiddenByHome: state.hiddenByHome }),
      merge: (persisted, current) => {
        const parsed = persistedSchema.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);

let revisionAtHome = -1;
let threadBeforeHome: string | null = null;

export const threadToReturnTo = (): string | null => threadBeforeHome;

export const isHomeOpen = (): boolean => useUIStore.getState().openGuestPageId === INBOX_GUEST_ID;

type HomeKeyScene = { homeOpen: boolean; threadBeforeHome: string | null; threadAlive: boolean };

export const homeKeyAction = (scene: HomeKeyScene): 'open-home' | 'return' | 'nothing' => {
  if (!scene.homeOpen) return 'open-home';
  return scene.threadBeforeHome && scene.threadAlive ? 'return' : 'nothing';
};

export const goHome = (from: 'owner' | 'app' = 'app') => {
  const ui = useUIStore.getState();
  if (ui.openGuestPageId !== INBOX_GUEST_ID) {
    const sessions = useSessionUIStore.getState();
    threadBeforeHome = from === 'owner' && !sessions.newSessionDraft.open ? sessions.currentSessionId : null;
  }
  revisionAtHome = getAdmissionNavigationRevision();
  if (ui.isSidebarOpen) {
    ui.setSidebarOpen(false);
    useForkHomeStore.setState({ hiddenByHome: true });
  }
  if (ui.openGuestPageId !== INBOX_GUEST_ID) ui.setOpenGuestPage(INBOX_GUEST_ID);
  useForkHomeStore.setState((state) => ({ focusRequest: state.focusRequest + 1 }));
};

export const toggleHome = (): ReturnType<typeof homeKeyAction> => {
  const target = threadBeforeHome;
  const action = homeKeyAction({
    homeOpen: isHomeOpen(),
    threadBeforeHome: target,
    threadAlive: target !== null && useGlobalSessionsStore.getState().activeSessions.some((session) => session.id === target),
  });
  if (action === 'open-home') goHome('owner');
  if (action !== 'return' || !target) return action;
  const sessions = useSessionUIStore.getState();
  if (sessions.currentSessionId !== target) void sessions.setCurrentSession(target);
  useUIStore.getState().setOpenGuestPage(null);
  return action;
};

export const keepHomeThroughAutoDraft = () => {
  revisionAtHome = getAdmissionNavigationRevision();
};

export const autoDraftUnderHomeFork = (): boolean => isHomeOpen() && getAdmissionNavigationRevision() === revisionAtHome;

export const restoreSidebarAfterHome = () => {
  if (!useForkHomeStore.getState().hiddenByHome) return;
  useForkHomeStore.setState({ hiddenByHome: false });
  if (!useUIStore.getState().isSidebarOpen) useUIStore.getState().setSidebarOpen(true);
};

export type EscapeTarget = 'terminal' | 'editor' | 'filled-field' | 'other';

export type EscapeScene = {
  setting: boolean;
  inboxAvailable: boolean;
  homeOpen: boolean;
  pageOpen: boolean;
  settingsOpen: boolean;
  imagePreviewOpen: boolean;
  dialogOpen: boolean;
  keysOwnedElsewhere: boolean;
  target: EscapeTarget;
};

export const escapeGoesHome = (scene: EscapeScene): boolean => (
  scene.setting
  && scene.inboxAvailable
  && !scene.homeOpen
  && !scene.pageOpen
  && !scene.settingsOpen
  && !scene.imagePreviewOpen
  && !scene.dialogOpen
  && !scene.keysOwnedElsewhere
  && scene.target === 'other'
);

const COMPOSER = '[data-chat-input="true"] .cm-content';

const holdsText = (element: Element): boolean => {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element.value.trim() !== '';
  return (element.textContent ?? '').trim() !== '';
};

export const escapeTargetOf = (target: EventTarget | null): EscapeTarget => {
  if (!(target instanceof Element)) return 'other';
  if (target.closest('[data-terminal-owner], .xterm')) return 'terminal';
  const composer = target.closest(COMPOSER);
  if (composer) return holdsText(composer) ? 'filled-field' : 'other';
  if (target.closest('.cm-editor, .monaco-editor')) return 'editor';
  const field = target.closest('input, textarea, [contenteditable=""], [contenteditable="true"]');
  return field && holdsText(field) ? 'filled-field' : 'other';
};
