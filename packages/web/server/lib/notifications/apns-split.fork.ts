import os from 'node:os';
import nodePath from 'node:path';

import { sessionKeyFor } from './session-key.js';
import { isJsonObject, isString } from './inputs.js';
import type { ApnsClearRequest, ApnsPayload, createApnsRuntime } from './apns-runtime.js';
import type { JsonValue } from './contracts.js';

type ApnsRuntime = ReturnType<typeof createApnsRuntime>;
type ApnsDependencies = Parameters<typeof createApnsRuntime>[0];
type DirectConfig = NonNullable<Awaited<ReturnType<ApnsRuntime['resolveApnsConfig']>>>;
type ApnsSplitRuntime = Omit<ApnsRuntime, 'addOrUpdateApnsToken' | 'sendApnsToAllUiSessions' | 'clearApnsNotifications'> & {
  addOrUpdateApnsToken: (
    uiSessionToken: string, deviceToken: string, userAgent?: string, platform?: string, environment?: string, pushKey?: JsonValue, topic?: JsonValue,
  ) => Promise<void>;
  sendApnsToAllUiSessions: (payload?: ApnsPayload, options?: ApnsSendOptionsFork) => Promise<void>;
  clearApnsNotifications: (request?: ApnsClearRequest & ForkOnlyFlag) => Promise<void>;
};

export interface ForkOnlyFlag {
  forkOnlyFork?: boolean;
  forkBadge?: number;
}

export interface ApnsSendOptionsFork {
  officialPhoneOnly?: boolean | undefined;
  forkBadge?: number;
}

const CONFIG_PATH_ENV = 'OPENCHAMBER_INBOX_APNS_CONFIG';
const FORK_TOKENS_FILE = 'apns-tokens.fork.json';
const LOG_PREFIX = '[APNs fork]';

export const inboxApnsConfigPathFork = () => {
  const fromEnv = process.env[CONFIG_PATH_ENV]?.trim();
  return fromEnv || nodePath.join(os.homedir(), '.config', 'openchamber-inbox', 'apns.json');
};

const expandHome = (value: string) => (value === '~' || value.startsWith('~/') ? nodePath.join(os.homedir(), value.slice(1)) : value);

const textField = (source: { [key: string]: JsonValue | undefined }, key: string) => {
  const value = source[key];
  return isString(value) && value.trim().length > 0 ? value.trim() : null;
};

export const readInboxApnsConfigFork = async (fsPromises: Pick<ApnsDependencies['fsPromises'], 'readFile'>): Promise<DirectConfig | string> => {
  const file = inboxApnsConfigPathFork();
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(await fsPromises.readFile(file, 'utf8'));
  } catch (error) {
    return error instanceof SyntaxError ? `${file} is not valid JSON` : `cannot read ${file}`;
  }
  if (!isJsonObject(parsed)) return `${file} is not a JSON object`;
  const fields = { keyId: textField(parsed, 'keyId'), teamId: textField(parsed, 'teamId'), bundleId: textField(parsed, 'bundleId'), p8Path: textField(parsed, 'p8Path') };
  const { keyId, teamId, bundleId, p8Path } = fields;
  if (!keyId || !teamId || !bundleId || !p8Path) {
    return `${file} lacks ${Object.entries(fields).filter(([, value]) => !value).map(([key]) => key).join(', ')}`;
  }
  let p8: string;
  try {
    p8 = (await fsPromises.readFile(expandHome(p8Path), 'utf8')).trim();
  } catch {
    return `cannot read the key file named by p8Path in ${file}`;
  }
  if (!p8.includes('PRIVATE KEY')) return `the key file named by p8Path in ${file} is not a .p8 key`;
  return { keyId, teamId, bundleId, p8, environment: null };
};

let visibleTimeSend: (() => void) | null = null;

export const expectVisibleTimeSendFork = (beforeSend: () => void) => {
  visibleTimeSend = beforeSend;
  queueMicrotask(() => {
    if (visibleTimeSend === beforeSend) visibleTimeSend = null;
  });
};

const takeVisibleTimeSend = () => {
  const beforeSend = visibleTimeSend;
  visibleTimeSend = null;
  beforeSend?.();
  return beforeSend !== null;
};

export const createApnsSplitFork = (createRuntime: typeof createApnsRuntime, deps: ApnsDependencies): ApnsSplitRuntime => {
  const { fsPromises } = deps;
  let reportedProblem: string | null = null;

  const report = (problem: string | null) => {
    if (problem === reportedProblem) return;
    reportedProblem = problem;
    if (problem) console.warn(`${LOG_PREFIX} fork app pushes are off: ${problem}`);
  };

  const readConfig = async () => {
    const result = await readInboxApnsConfigFork(fsPromises);
    report(isString(result) ? result : null);
    return isString(result) ? null : result;
  };

  const upstream = createRuntime(deps);
  const fork = createRuntime({
    ...deps,
    APNS_TOKENS_FILE_PATH: nodePath.join(deps.path.dirname(deps.APNS_TOKENS_FILE_PATH), FORK_TOKENS_FILE),
    directConfigFork: readConfig,
  });

  const addOrUpdateApnsToken = async (
    uiSessionToken: string, deviceToken: string, userAgent?: string, platform?: string, environment?: string, pushKey?: JsonValue, topic?: JsonValue,
  ) => {
    const requestedTopic = isString(topic) ? topic.trim() : '';
    const config = requestedTopic ? await readConfig() : null;
    if (!config || requestedTopic !== config.bundleId) {
      await upstream.addOrUpdateApnsToken(uiSessionToken, deviceToken, userAgent, platform, environment, pushKey);
      return;
    }
    await fork.addOrUpdateApnsToken(uiSessionToken, deviceToken, userAgent, platform, environment, pushKey);
    if (!uiSessionToken || deviceToken.trim().length === 0) return;
    await upstream.removeApnsDevicesOfSessions([sessionKeyFor(uiSessionToken)], new Set());
    await upstream.removeApnsTokenFromAllSessions(deviceToken.trim());
  };

  const removeApnsToken = async (uiSessionToken: string, deviceToken: string) => {
    await Promise.all([upstream.removeApnsToken(uiSessionToken, deviceToken), fork.removeApnsToken(uiSessionToken, deviceToken)]);
  };

  const removeApnsTokenFromAllSessions = async (deviceToken: JsonValue | undefined) => {
    await Promise.all([upstream.removeApnsTokenFromAllSessions(deviceToken), fork.removeApnsTokenFromAllSessions(deviceToken)]);
  };

  const removeApnsDevicesOfSessions = async (sessionKeys: string[], keep: Set<string>) => {
    await Promise.all([upstream.removeApnsDevicesOfSessions(sessionKeys, keep), fork.removeApnsDevicesOfSessions(sessionKeys, keep)]);
  };

  const sendApnsToAllUiSessions = async (payload: ApnsPayload = {}, { officialPhoneOnly, forkBadge }: ApnsSendOptionsFork = {}) => {
    const forkOnly = takeVisibleTimeSend();
    const forkOn = !officialPhoneOnly && (await readConfig()) !== null;
    await Promise.all([
      forkOnly ? undefined : upstream.sendApnsToAllUiSessions(payload),
      forkOn ? fork.sendApnsToAllUiSessions({ ...payload, badge: forkBadge ?? payload.badge }) : undefined,
    ]);
  };

  const clearApnsNotifications = async (request: ApnsClearRequest & ForkOnlyFlag = {}) => {
    const { forkOnlyFork, forkBadge, ...payload } = request;
    const forkOn = (await readConfig()) !== null;
    await Promise.all([
      forkOnlyFork ? undefined : upstream.clearApnsNotifications(payload),
      forkOn ? fork.clearApnsNotifications({ ...payload, badge: forkBadge ?? payload.badge }) : undefined,
    ]);
  };

  return {
    ...upstream,
    addOrUpdateApnsToken,
    removeApnsToken,
    removeApnsTokenFromAllSessions,
    removeApnsDevicesOfSessions,
    sendApnsToAllUiSessions,
    clearApnsNotifications,
  };
};
