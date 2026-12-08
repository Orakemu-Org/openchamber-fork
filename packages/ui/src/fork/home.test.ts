import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { autoDraftUnderHomeFork, escapeGoesHome, escapeTargetOf, goHome, isHomeOpen, keepHomeThroughAutoDraft, restoreSidebarAfterHome, useForkHomeStore, type EscapeScene } from './home';

const dom = new Window();
const GLOBALS = ['Element', 'HTMLInputElement', 'HTMLTextAreaElement', 'document'] as const;
const previous = GLOBALS.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
beforeAll(() => {
  for (const name of GLOBALS) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: dom[name] });
});
afterAll(() => {
  GLOBALS.forEach((name, index) => {
    const descriptor = previous[index];
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  });
});

const quiet: EscapeScene = {
  setting: true,
  inboxAvailable: true,
  homeOpen: false,
  pageOpen: false,
  settingsOpen: false,
  imagePreviewOpen: false,
  dialogOpen: false,
  keysOwnedElsewhere: false,
  target: 'other',
};

const element = (html: string, selector: string) => {
  document.body.innerHTML = html;
  return document.querySelector(selector);
};

describe('fork: home', () => {
  test('Escape goes home only when nothing was open and the key came from no terminal, editor or field with text', () => {
    expect(escapeGoesHome(quiet)).toBe(true);
    const blockers: Partial<EscapeScene>[] = [
      { setting: false }, { inboxAvailable: false }, { homeOpen: true }, { pageOpen: true }, { settingsOpen: true },
      { imagePreviewOpen: true }, { dialogOpen: true }, { keysOwnedElsewhere: true },
      { target: 'terminal' }, { target: 'editor' }, { target: 'filled-field' },
    ];
    for (const blocker of blockers) expect(escapeGoesHome({ ...quiet, ...blocker })).toBe(false);
  });

  test('reads the key\'s target: the empty composer counts, a composer with text, a terminal or a code editor does not', () => {
    expect(escapeTargetOf(element('<div data-chat-input="true"><div class="cm-editor"><div class="cm-content"><p id="t"></p></div></div></div>', '#t'))).toBe('other');
    expect(escapeTargetOf(element('<div data-chat-input="true"><div class="cm-editor"><div class="cm-content"><p id="t">draft</p></div></div></div>', '#t'))).toBe('filled-field');
    expect(escapeTargetOf(element('<div data-terminal-owner="main"><textarea id="t"></textarea></div>', '#t'))).toBe('terminal');
    expect(escapeTargetOf(element('<div class="cm-editor"><div class="cm-content" id="t"></div></div>', '#t'))).toBe('editor');
    expect(escapeTargetOf(element('<input id="t" value="query">', '#t'))).toBe('filled-field');
    expect(escapeTargetOf(element('<input id="t" value="">', '#t'))).toBe('other');
    expect(escapeTargetOf(element('<button id="t">Go</button>', '#t'))).toBe('other');
  });

  test('going home hides the sidebar, survives the automatic draft (also after the session under it goes), and brings the sidebar back', () => {
    useUIStore.getState().setSidebarOpen(true);
    goHome();
    expect(isHomeOpen()).toBe(true);
    expect(useUIStore.getState().isSidebarOpen).toBe(false);
    expect(useForkHomeStore.getState().hiddenByHome).toBe(true);
    useSessionUIStore.getState().openNewSessionDraft({ automatic: true });
    expect(autoDraftUnderHomeFork()).toBe(true);
    void useSessionUIStore.getState().setCurrentSession(null);
    expect(autoDraftUnderHomeFork()).toBe(false);
    keepHomeThroughAutoDraft();
    useSessionUIStore.getState().openNewSessionDraft({ automatic: true });
    expect(autoDraftUnderHomeFork()).toBe(true);
    useSessionUIStore.getState().openNewSessionDraft();
    expect(autoDraftUnderHomeFork()).toBe(false);
    useUIStore.getState().setOpenGuestPage(null);
    restoreSidebarAfterHome();
    expect(useUIStore.getState().isSidebarOpen).toBe(true);
    expect(useForkHomeStore.getState().hiddenByHome).toBe(false);
  });

  test('the two settings start on and change one at a time', () => {
    expect(useForkHomeStore.getState().settings).toEqual({ openAtLaunch: true, escapeGoesHome: true });
    expect(useForkHomeStore.getState().setSettings({ escapeGoesHome: false })).toEqual({ openAtLaunch: true, escapeGoesHome: false });
  });
});
