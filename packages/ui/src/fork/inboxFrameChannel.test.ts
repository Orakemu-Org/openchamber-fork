import { describe, expect, test } from 'bun:test';

import { listWorktreeNames } from './inboxNames';
import { INBOX_FRAME_CHANNEL } from './inboxFrames';
import { frameDeviceOffers, inboxFrameHello, inboxFrameMessageSchema, inboxFrameRequestSchema } from './inboxFrameChannel';

type PostedMessage = Record<string, string | number | boolean> | string | null;

const actionOf = (data: PostedMessage) => {
  const parsed = inboxFrameMessageSchema.safeParse(data);
  return parsed.success ? parsed.data.action : null;
};

describe('Inbox frame channel', () => {
  test('reads the two actions the Inbox sends', () => {
    expect(actionOf({ channel: INBOX_FRAME_CHANNEL, v: 1, action: 'return-focus' })).toBe('return-focus');
    expect(actionOf({ channel: INBOX_FRAME_CHANNEL, v: 1, action: 'switch-view' })).toBe('switch-view');
  });

  test('ignores anything that is not exactly that shape', () => {
    const rejected: PostedMessage[] = [
      null,
      'return-focus',
      { channel: INBOX_FRAME_CHANNEL, v: 1, action: 'open-settings' },
      { channel: INBOX_FRAME_CHANNEL, v: 2, action: 'return-focus' },
      { channel: 'openchamber.sdk', v: 1, action: 'return-focus' },
      { channel: INBOX_FRAME_CHANNEL, action: 'return-focus' },
      { channel: INBOX_FRAME_CHANNEL, v: 1, action: 'return-focus', extra: true },
    ];
    for (const data of rejected) expect(actionOf(data)).toBeNull();
  });

});

describe('Inbox frame channel, version 2', () => {
  const request = (data: Record<string, unknown>) => inboxFrameRequestSchema.safeParse({ channel: INBOX_FRAME_CHANNEL, v: 2, id: 'r1', ...data });

  test('reads requests with an id, each action with exactly its payload', () => {
    expect(request({ action: 'hello' }).success).toBe(true);
    expect(request({ action: 'return-focus' }).success).toBe(true);
    expect(request({ action: 'list-skills', payload: { projectId: 'p1' } }).success).toBe(true);
    expect(request({ action: 'list-skills', payload: { directory: '/work/a', text: 'Use $writer' } }).success).toBe(true);
    expect(request({ action: 'open-draft', payload: { projectId: 'p1', worktree: true } }).success).toBe(true);
    expect(request({ action: 'new-thread' }).success).toBe(true);
    expect(request({ action: 'open-draft', payload: { projectId: 'p1' } }).success).toBe(false);
    expect(request({ action: 'go-home' }).success).toBe(true);
    expect(request({ action: 'home-settings', payload: {} }).success).toBe(true);
    expect(request({ action: 'home-settings', payload: { set: { escapeGoesHome: false } } }).success).toBe(true);
    expect(request({ action: 'home-settings', payload: { set: { escapeGoesHome: 'no' } } }).success).toBe(false);
    expect(request({ action: 'home-settings', payload: { set: { other: true } } }).success).toBe(false);
    expect(request({ action: 'worktree-names' }).success).toBe(true);
    expect(request({ action: 'get-usage' }).success).toBe(true);
    expect(request({ action: 'open-usage' }).success).toBe(true);
    expect(request({ action: 'get-usage', payload: { refresh: true } }).success).toBe(true);
    expect(request({ action: 'get-usage', payload: { providers: ['claude'] } }).success).toBe(false);
    expect(request({ action: 'rename', payload: { sessionId: 'ses_1', title: 'Fix the parser' } }).success).toBe(true);
    expect(request({ action: 'rename-task', payload: { directory: '/work/a-wt', title: 'Parser' } }).success).toBe(true);
    expect(request({ action: 'rename', payload: { sessionId: 'ses_1', title: '   ' } }).success).toBe(false);
    expect(request({ action: 'rename', payload: { sessionId: 'ses_1', title: 'x'.repeat(201) } }).success).toBe(false);
    expect(request({ action: 'rename', payload: { sessionId: 'ses_1' } }).success).toBe(false);
    expect(request({ action: 'rename-task', payload: { directory: '/work/a-wt', title: 'Parser', by: 'agent' } }).success).toBe(false);
  });

  test('refuses anything else: no id, unknown action, extra keys, a wrong payload, version 1 shapes', () => {
    expect(inboxFrameRequestSchema.safeParse({ channel: INBOX_FRAME_CHANNEL, v: 2, action: 'hello' }).success).toBe(false);
    expect(request({ action: 'open-settings' }).success).toBe(false);
    expect(request({ action: 'hello', extra: 1 }).success).toBe(false);
    expect(request({ action: 'list-skills', payload: { projectId: 'p1', other: true } }).success).toBe(false);
    expect(request({ action: 'list-skills' }).success).toBe(false);
    expect(inboxFrameRequestSchema.safeParse({ channel: INBOX_FRAME_CHANNEL, v: 1, id: 'r1', action: 'hello' }).success).toBe(false);
    expect(request({ id: '', action: 'hello' }).success).toBe(false);
  });

  test('hello names the version and every action', () => {
    expect(inboxFrameHello('desktop')).toEqual({ version: 2, actions: ['hello', 'return-focus', 'switch-view', 'list-skills', 'open-draft', 'new-thread', 'go-home', 'home-settings', 'rename', 'rename-task', 'worktree-names', 'get-usage', 'open-usage', 'frame-events', 'open-next', 'cancel-next', 'countdown-key', 'session-tabs', 'background-activity'], pending: [], homeKey: 'mod+h', handledKey: 'mod+shift+d' });
    expect(inboxFrameHello('desktop', ['new-thread']).pending).toEqual(['new-thread']);
  });

  test('a phone frame is offered no key-only action and no home key, and is refused the actions', () => {
    expect(inboxFrameHello('phone')).toEqual({ version: 2, actions: ['hello', 'list-skills', 'open-draft', 'go-home', 'home-settings', 'rename', 'rename-task', 'worktree-names', 'get-usage', 'open-usage', 'page-status', 'page-events', 'background-activity'], pending: [], homeKey: null, handledKey: null });
    for (const action of ['return-focus', 'switch-view', 'new-thread', 'frame-events', 'open-next', 'cancel-next', 'countdown-key', 'session-tabs'] as const) {
      expect(frameDeviceOffers('phone', action)).toBe(false);
      expect(frameDeviceOffers('desktop', action)).toBe(true);
    }
    expect(frameDeviceOffers('phone', 'rename')).toBe(true);
  });

  test('reads open-next, frame-events and session-tabs with exactly their payloads', () => {
    const next = { sessionId: 'ses_1', title: 'Tidy', left: 2, delayMs: 2_000 };
    expect(request({ action: 'open-next', payload: next }).success).toBe(true);
    expect(request({ action: 'open-next', payload: { ...next, delayMs: 60_000 } }).success).toBe(true);
    expect(request({ action: 'open-next', payload: { ...next, title: ' ' } }).success).toBe(false);
    expect(request({ action: 'open-next', payload: { ...next, left: 1.5 } }).success).toBe(false);
    expect(request({ action: 'open-next', payload: { ...next, extra: true } }).success).toBe(false);
    expect(request({ action: 'cancel-next' }).success).toBe(true);
    expect(request({ action: 'countdown-key', payload: { key: 'next', sessionId: 'ses_1' } }).success).toBe(true);
    expect(request({ action: 'countdown-key', payload: { key: 'Tab', sessionId: 'ses_1' } }).success).toBe(false);
    expect(request({ action: 'frame-events', payload: { events: ['message-sent', 'tabs-changed'] } }).success).toBe(true);
    expect(request({ action: 'session-tabs', payload: { sessionIds: ['ses_1'] } }).success).toBe(true);
    expect(request({ action: 'session-tabs', payload: { sessionIds: Array.from({ length: 2_001 }, (_, index) => `ses_${index}`) } }).success).toBe(false);
  });

  test('only a phone frame may report the page status for the phone\'s bar', () => {
    expect(frameDeviceOffers('phone', 'page-status')).toBe(true);
    expect(frameDeviceOffers('desktop', 'page-status')).toBe(false);
    const status = (payload: unknown) => inboxFrameRequestSchema.safeParse({ channel: INBOX_FRAME_CHANNEL, v: 2, id: 's1', action: 'page-status', payload }).success;
    expect(status({ text: 'All quiet', attention: false })).toBe(true);
    expect(status({ text: ' ', attention: false })).toBe(false);
    expect(status({ text: 'x'.repeat(61), attention: true })).toBe(false);
    expect(status({ text: 'All quiet' })).toBe(false);
  });

  test('only a phone frame may name the bar events its page handles', () => {
    expect(frameDeviceOffers('phone', 'page-events')).toBe(true);
    expect(frameDeviceOffers('desktop', 'page-events')).toBe(false);
    const events = (payload: { events: string | string[]; extra?: boolean }) => inboxFrameRequestSchema.safeParse({ channel: INBOX_FRAME_CHANNEL, v: 2, id: 'e1', action: 'page-events', payload }).success;
    expect(events({ events: ['new-list'] })).toBe(true);
    expect(events({ events: [] })).toBe(true);
    expect(events({ events: [''] })).toBe(false);
    expect(events({ events: 'new-list' })).toBe(false);
    expect(events({ events: ['new-list'], extra: true })).toBe(false);
  });
});

describe('worktree names for the Inbox', () => {
  test('lists each worktree once by its normalized folder, with its branch and task title', () => {
    const worktree = (path: string, branch: string, title: string | undefined) => ({ path, projectDirectory: '/work/a', branch, label: branch, title });
    const names = listWorktreeNames(new Map([
      ['/work/a', [worktree('/work/a-wt/', 'fix-parser', ' Fix the parser '), worktree('/work/a-wt2', 'agile-chipmunk', undefined)]],
      ['/work/b', [worktree('/work/a-wt', 'fix-parser', 'Fix the parser')]],
    ]));
    expect(names).toEqual([
      { directory: '/work/a-wt', branch: 'fix-parser', title: 'Fix the parser' },
      { directory: '/work/a-wt2', branch: 'agile-chipmunk', title: null },
    ]);
  });
});
