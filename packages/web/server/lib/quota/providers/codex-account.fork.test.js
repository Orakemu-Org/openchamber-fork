import fs from 'fs';
import os from 'os';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { configureOpenCodeCredentials } from '../../opencode/auth.js';
import { fetchQuota } from './codex.js';
import { compareCodexAccounts, codexIdentityOf } from './codex-account.fork.js';

// Generated stand-ins for ChatGPT access tokens: only the claims the check reads, no signature.
const token = ({ email, userId, accountId } = {}) => {
  const claims = {};
  if (email) claims['https://api.openai.com/profile'] = { email };
  if (userId || accountId) claims['https://api.openai.com/auth'] = { chatgpt_user_id: userId, chatgpt_account_id: accountId };
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
};

const REFUSED = { error: { type: 'rejected_by_access_enforcement', code: 'no_matching_rule' } };
const CLI_USAGE = { rate_limit: { primary_window: { used_percent: 12, limit_window_seconds: 18000 } } };
const OWN_USAGE = { rate_limit: { primary_window: { used_percent: 61, limit_window_seconds: 18000 } } };
const UNAVAILABLE = "Usage unavailable for OpenCode's ChatGPT login: the usage endpoint refused this login.";

let codexHome;
let sent;

// OpenCode's stored ChatGPT login, as its credential list reports it.
const opencodeSignsIn = (access, accountID) => configureOpenCodeCredentials({
  list: async () => [{
    id: 'credential-openai', integrationID: 'openai', label: '', active: true,
    value: { type: 'oauth', access, refresh: 'refresh', expires: Date.now() + 3_600_000, metadata: accountID ? { accountID } : {} },
  }],
});
const cliSignsIn = (access, accountId) => fs.writeFileSync(path.join(codexHome, 'auth.json'), JSON.stringify({ tokens: { access_token: access, account_id: accountId } }));

// The usage endpoint answers OpenCode's login with `opencodeAnswer` and anything else with the CLI's numbers.
const usageEndpoint = (opencodeAccess, opencodeAnswer) => {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    sent.push(init.headers.Authorization);
    if (init.headers.Authorization === `Bearer ${opencodeAccess}`) return opencodeAnswer();
    return Response.json(CLI_USAGE);
  }));
};

beforeEach(() => {
  sent = [];
  codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-home-fork-'));
  process.env.CODEX_HOME = codexHome;
});

afterEach(() => {
  configureOpenCodeCredentials(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.CODEX_HOME;
  fs.rmSync(codexHome, { recursive: true, force: true });
});

describe('Codex usage belongs to the login OpenCode spends', () => {
  it('reads it through the Codex app only when that is the same account', async () => {
    const own = token({ email: 'Owner@Example.test', userId: 'user_1', accountId: 'acct_1' });
    opencodeSignsIn(own, 'acct_1');
    cliSignsIn(token({ email: 'owner@example.test', userId: 'user_1', accountId: 'acct_1' }), 'acct_1');
    usageEndpoint(own, () => Response.json(REFUSED, { status: 401 }));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows['5h'].usedPercent).toBe(12);
    expect(result.accountLabel).toBe('owner@example.test');
    expect(sent).toHaveLength(2);
  });

  it('never shows another account\'s numbers: the Codex app is never asked, and the login is unavailable', async () => {
    const log = vi.spyOn(console, 'log');
    const warn = vi.spyOn(console, 'warn');
    const own = token({ email: 'work@example.test', userId: 'user_1', accountId: 'acct_1' });
    opencodeSignsIn(own, 'acct_1');
    cliSignsIn(token({ email: 'home@example.test', userId: 'user_2', accountId: 'acct_2' }), 'acct_2');
    usageEndpoint(own, () => Response.json(REFUSED, { status: 401 }));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.usage).toBeNull();
    expect(result.error).toBe(`${UNAVAILABLE} The Codex app is signed in to another account, so its numbers are not shown.`);
    expect(sent).toEqual([`Bearer ${own}`]);
    expect([...log.mock.calls, ...warn.mock.calls]).toEqual([]);
  });

  it('does not use the Codex app when the two logins cannot be compared', async () => {
    opencodeSignsIn('opaque-token', undefined);
    cliSignsIn(token({ email: 'home@example.test', userId: 'user_2' }), 'acct_2');
    usageEndpoint('opaque-token', () => Response.json(REFUSED, { status: 401 }));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe(`${UNAVAILABLE} The Codex app's login could not be matched to it, so its numbers are not shown.`);
    expect(sent).toEqual(['Bearer opaque-token']);
  });

  it('says the login is unavailable without a Codex app login', async () => {
    const own = token({ email: 'work@example.test' });
    opencodeSignsIn(own);
    usageEndpoint(own, () => Response.json(REFUSED, { status: 401 }));

    expect((await fetchQuota()).error).toBe(UNAVAILABLE);
  });

  it('names the login its own numbers come from', async () => {
    const own = token({ email: 'work@example.test', accountId: 'acct_1' });
    opencodeSignsIn(own, 'acct_1');
    cliSignsIn(token({ email: 'home@example.test' }), 'acct_2');
    usageEndpoint(own, () => Response.json(OWN_USAGE));

    const result = await fetchQuota();

    expect(result.usage.windows['5h'].usedPercent).toBe(61);
    expect(result.accountLabel).toBe('work@example.test');
    expect(sent).toEqual([`Bearer ${own}`]);
  });
});

describe('comparing two ChatGPT logins', () => {
  const identity = (claims, accountId = null) => codexIdentityOf(token(claims), accountId);

  it('matches the same person by user id or email, case aside', () => {
    expect(compareCodexAccounts(identity({ userId: 'u1' }), identity({ userId: 'u1' }))).toBe('same');
    expect(compareCodexAccounts(identity({ email: 'A@x.test' }), identity({ email: 'a@x.test' }))).toBe('same');
  });

  it('tells apart two people in one workspace, and one person in two workspaces', () => {
    expect(compareCodexAccounts(identity({ userId: 'u1', accountId: 'team' }), identity({ userId: 'u2', accountId: 'team' }))).toBe('different');
    expect(compareCodexAccounts(identity({ email: 'a@x.test' }, 'personal'), identity({ email: 'a@x.test' }, 'team'))).toBe('different');
  });

  it('does not match on the workspace alone, or with nothing to compare', () => {
    expect(compareCodexAccounts(identity({ accountId: 'team' }), identity({ accountId: 'team' }))).toBe('unknown');
    expect(compareCodexAccounts(codexIdentityOf('opaque', null), identity({ email: 'a@x.test' }))).toBe('unknown');
    expect(compareCodexAccounts(identity({ email: 'a@x.test' }), identity({ userId: 'u1' }))).toBe('unknown');
  });
});
