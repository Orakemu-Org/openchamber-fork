import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { z } from 'zod';

import { isThisComputerFork, type ForkRouteHandler, type RequestScopeFork } from './apns-while-visible.fork.js';
import { hasErrorMessage, isJsonObject } from './inputs.js';
import type { JsonValue } from './contracts.js';
import type { createPushTags, PushClaim } from './push-tags.js';

type PushTags = ReturnType<typeof createPushTags>;

const SETTINGS_PATH_ENV = 'OPENCHAMBER_INBOX_SETTINGS';
const SETTING_KEY = 'notifyWhileSubagentsRun';
const LOG_PREFIX = '[Notifications fork]';

export const NOTIFY_WHILE_SUBAGENTS_RUN_ROUTE_FORK = '/api/notifications/fork/while-subagents-run';

export const inboxSettingsPathFork = () => {
  const fromEnv = process.env[SETTINGS_PATH_ENV]?.trim();
  return fromEnv || nodePath.join(os.homedir(), '.config', 'openchamber-inbox', 'settings.json');
};

const readSettingsFile = (): { [key: string]: JsonValue | undefined } => {
  try {
    const parsed: JsonValue = JSON.parse(fs.readFileSync(inboxSettingsPathFork(), 'utf8'));
    return isJsonObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export const notifiesWhileSubagentsRunFork = (): boolean => readSettingsFile()[SETTING_KEY] !== false;

type PausedIdles = { passing: Set<string>; announced: Map<string, PushClaim> };

const pausedIdlesByTags = new WeakMap<PushTags['open'], PausedIdles>();

const pausedIdlesOf = (open: PushTags['open']): PausedIdles => {
  const known = pausedIdlesByTags.get(open);
  if (known) return known;
  const created: PausedIdles = { passing: new Set(), announced: new Map() };
  pausedIdlesByTags.set(open, created);
  return created;
};

export const holdsForSubagentsFork = (pushTags: PushTags, sessionId: string, paused: boolean): boolean => {
  const pausedIdles = pausedIdlesOf(pushTags.open);
  pausedIdles.passing.delete(sessionId);
  if (!paused) {
    pausedIdles.announced.delete(sessionId);
    return false;
  }
  if (!notifiesWhileSubagentsRunFork()) return true;
  const shown = pushTags.open.get(`ready-${sessionId}`);
  if (shown && !shown.skipTurnStart) {
    shown.skipTurnStart = true;
    pushTags.persist();
  }
  if (shown !== undefined && pausedIdles.announced.get(sessionId) === shown) return true;
  pausedIdles.announced.delete(sessionId);
  pausedIdles.passing.add(sessionId);
  return false;
};

export const keepsThroughSubagentRunsFork = (pushTags: PushTags, claim: PushClaim) => {
  const pausedIdles = pausedIdlesOf(pushTags.open);
  if (!pausedIdles.passing.delete(claim.sessionId)) return;
  claim.skipTurnStart = true;
  pausedIdles.announced.set(claim.sessionId, claim);
};

const settingBodySchema = z.object({ [SETTING_KEY]: z.boolean() });

const writeSetting = async (value: boolean) => {
  const file = inboxSettingsPathFork();
  await fsPromises.mkdir(nodePath.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fsPromises.writeFile(temporary, `${JSON.stringify({ ...readSettingsFile(), [SETTING_KEY]: value }, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await fsPromises.rename(temporary, file);
  } catch (error) {
    await fsPromises.rm(temporary, { force: true });
    throw error;
  }
};

export const registerSubagentReadyRouteFork = (app: {
  get: (route: string, handler: ForkRouteHandler) => void;
  post: (route: string, handler: ForkRouteHandler) => void;
}, tunnelAuth: RequestScopeFork) => {
  app.get(NOTIFY_WHILE_SUBAGENTS_RUN_ROUTE_FORK, async (req, res) => {
    if (!isThisComputerFork(req, tunnelAuth)) return res.status(403).json({ error: 'Only this computer can read this setting' });
    res.json({ [SETTING_KEY]: notifiesWhileSubagentsRunFork() });
  });

  app.post(NOTIFY_WHILE_SUBAGENTS_RUN_ROUTE_FORK, async (req, res) => {
    if (!isThisComputerFork(req, tunnelAuth)) return res.status(403).json({ error: 'Only this computer can change this setting' });
    const body = settingBodySchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: `${SETTING_KEY} must be true or false` });
    try {
      await writeSetting(body.data[SETTING_KEY]);
    } catch (error) {
      console.warn(`${LOG_PREFIX} saving the setting failed:`, hasErrorMessage(error) ? error.message : error);
      return res.status(500).json({ error: 'Could not save the setting' });
    }
    res.json({ [SETTING_KEY]: notifiesWhileSubagentsRunFork() });
  });
};
