import { z } from 'zod';

import { asNonEmptyString } from '../utils/index.js';

type CodexIdentity = { accountId: string | null; userId: string | null; email: string | null };

type CodexAccountMatch = 'same' | 'different' | 'unknown';

const claimsSchema = z.object({
  'https://api.openai.com/auth': z.object({
    chatgpt_account_id: z.unknown().optional(),
    chatgpt_user_id: z.unknown().optional(),
    user_id: z.unknown().optional(),
  }).partial().optional(),
  'https://api.openai.com/profile': z.object({ email: z.unknown().optional() }).partial().optional(),
});

const claimsOf = (token: string | null) => {
  const part = token?.split('.')[1];
  if (!part) return null;
  try {
    const parsed = claimsSchema.safeParse(JSON.parse(Buffer.from(part, 'base64url').toString('utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export const codexIdentityOf = (accessToken: string | null, accountId: string | null): CodexIdentity => {
  const claims = claimsOf(accessToken);
  const auth = claims?.['https://api.openai.com/auth'];
  const email = asNonEmptyString(claims?.['https://api.openai.com/profile']?.email);
  return {
    accountId: accountId ?? asNonEmptyString(auth?.chatgpt_account_id),
    userId: asNonEmptyString(auth?.chatgpt_user_id) ?? asNonEmptyString(auth?.user_id),
    email: email ? email.toLowerCase() : null,
  };
};

export const compareCodexAccounts = (opencode: CodexIdentity, cli: CodexIdentity): CodexAccountMatch => {
  const keys = ['accountId', 'userId', 'email'] as const;
  if (keys.some((key) => opencode[key] !== null && cli[key] !== null && opencode[key] !== cli[key])) return 'different';
  const samePerson = (['userId', 'email'] as const).some((key) => opencode[key] !== null && opencode[key] === cli[key]);
  return samePerson ? 'same' : 'unknown';
};

type StoredCredential = { access?: unknown; token?: unknown; accountId?: unknown } | null;

type CliLogin = { accessToken: string; accountId: string | null } | null;

const identityOfCredential = (entry: StoredCredential): CodexIdentity => (
  codexIdentityOf(asNonEmptyString(entry?.access) ?? asNonEmptyString(entry?.token), asNonEmptyString(entry?.accountId))
);

export const codexCliIsOpenCodesAccountFork = (entry: StoredCredential, login: CliLogin): boolean => (
  login !== null && compareCodexAccounts(identityOfCredential(entry), codexIdentityOf(login.accessToken, login.accountId)) === 'same'
);

export const CODEX_UNAVAILABLE_FORK = "Usage unavailable for OpenCode's ChatGPT login";

export const codexUnavailableFork = (entry: StoredCredential, login: CliLogin): string => {
  const refused = `${CODEX_UNAVAILABLE_FORK}: the usage endpoint refused this login.`;
  if (!login) return refused;
  const match = compareCodexAccounts(identityOfCredential(entry), codexIdentityOf(login.accessToken, login.accountId));
  if (match === 'different') return `${refused} The Codex app is signed in to another account, so its numbers are not shown.`;
  if (match === 'unknown') return `${refused} The Codex app's login could not be matched to it, so its numbers are not shown.`;
  return `${refused} Reading it through the Codex app's login of the same account failed too.`;
};

export const ownLoginLabelFork = (answer: { email?: unknown } | null, entry: StoredCredential): string | null => (
  asNonEmptyString(answer?.email) ?? identityOfCredential(entry).email
);
