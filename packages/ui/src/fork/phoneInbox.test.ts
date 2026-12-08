import { describe, expect, test } from 'bun:test';

import type { InstalledGuest } from '@/lib/guests/types';

import { inboxOnPhone, shownPhoneSidebarView, usePhoneSidebarViewStore } from './phoneInbox';
import { homeOnReturn } from './useForkPhoneShell';

const inbox: InstalledGuest = {
  id: 'inbox',
  name: 'Inbox',
  icon: 'inbox',
  source: 'path',
  entry: 'panel/index.html',
  entryMobile: true,
  pageEntry: 'panel/index.html',
  pageMobile: true,
  capabilities: { requested: ['sessions'], granted: ['sessions'] },
};

describe('fork: the Inbox on the phone', () => {
  test('counts only when it is on, approved, and opted into the phone for both its page and its panel', () => {
    expect(inboxOnPhone(inbox)).toBe(true);
    expect(inboxOnPhone(undefined)).toBe(false);
    expect(inboxOnPhone({ ...inbox, enabled: false })).toBe(false);
    expect(inboxOnPhone({ ...inbox, capabilities: { requested: ['sessions'], granted: [] } })).toBe(false);
    expect(inboxOnPhone({ ...inbox, pageMobile: undefined })).toBe(false);
    expect(inboxOnPhone({ ...inbox, entryMobile: undefined })).toBe(false);
  });

  test('the sidebar starts on the Inbox, and shows Sessions whenever the Inbox is not there', () => {
    expect(usePhoneSidebarViewStore.getState().view).toBe('inbox');
    expect(shownPhoneSidebarView('inbox', true)).toBe('inbox');
    expect(shownPhoneSidebarView('sessions', true)).toBe('sessions');
    expect(shownPhoneSidebarView('inbox', false)).toBe('sessions');
  });

  test('coming back to the app opens home only with the setting on and nothing open', () => {
    const idle = { openAtLaunch: true, homeOpen: false, threadOpen: false, draftOpen: false };
    expect(homeOnReturn(idle)).toBe(true);
    expect(homeOnReturn({ ...idle, openAtLaunch: false })).toBe(false);
    expect(homeOnReturn({ ...idle, homeOpen: true })).toBe(false);
    expect(homeOnReturn({ ...idle, threadOpen: true })).toBe(false);
    expect(homeOnReturn({ ...idle, draftOpen: true })).toBe(false);
  });
});
