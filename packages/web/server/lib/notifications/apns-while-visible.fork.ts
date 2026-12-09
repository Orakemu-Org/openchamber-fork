import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import type { IncomingHttpHeaders } from 'node:http';
import { z } from 'zod';

import { hasRelayProvenance } from '../relay/provenance.js';
import { expectVisibleTimeSendFork, inboxApnsConfigPathFork, readInboxApnsConfigFork, type ForkOnlyFlag } from './apns-split.fork.js';
import { hasErrorMessage, isJsonObject, isString } from './inputs.js';
import type { ApnsClearRequest } from './apns-runtime.js';
import type { JsonValue } from './contracts.js';
import type { createPushTags } from './push-tags.js';

type PushTags = ReturnType<typeof createPushTags>;

const SETTING_KEY = 'whileDesktopVisible';
const REQUIRED_FIELDS = ['keyId', 'teamId', 'bundleId', 'p8Path'];
const REMEMBERED_TAGS_LIMIT = 500;
const LOG_PREFIX = '[APNs fork]';

export const whileDesktopVisibleFork = (): boolean => {
  try {
    const parsed: JsonValue = JSON.parse(fs.readFileSync(inboxApnsConfigPathFork(), 'utf8'));
    if (!isJsonObject(parsed) || parsed[SETTING_KEY] !== true) return false;
    return REQUIRED_FIELDS.every((key) => {
      const value = parsed[key];
      return isString(value) && value.trim().length > 0;
    });
  } catch {
    return false;
  }
};

export const focusGateFork = (isWindowFocused: () => boolean, isAnyInteractiveClientVisible: () => boolean) =>
  () => isWindowFocused() && !(isAnyInteractiveClientVisible() && whileDesktopVisibleFork());

const phoneOnlyNidsByTags = new WeakMap<PushTags['open'], Map<string, number>>();

const rememberPhoneOnlyDelivery = (open: PushTags['open'], tag: string, nid: number) => {
  const sent = phoneOnlyNidsByTags.get(open) ?? new Map<string, number>();
  phoneOnlyNidsByTags.set(open, sent);
  sent.delete(tag);
  sent.set(tag, nid);
  for (const oldest of sent.keys()) {
    if (sent.size <= REMEMBERED_TAGS_LIMIT) break;
    sent.delete(oldest);
  }
};

export const sendsWhileDesktopVisibleFork = (pushTags: PushTags, tag: string, nid: JsonValue | undefined): boolean => {
  if (!whileDesktopVisibleFork()) return false;
  const pendingBefore = pushTags.countBadge('');
  expectVisibleTimeSendFork(() => {
    if (pendingBefore === 0) pushTags.clearPendingBadge();
  });
  const delivered = Number(nid);
  if (tag && Number.isFinite(delivered)) rememberPhoneOnlyDelivery(pushTags.open, tag, delivered);
  return true;
};

const cutoffOf = (recorded: JsonValue | undefined, fallback: number) =>
  isString(recorded) ? Number(recorded.slice(recorded.lastIndexOf('@') + 1)) : fallback;

export const settleWhileDesktopVisibleFork = (
  open: PushTags['open'],
  tags: JsonValue[],
  recentlyCleared: ReadonlyMap<JsonValue, JsonValue>,
  badge: number,
  clearApnsNotifications: ((request: ApnsClearRequest & ForkOnlyFlag) => PromiseLike<void> | void) | null,
) => {
  const sent = phoneOnlyNidsByTags.get(open);
  if (!sent || !clearApnsNotifications) return;
  const entries: string[] = [];
  for (const tag of tags) {
    const nid = isString(tag) ? sent.get(tag) : undefined;
    if (!isString(tag) || nid === undefined) continue;
    const cutoff = cutoffOf(recentlyCleared.get(tag), nid);
    if (!(cutoff >= nid)) continue;
    sent.delete(tag);
    entries.push(`${tag}@${cutoff}`);
  }
  if (entries.length === 0) return;
  Promise.resolve(clearApnsNotifications({ tags: entries, badge, forkOnlyFork: true })).catch((error) => {
    console.warn(`${LOG_PREFIX} clearing failed:`, hasErrorMessage(error) ? error.message : error);
  });
};

interface ForkRouteRequest {
  body?: JsonValue | undefined;
  headers: IncomingHttpHeaders;
  socket?: { remoteAddress?: string | null | undefined } | undefined;
}

interface ForkRouteResponse {
  status: (status: number) => ForkRouteResponse;
  json: <Body>(body: Body) => void;
}

export type ForkRouteHandler = (req: ForkRouteRequest, res: ForkRouteResponse) => Promise<void>;

export const WHILE_DESKTOP_VISIBLE_ROUTE_FORK = '/api/push/fork/while-desktop-visible';

const FORWARDING_HEADERS = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip'];
const settingBodySchema = z.object({ [SETTING_KEY]: z.boolean() });

export type RequestScopeFork = { classifyRequestScope?(req: ForkRouteRequest): string } | undefined;

const LOOPBACK_PEERS = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

export const isThisComputerFork = (req: ForkRouteRequest, tunnelAuth: RequestScopeFork) => (
  LOOPBACK_PEERS.includes(req.socket?.remoteAddress ?? '')
  && !hasRelayProvenance(req)
  && req.headers['x-openchamber-relay-connection'] === undefined
  && !FORWARDING_HEADERS.some((header) => req.headers[header] !== undefined)
  && (!tunnelAuth?.classifyRequestScope || tunnelAuth.classifyRequestScope(req) === 'local')
);

const currentState = async () => {
  const configured = !isString(await readInboxApnsConfigFork(fsPromises));
  return { configured, whileDesktopVisible: configured && whileDesktopVisibleFork() };
};

const writeSetting = async (value: boolean) => {
  const file = await fsPromises.realpath(inboxApnsConfigPathFork());
  const { mode } = await fsPromises.stat(file);
  const parsed: JsonValue = JSON.parse(await fsPromises.readFile(file, 'utf8'));
  if (!isJsonObject(parsed)) throw new Error('the fork config is not a JSON object');
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fsPromises.writeFile(temporary, `${JSON.stringify({ ...parsed, [SETTING_KEY]: value }, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await fsPromises.chmod(temporary, mode & 0o777);
    await fsPromises.rename(temporary, file);
  } catch (error) {
    await fsPromises.rm(temporary, { force: true });
    throw error;
  }
};

export const registerWhileDesktopVisibleRouteFork = (app: {
  get: (route: string, handler: ForkRouteHandler) => void;
  post: (route: string, handler: ForkRouteHandler) => void;
}, tunnelAuth: RequestScopeFork) => {
  app.get(WHILE_DESKTOP_VISIBLE_ROUTE_FORK, async (req, res) => {
    if (!isThisComputerFork(req, tunnelAuth)) return res.status(403).json({ error: 'Only this computer can read this setting' });
    res.json(await currentState());
  });

  app.post(WHILE_DESKTOP_VISIBLE_ROUTE_FORK, async (req, res) => {
    if (!isThisComputerFork(req, tunnelAuth)) return res.status(403).json({ error: 'Only this computer can change this setting' });
    const body = settingBodySchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: `${SETTING_KEY} must be true or false` });
    if (!(await currentState()).configured) return res.status(409).json({ error: 'Pushes to OC Inbox are not set up' });
    try {
      await writeSetting(body.data[SETTING_KEY]);
    } catch (error) {
      console.warn(`${LOG_PREFIX} saving the setting failed:`, hasErrorMessage(error) ? error.message : error);
      return res.status(500).json({ error: 'Could not save the setting' });
    }
    res.json(await currentState());
  });
};
