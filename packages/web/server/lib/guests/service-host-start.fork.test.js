// Fork test: a service's sessions.start can make a lead in a new worktree and
// link an item to it (the OpenChamber Inbox extension starts Linear work this way).
import { describe, expect, test, vi } from 'vitest';

import { serviceHostCallSchema } from '@openchamber/sdk/schemas';

import { createGuestMarks } from './marks.js';
import { createServiceHostApi } from './service-host-api.js';

const guest = {
  id: 'inbox',
  name: 'Inbox',
  enabled: true,
  service: { entry: 'service/main.js', runtime: 'host' },
  sessionControl: {},
  capabilityGrants: ['service', 'sessionControl'],
};

const link = { url: 'https://linear.app/example/issue/ENG-7/a-title', title: 'A title', kind: 'issue', identifier: 'ENG-7' };

const harness = (execute) => {
  const control = {
    resolveSessionDirectory: vi.fn(async () => '/repo'),
    execute: vi.fn(execute),
    stopSession: vi.fn(),
    answerPermission: vi.fn(),
    answerForm: vi.fn(),
    dismissOpenForms: vi.fn(),
  };
  const guestIdOfToken = (token) => (token === 'live-token' ? 'inbox' : null);
  const api = createServiceHostApi({
    listGuests: async () => [guest],
    control,
    instructions: { set: vi.fn() },
    readSettings: async () => ({}),
    emitToFrames: vi.fn(),
    setConfigurationNote: vi.fn(),
    marks: createGuestMarks({ guestIdOfToken }),
    providerAccounts: { list: vi.fn(), activate: vi.fn() },
    guestIdOfToken,
  });
  return { control, start: (input) => api.serve({ bearer: 'live-token', body: { method: 'sessions.start', input } }) };
};

const created = async (action) => (action === 'session.create' ? { sessionId: 'ses_new', directory: '/repo-worktrees/eng-7' } : {});

describe('sessions.start with a lead, a worktree and a link (fork)', () => {
  test('creates the session with the extra keys, then links the item to it', async () => {
    const { control, start } = harness(created);
    const answer = await start({ prompt: 'Plan ENG-7', projectId: 'proj', lead: true, worktree: 'eng-7-a-title', link });
    expect(answer).toEqual({ status: 200, body: { result: { sessionId: 'ses_new', directory: '/repo-worktrees/eng-7', linked: true } } });
    expect(control.execute.mock.calls[0]).toEqual([
      'session.create',
      { prompt: 'Plan ENG-7', projectId: 'proj', lead: true, worktree: 'eng-7-a-title' },
      undefined,
      { startedByExtension: 'inbox' },
    ]);
    expect(control.execute.mock.calls[1]).toEqual([
      'session.link', { sessionId: 'ses_new', directory: '/repo-worktrees/eng-7', link }, undefined, { startedByExtension: 'inbox' },
    ]);
  });

  test('keeps and reports the created session when linking fails', async () => {
    const { start } = harness(async (action) => {
      if (action === 'session.link') throw new Error('link store unavailable');
      return created(action);
    });
    const answer = await start({ prompt: 'Work on ENG-7', projectId: 'proj', worktree: 'eng-7', link });
    expect(answer).toEqual({ status: 200, body: { result: { sessionId: 'ses_new', directory: '/repo-worktrees/eng-7', linked: false } } });
  });

  test('without a link it answers as before', async () => {
    const { control, start } = harness(created);
    expect(await start({ prompt: 'hi', projectId: 'proj' })).toEqual({ status: 200, body: { result: { sessionId: 'ses_new', directory: '/repo-worktrees/eng-7' } } });
    expect(control.execute).toHaveBeenCalledTimes(1);
  });

  test('refuses ownWork, unknown keys and a link that is not https', () => {
    const parse = (input) => serviceHostCallSchema.safeParse({ method: 'sessions.start', input }).success;
    expect(parse({ prompt: 'go', lead: true, worktree: 'w', branch: 'b', folder: 'f', link })).toBe(true);
    expect(parse({ prompt: 'go', lead: true, ownWork: true })).toBe(false);
    expect(parse({ prompt: 'go', startRef: 'main' })).toBe(false);
    expect(parse({ prompt: 'go', link: { ...link, url: 'http://linear.app/x' } })).toBe(false);
    expect(parse({ prompt: 'go', link: { ...link, kind: 'pull' } })).toBe(false);
  });
});
