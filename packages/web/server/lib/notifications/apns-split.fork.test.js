import crypto from 'node:crypto';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApnsRuntime } from './apns-runtime.js';
import { createApnsSplitFork } from './apns-split.fork.js';
import { createNotificationTriggerRuntime } from './runtime.js';
import { translateWireEvent } from '../event-stream/translate-v2.js';
import { openPushContent } from './push-seal.js';
import { registerNotificationRoutes } from './routes.js';
import { sessionKeyFor } from './session-key.js';

const FORK_TOPIC = 'com.example.fork';
const OFFICIAL_TOPIC = 'com.openchamber.app';
const RELAY = 'https://relay.test/v1/push';
const SANDBOX_HOST = 'https://api.sandbox.push.apple.com';
const FAKE_KEY_ID = 'FAKEKEY001';
const FAKE_TEAM_ID = 'FAKETEAM01';

const jsonResponse = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

const makeMemoryKeyStore = () => {
  const slots = {};
  return {
    getOrCreate: async (slot, generate) => {
      slots[slot] ??= await generate();
      return slots[slot];
    },
    generation: () => 0,
  };
};

// Fake Apple: records every connection and request; answers 200 unless `answers` names a token.
const makeFakeApple = (answers = {}) => {
  const requests = [];
  const http2 = {
    connect: vi.fn((host) => ({
      on: () => {},
      close: () => {},
      request: (headers) => {
        const token = String(headers[':path']).replace('/3/device/', '');
        const listeners = {};
        const request = { host, token, headers, body: '' };
        requests.push(request);
        const req = {
          on: (event, cb) => { listeners[event] = cb; return req; },
          setEncoding: () => req,
          end: (body) => {
            request.body = body;
            const answer = answers[token] ?? { status: 200 };
            queueMicrotask(() => {
              listeners.response?.({ ':status': String(answer.status) });
              if (answer.reason) listeners.data?.(JSON.stringify({ reason: answer.reason }));
              listeners.end?.();
            });
          },
        };
        return req;
      },
    })),
  };
  return { http2, requests };
};

let dir;
let fetchMock;
let savedHome;
let savedConfigPath;

const configFile = () => path.join(dir, 'apns.json');
const writeConfig = (config) => fs.writeFileSync(configFile(), JSON.stringify(config));
const fullConfig = { keyId: FAKE_KEY_ID, teamId: FAKE_TEAM_ID, bundleId: FORK_TOPIC, p8Path: '~/AuthKey_FAKE.p8' };

const tokensIn = (file) => {
  if (!fs.existsSync(path.join(dir, file))) return [];
  const store = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  return Object.values(store.tokensBySession).flat().map((entry) => entry.deviceToken).sort();
};
const upstreamTokens = () => tokensIn('apns-tokens.json');
const forkTokens = () => tokensIn('apns-tokens.fork.json');

const relayCalls = (route) => fetchMock.mock.calls
  .filter(([url]) => String(url) === `${RELAY}/${route}`)
  .map(([, init]) => JSON.parse(init.body));
const relayTokens = (route) => relayCalls(route).flatMap((call) => call.tokens ?? [call.token]).sort();

const makeSplit = (http2) => createApnsSplitFork(createApnsRuntime, {
  fsPromises,
  path,
  crypto,
  http2,
  APNS_TOKENS_FILE_PATH: path.join(dir, 'apns-tokens.json'),
  readSettingsFromDiskMigrated: async () => ({}),
  relayKeyStore: makeMemoryKeyStore(),
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apns-split-'));
  savedHome = process.env.HOME;
  savedConfigPath = process.env.OPENCHAMBER_INBOX_APNS_CONFIG;
  process.env.HOME = dir;
  process.env.OPENCHAMBER_INBOX_APNS_CONFIG = configFile();
  process.env.OPENCHAMBER_PUSH_RELAY_URL = `${RELAY}/send`;
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  fs.writeFileSync(path.join(dir, 'AuthKey_FAKE.p8'), privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
  writeConfig(fullConfig);
  fetchMock = vi.fn(async () => jsonResponse({ ok: true, results: [] }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  process.env.HOME = savedHome;
  process.env.OPENCHAMBER_INBOX_APNS_CONFIG = savedConfigPath;
  for (const name of ['OPENCHAMBER_PUSH_RELAY_URL', 'OPENCHAMBER_PUSH_RELAY_DISABLED',
    'OPENCHAMBER_APNS_ENVIRONMENT', 'OPENCHAMBER_APNS_BUNDLE_ID', 'OPENCHAMBER_APNS_KEY_ID']) delete process.env[name];
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('apns split between the relay and the fork app', () => {
  it('alerts Inbox for the parent and actionable worker asks, and leaves worker outcomes on the official route', async () => {
    const apple = makeFakeApple();
    const split = makeSplit(apple.http2);
    await split.addOrUpdateApnsToken('fork', 'tokenFork', undefined, 'ios', 'sandbox', undefined, FORK_TOPIC);
    await split.addOrUpdateApnsToken('official', 'tokenOfficial', undefined, 'ios', 'production');
    const worker = { id: 'ses_operator', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } } };
    fetchMock.mockImplementation(async (input) => {
      switch (new URL(String(input)).pathname) {
        case '/api/session/ses_operator': return jsonResponse({ data: worker });
        case '/api/session/ses_parent': return jsonResponse({ data: { id: 'ses_parent' } });
        case '/api/session/active': return jsonResponse({ data: {} });
        default: return jsonResponse({ ok: true, results: [] });
      }
    });
    const desktop = vi.fn(() => true);
    const ui = vi.fn();
    const web = vi.fn();
    const channel = vi.fn();
    const clearRequests = [];
    let notifyOnSubtasks = true;
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'always', notifyOnSubtasks }),
      prepareNotificationLastMessage: async ({ message }) => message,
      buildTemplateVariables: async () => ({}),
      extractLastMessageText: () => 'Reply',
      fetchLastAssistantMessageText: async () => '',
      resolveNotificationTemplate: () => '',
      shouldApplyResolvedTemplateMessage: () => false,
      emitDesktopNotification: desktop,
      broadcastUiNotification: ui,
      sendPushToAllUiSessions: web,
      deliverToExtensionChannels: channel,
      sendApnsToAllUiSessions: split.sendApnsToAllUiSessions,
      clearApnsNotifications: (request) => {
        const cleared = split.clearApnsNotifications(request);
        clearRequests.push(cleared);
        return cleared;
      },
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
    });
    const dispatch = async (type, sessionID, extra) => {
      for (const event of translateWireEvent({ type, id: 'ev_1', created: Date.now(), data: { sessionID, ...extra } })) {
        await runtime.maybeSendPushForTrigger(event);
      }
    };
    await dispatch('session.created', 'ses_subagent', { parentID: 'ses_parent', location: { directory: '/repo' } });
    await dispatch('session.execution.succeeded', 'ses_subagent');
    notifyOnSubtasks = false;
    await dispatch('session.execution.succeeded', 'ses_operator');
    await dispatch('session.execution.failed', 'ses_operator', { error: { type: 'aborted', message: 'Exhausted' } });
    await dispatch('session.execution.interrupted', 'ses_subagent', { reason: 'user' });
    await dispatch('session.execution.succeeded', 'ses_parent');
    await dispatch('session.execution.failed', 'ses_parent', { error: { message: 'Provider failed' } });
    await runtime.maybeSendPushForTrigger({ type: 'openchamber:page-waiting', properties: { sessionID: worker.id, page: { id: 'page_1', title: 'Choose a plan' } } });

    await vi.waitFor(() => expect(apple.requests.some(({ body }) => JSON.parse(body).tag === `question-${worker.id}`)).toBe(true));
    const inboxTags = ['ready-ses_parent', 'error-ses_parent', 'question-ses_operator'];
    expect(desktop.mock.calls.map(([payload]) => payload.tag)).toEqual(inboxTags);
    expect(ui.mock.calls.map(([payload]) => payload.tag)).toEqual(inboxTags);
    expect(web.mock.calls.map(([payload]) => payload.tag)).toEqual(inboxTags);
    expect(channel.mock.calls.map(([{ notification }]) => notification.tag)).toEqual(inboxTags);
    const forkPayloads = apple.requests.map(({ body }) => JSON.parse(body));
    expect(forkPayloads.map(({ tag }) => tag)).toEqual(inboxTags);
    expect(forkPayloads.map(({ aps }) => aps.badge)).toEqual([1, 2, 3]);
    expect(forkPayloads[2].sessionId).toBe(worker.id);
    expect(relayCalls('send').map(({ data }) => data.tag)).toEqual([
      'ready-ses_subagent', 'error-ses_operator', ...inboxTags,
    ]);
    expect(relayCalls('send').map(({ badge }) => badge)).toEqual([1, 2, 3, 4, 5]);

    await runtime.clearSessionPushNotifications('ses_subagent');
    await Promise.all(clearRequests);
    expect(relayCalls('clear').at(-1).badge).toBe(4);
    expect(JSON.parse(apple.requests.at(-1).body).badge).toBe(3);

    const questionTag = 'question-ses_subagent';
    const permissionTag = 'permission-ses_operator';
    await runtime.maybeSendPushForTrigger({ type: 'form.created', properties: { sessionID: 'ses_subagent', form: { id: 'form_1', title: 'Choose a label' } } });
    await runtime.maybeSendPushForTrigger({ type: 'permission.asked', properties: { sessionID: worker.id, id: 'perm_1', action: 'edit' } });
    await vi.waitFor(() => {
      expect(apple.requests.slice(-2).map(({ body }) => JSON.parse(body))).toEqual(expect.arrayContaining([
        expect.objectContaining({ tag: questionTag, sessionId: 'ses_subagent' }),
        expect.objectContaining({ tag: permissionTag, sessionId: worker.id }),
      ]));
    });
    expect(web.mock.calls.slice(-2).map(([{ data }]) => data.url).sort()).toEqual(['/?session=ses_operator', '/?session=ses_subagent']);

    delete worker.metadata;
    await dispatch('session.execution.succeeded', worker.id);
    expect(desktop.mock.calls.at(-1)[0].tag).toBe('ready-ses_operator');
    expect(JSON.parse(apple.requests.at(-1).body).tag).toBe('ready-ses_operator');
  });

  it('keeps a registration without topic or with the official topic on the relay, as upstream does', async () => {
    const apple = makeFakeApple();
    const split = makeSplit(apple.http2);
    await split.addOrUpdateApnsToken('s1', 'tokenNoTopic', undefined, 'ios', 'production');
    await split.addOrUpdateApnsToken('s2', 'tokenOfficial', undefined, 'ios', 'production', undefined, OFFICIAL_TOPIC);

    expect(upstreamTokens()).toEqual(['tokenNoTopic', 'tokenOfficial']);
    expect(forkTokens()).toEqual([]);
    expect(relayTokens('register-token')).toEqual(['tokenNoTopic', 'tokenOfficial']);

    await split.sendApnsToAllUiSessions({ title: 't', body: 'b' });
    expect(relayTokens('send')).toEqual(['tokenNoTopic', 'tokenOfficial']);
    expect(apple.http2.connect).not.toHaveBeenCalled();
  });

  it('sends the fork device straight to Apple with the fork topic, sealed, and never through the relay', async () => {
    process.env.OPENCHAMBER_APNS_ENVIRONMENT = 'production';
    process.env.OPENCHAMBER_APNS_BUNDLE_ID = 'com.example.other';
    process.env.OPENCHAMBER_APNS_KEY_ID = 'OTHERKEY01';
    const apple = makeFakeApple();
    const split = makeSplit(apple.http2);
    const pushKey = crypto.randomBytes(32).toString('base64');
    await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox', pushKey, FORK_TOPIC);
    await split.addOrUpdateApnsToken('s2', 'tokenOfficial', undefined, 'ios', 'production');

    expect(forkTokens()).toEqual(['tokenFork']);
    expect(upstreamTokens()).toEqual(['tokenOfficial']);
    expect(relayTokens('register-token')).toEqual(['tokenOfficial']);

    await split.sendApnsToAllUiSessions({
      title: 'Agent response is ready', body: 'Fix the login bug', data: { sessionId: 'ses_1' },
    });

    expect(relayTokens('send')).toEqual(['tokenOfficial']);
    expect(apple.requests).toHaveLength(1);
    const [direct] = apple.requests;
    expect(direct).toMatchObject({ host: SANDBOX_HOST, token: 'tokenFork' });
    expect(direct.headers).toMatchObject({ 'apns-topic': FORK_TOPIC, 'apns-push-type': 'alert' });
    const jwtHeader = JSON.parse(Buffer.from(String(direct.headers.authorization).split(' ')[1].split('.')[0], 'base64url').toString());
    expect(jwtHeader.kid).toBe(FAKE_KEY_ID);
    const body = JSON.parse(direct.body);
    expect(body.aps['mutable-content']).toBe(1);
    expect(direct.body).not.toContain('Fix the login bug');
    expect(openPushContent(pushKey, body.enc)).toEqual({ title: 'Agent response is ready', body: 'Fix the login bug' });
    // Both paths name the same server, so a tap on either phone opens this Mac.
    expect(body.serverId).toBe(relayCalls('send')[0].data.serverId);
  });

  it('reads the topic from the registration request', async () => {
    const split = makeSplit(makeFakeApple().http2);
    const routes = new Map();
    registerNotificationRoutes({ get: () => {}, post: (route, handler) => routes.set(route, handler), delete: () => {} }, {
      getUiSessionTokenFromRequest: () => 'ui-token',
      isLocalOnlyPushRequest: async () => false,
      addOrUpdateApnsToken: split.addOrUpdateApnsToken,
    });
    const register = (body) => routes.get('/api/push/apns-token')({ headers: {}, body }, { json: () => {}, status() { return this; } });

    await register({ token: 'tokenFork', environment: 'sandbox', topic: FORK_TOPIC });
    await register({ token: 'tokenOfficial', environment: 'production' });

    expect(forkTokens()).toEqual(['tokenFork']);
    expect(upstreamTokens()).toEqual(['tokenOfficial']);
  });

  it('moves a device that registered without topic to the fork store once it names the fork topic', async () => {
    const split = makeSplit(makeFakeApple().http2);
    await split.addOrUpdateApnsToken('s1', 'tokenOld', undefined, 'ios', 'sandbox');
    await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox');
    await split.addOrUpdateApnsToken('s2', 'tokenOfficial', undefined, 'ios', 'production');
    expect(upstreamTokens()).toEqual(['tokenFork', 'tokenOfficial', 'tokenOld']);

    await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox', undefined, FORK_TOPIC);

    expect(forkTokens()).toEqual(['tokenFork']);
    expect(upstreamTokens()).toEqual(['tokenOfficial']);
  });

  it('clears with a background push to the fork device and a relay request for the official one', async () => {
    const apple = makeFakeApple();
    const split = makeSplit(apple.http2);
    await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox', undefined, FORK_TOPIC);
    await split.addOrUpdateApnsToken('s2', 'tokenOfficial', undefined, 'ios', 'production');

    await split.clearApnsNotifications({ tags: ['ready-ses_1'], badge: 0 });

    expect(relayCalls('clear').map((call) => call.tokens)).toEqual([['tokenOfficial']]);
    expect(apple.requests).toHaveLength(1);
    expect(apple.requests[0]).toMatchObject({ host: SANDBOX_HOST, token: 'tokenFork' });
    expect(apple.requests[0].headers).toMatchObject({ 'apns-topic': FORK_TOPIC, 'apns-push-type': 'background' });
    expect(JSON.parse(apple.requests[0].body)).toEqual({ aps: { 'content-available': 1 }, clear: 'ready-ses_1', badge: 0 });
  });

  it('drops a token Apple refuses from the fork store only', async () => {
    const apple = makeFakeApple({ tokenFork: { status: 400, reason: 'DeviceTokenNotForTopic' } });
    const split = makeSplit(apple.http2);
    await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox', undefined, FORK_TOPIC);
    // The same token still sits in upstream's store under another session.
    await split.addOrUpdateApnsToken('s9', 'tokenFork', undefined, 'ios', 'sandbox');
    await split.addOrUpdateApnsToken('s2', 'tokenOfficial', undefined, 'ios', 'production');

    await split.sendApnsToAllUiSessions({ title: 't', body: 'b' });

    expect(forkTokens()).toEqual([]);
    expect(upstreamTokens()).toEqual(['tokenFork', 'tokenOfficial']);
  });

  it('drops a token the relay refuses from upstream only', async () => {
    const split = makeSplit(makeFakeApple().http2);
    await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox', undefined, FORK_TOPIC);
    await split.addOrUpdateApnsToken('s9', 'tokenFork', undefined, 'ios', 'sandbox');
    fetchMock.mockImplementation(async () => jsonResponse({ results: [{ token: 'tokenFork', drop: true }] }));

    await split.sendApnsToAllUiSessions({ title: 't', body: 'b' });

    expect(upstreamTokens()).toEqual([]);
    expect(forkTokens()).toEqual(['tokenFork']);
  });

  it('removes a device from both stores on logout and on a revoked client', async () => {
    const split = makeSplit(makeFakeApple().http2);
    await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox', undefined, FORK_TOPIC);
    await split.addOrUpdateApnsToken('s2', 'tokenOfficial', undefined, 'ios', 'production');

    await split.removeApnsToken('s1', 'tokenFork');
    await split.removeApnsToken('s2', 'tokenOfficial');
    expect(forkTokens()).toEqual([]);
    expect(upstreamTokens()).toEqual([]);
    expect(relayTokens('unregister-token')).toEqual(['tokenOfficial']);

    await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox', undefined, FORK_TOPIC);
    await split.addOrUpdateApnsToken('s2', 'tokenOfficial', undefined, 'ios', 'production');
    await split.removeApnsDevicesOfSessions([sessionKeyFor('s1'), sessionKeyFor('s2')], new Set());
    expect(forkTokens()).toEqual([]);
    expect(upstreamTokens()).toEqual([]);
  });
});

describe('apns split without a usable fork config', () => {
  const broken = {
    missing: () => fs.rmSync(configFile()),
    'not JSON': () => fs.writeFileSync(configFile(), '{ keyId'),
    incomplete: () => writeConfig({ ...fullConfig, teamId: '' }),
    'unreadable key': () => writeConfig({ ...fullConfig, p8Path: '~/nowhere.p8' }),
  };

  for (const [name, breakConfig] of Object.entries(broken)) {
    it(`behaves as upstream when the config is ${name}, and says so once without naming the key`, async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      breakConfig();
      const apple = makeFakeApple();
      const split = makeSplit(apple.http2);

      await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox', undefined, FORK_TOPIC);
      await split.addOrUpdateApnsToken('s2', 'tokenOfficial', undefined, 'ios', 'production');
      await split.sendApnsToAllUiSessions({ title: 't', body: 'b' });
      await split.clearApnsNotifications({ tags: ['ready-ses_1'] });
      await split.removeApnsToken('s2', 'tokenOfficial');

      expect(upstreamTokens()).toEqual(['tokenFork']);
      expect(forkTokens()).toEqual([]);
      expect(relayTokens('send')).toEqual(['tokenFork', 'tokenOfficial']);
      expect(relayTokens('clear')).toEqual(['tokenFork', 'tokenOfficial']);
      expect(apple.http2.connect).not.toHaveBeenCalled();
      const lines = warn.mock.calls.map((call) => call.join(' ')).filter((line) => line.includes('[APNs fork]'));
      expect(lines).toHaveLength(1);
      expect(lines[0]).not.toMatch(new RegExp(`${FAKE_KEY_ID}|${FAKE_TEAM_ID}|PRIVATE KEY`));
    });
  }

  it('sends nothing to a fork device once its config is gone, and nothing throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const apple = makeFakeApple();
    const split = makeSplit(apple.http2);
    await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox', undefined, FORK_TOPIC);
    await split.addOrUpdateApnsToken('s2', 'tokenOfficial', undefined, 'ios', 'production');
    fs.rmSync(configFile());

    await split.sendApnsToAllUiSessions({ title: 't', body: 'b' });
    await split.clearApnsNotifications({ tags: ['ready-ses_1'] });

    expect(apple.http2.connect).not.toHaveBeenCalled();
    expect(relayTokens('send')).toEqual(['tokenOfficial']);
    expect(forkTokens()).toEqual(['tokenFork']);
    expect(warn.mock.calls.filter((call) => String(call[0]).includes('[APNs fork]'))).toHaveLength(1);
  });
});
