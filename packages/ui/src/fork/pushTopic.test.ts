import { describe, expect, test } from 'bun:test';

import { readPushTopic } from './pushTopic';

describe('fork: the push topic the phone registers with', () => {
  test('is the app\'s bundle id, and null whenever it cannot be read', async () => {
    expect(await readPushTopic(async () => ({ id: 'dev.example.OpenChamberInbox' }))).toBe('dev.example.OpenChamberInbox');
    expect(await readPushTopic(async () => ({ id: '  ' }))).toBeNull();
    expect(await readPushTopic(async () => ({}))).toBeNull();
    expect(await readPushTopic(async () => { throw new Error('not implemented on web'); })).toBeNull();
  });
});
