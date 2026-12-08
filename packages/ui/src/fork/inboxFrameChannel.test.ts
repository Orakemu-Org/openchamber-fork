import { describe, expect, test } from 'bun:test';

import { INBOX_FRAME_CHANNEL, inboxFrameMessageSchema, isInboxFrame } from './inboxFrameChannel';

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

  test('takes messages from the sidebar pane frame and the Inbox panel on the rail only', () => {
    expect(isInboxFrame({ inPane: true, title: 'Inbox' }, 'Inbox')).toBe(true);
    expect(isInboxFrame({ inPane: false, title: 'Inbox' }, 'Inbox')).toBe(true);
    expect(isInboxFrame({ inPane: false, title: 'Tracker' }, 'Inbox')).toBe(false);
    expect(isInboxFrame({ inPane: false, title: 'Inbox' }, undefined)).toBe(false);
  });
});
