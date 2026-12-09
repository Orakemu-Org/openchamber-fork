# Fork: Codex usage belongs to the login OpenCode spends

Upstream's Codex provider reads usage with OpenCode's own OpenAI login and,
when the usage endpoint refuses it (`401 rejected_by_access_enforcement`),
reads it with the Codex CLI's login (`~/.codex/auth.json`) instead. The two
can be different ChatGPT accounts, so the Usage panel and the Inbox's Limits
showed room left while OpenCode was out of it. The fork keeps that fallback
only when it reads the same account.

## Ownership

`codex-account.fork.ts` owns:

- the identity of a login: the ChatGPT workspace (`accountId` from the stored
  credential or the token's `chatgpt_account_id` claim), the user
  (`chatgpt_user_id` or `user_id`) and the email (the profile claim, compared
  without case). Read from the access token's claims in memory; nothing is
  verified, stored, printed or logged;
- the comparison: `same` when a user id or an email is present on both sides
  and equal, and nothing present on both sides differs; `different` when
  anything present on both sides differs; `unknown` otherwise (an opaque
  token, or only the workspace to compare);
- the unavailable state's text and the account line of OpenCode's own reading.

Hooks in `codex.ts` (6 lines changed, none added): the import on the
`codex-credential.js` import line; `usageFromCodexCli(entry)` takes OpenCode's
credential and returns nothing unless `codexCliIsOpenCodesAccountFork` says
the CLI login is the same account (2 lines), and the call passes it (1
line); the successful reading of
OpenCode's own login names its account with `ownLoginLabelFork` (the answer's
email, else the token's); the failure after a refusal is
`codexUnavailableFork(...)`.

## Invariants

- Usage for the `codex` provider is OpenCode's login's, or nothing: the CLI
  login is asked only when it is provably the same account; a different or
  incomparable CLI login is never sent to the endpoint.
- The account line (`accountLabel`) names the login the request used.
- Without a reading the result is `ok: false` with the error
  "Usage unavailable for OpenCode's ChatGPT login: the usage endpoint refused
  this login." and one more sentence when a CLI login exists: it is another
  account, it could not be matched, or it was the same account and failed too.
  The Inbox side (`packages/ui/src/fork/inboxUsage.ts`) recognises that
  prefix, so it must not change without that file.

## Decisions

### Why a same user and not a same workspace

Several people in one ChatGPT team share the workspace id, and their limits
are their own, so the workspace alone proves nothing; a person in two
workspaces (personal and team) has two usage pools, so a differing workspace
disproves the match even with the same email.

### Why no second "Codex app, another account" entry

It would need a provider id of its own in upstream's provider registry and
the UI's lists, for numbers that do not limit OpenCode. The unavailable
message says the Codex app is signed in to another account; its usage stays
in the Codex app.

### Why upstream's Codex tests are left failing

Eight cases of `codex.test.js` pin the fallback without the account check and
its old message. They fail on purpose and `update.sh` does not run them;
`codex-account.fork.test.js` covers the fork's rule.
