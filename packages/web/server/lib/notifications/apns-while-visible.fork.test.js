import crypto from 'node:crypto';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApnsRuntime } from './apns-runtime.js';
import { createApnsSplitFork } from './apns-split.fork.js';
import { focusGateFork, registerWhileDesktopVisibleRouteFork, WHILE_DESKTOP_VISIBLE_ROUTE_FORK } from './apns-while-visible.fork.js';
import { createPushFanout } from './push-fanout.js';
import { createPushTags } from './push-tags.js';
import { createNotificationTriggerRuntime } from './runtime.js';
import { applyDesktopHostOptions } from '../desktop-host/options.js';

const FORK_TOPIC = 'com.example.fork';
const RELAY = 'https://relay.test/v1/push';
const FAKE_KEY_ID = 'FAKEKEY001';
const FAKE_TEAM_ID = 'FAKETEAM01';
const NOW = Date.UTC(2026, 0, 1);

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

// Fake Apple: records every request and answers 200.
const makeFakeApple = () => {
  const requests = [];
  const http2 = {
    connect: vi.fn((host) => ({
      on: () => {},
      close: () => {},
      request: (headers) => {
        const listeners = {};
        const request = { host, token: String(headers[':path']).replace('/3/device/', ''), headers, body: '' };
        requests.push(request);
        const req = {
          on: (event, cb) => { listeners[event] = cb; return req; },
          setEncoding: () => req,
          end: (body) => {
            request.body = body;
            queueMicrotask(() => {
              listeners.response?.({ ':status': '200' });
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
const fullConfig = { keyId: FAKE_KEY_ID, teamId: FAKE_TEAM_ID, bundleId: FORK_TOPIC, p8Path: '~/AuthKey_FAKE.p8' };
const writeConfig = (config) => fs.writeFileSync(configFile(), JSON.stringify(config), { mode: 0o600 });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apns-visible-'));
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  process.env.HOME = savedHome;
  process.env.OPENCHAMBER_INBOX_APNS_CONFIG = savedConfigPath;
  delete process.env.OPENCHAMBER_PUSH_RELAY_URL;
  fs.rmSync(dir, { recursive: true, force: true });
});

// The server's push path from the fanout down, with a desktop client whose visibility the test
// sets: becoming visible empties the pending badge count, as `updateUiVisibility` does.
const makeServer = async () => {
  const apple = makeFakeApple();
  const split = createApnsSplitFork(createApnsRuntime, {
    fsPromises,
    path,
    crypto,
    http2: apple.http2,
    APNS_TOKENS_FILE_PATH: path.join(dir, 'apns-tokens.json'),
    readSettingsFromDiskMigrated: async () => ({}),
    relayKeyStore: makeMemoryKeyStore(),
  });
  await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox', undefined, FORK_TOPIC);
  await split.addOrUpdateApnsToken('s2', 'tokenOfficial', undefined, 'ios', 'production');
  fetchMock.mockClear();
  let visible = false;
  // push-tags starts clears without awaiting them; the test awaits each one it started.
  const clearsInFlight = [];
  const pushTags = createPushTags(null, (request) => {
    const clearing = split.clearApnsNotifications(request);
    clearsInFlight.push(clearing);
    return clearing;
  });
  const fanout = createPushFanout({ pushTags, isAnyInteractiveClientVisible: () => visible, sendApnsToAllUiSessions: split.sendApnsToAllUiSessions });
  const push = async (sessionId) => {
    const tag = `ready-${sessionId}`;
    const claim = await pushTags.claimTag(tag, { sessionId });
    await fanout({ title: 'Done', body: 'b', phoneBody: 'reply', claim, tag, data: { url: '/', type: 'ready', sessionId, sessionName: 'Task' } }, { requireNoSse: true });
  };
  const clear = async (sessionId) => {
    pushTags.clear([`ready-${sessionId}`]);
    await Promise.all(clearsInFlight.splice(0));
  };
  const show = () => {
    visible = true;
    pushTags.clearPendingBadge();
  };
  const hide = () => { visible = false; };
  return { apple, push, clear, show, hide };
};

// What reached each phone, in order: relay requests for the official app (without the per-request
// signature, timestamp, key and server id), direct Apple requests for the fork's app.
const officialCalls = () => fetchMock.mock.calls.map(([url, init]) => {
  const { ts: _ts, sig: _sig, publicKeyJwk: _key, ...body } = JSON.parse(init.body);
  if (body.data) delete body.data.serverId;
  return { route: String(url).slice(RELAY.length + 1), ...body };
});
const forkCalls = (apple) => apple.requests.map((request) => {
  const body = JSON.parse(request.body);
  return { token: request.token, type: request.headers['apns-push-type'], tag: body.tag, nid: body.nid, clear: body.clear, badge: body.aps?.badge ?? body.badge };
});

const visibleScript = async (server) => {
  server.hide();
  await server.push('ses_1');
  server.show();
  await server.push('ses_1');
  await server.push('ses_2');
  await server.clear('ses_2');
  await server.clear('ses_1');
  server.hide();
  await server.push('ses_3');
  await server.clear('ses_3');
};

describe('pushes to the fork app while a desktop window is visible', () => {
  it('with the setting off, sends neither phone anything while visible, as upstream does', async () => {
    const server = await makeServer();
    await visibleScript(server);

    const fork = forkCalls(server.apple);
    expect(fork.filter((call) => call.type === 'alert').map((call) => call.tag)).toEqual(['ready-ses_1', 'ready-ses_3']);
    expect(fork.filter((call) => call.type === 'background').map((call) => call.clear)).toEqual([`ready-ses_1@${NOW}`, `ready-ses_3@${NOW + 3}`]);
    expect(officialCalls().filter((call) => call.route === 'send').map((call) => call.data.tag)).toEqual(['ready-ses_1', 'ready-ses_3']);
  });

  it('with the setting on, sends the fork app alone while visible and clears it when the desktop reads it', async () => {
    writeConfig({ ...fullConfig, whileDesktopVisible: true });
    const server = await makeServer();
    await visibleScript(server);

    const calls = forkCalls(server.apple);
    // ses_1 had a banner from before the desktop showed: upstream clears that one on both phones,
    // the fork clears its newer phone-only one. The two go out concurrently; their order does not
    // matter on the phone, since each only removes banners of that tag up to its id and both carry
    // the same badge.
    const ses1Clears = calls.splice(4, 2).sort((a, b) => a.clear.localeCompare(b.clear));
    expect(ses1Clears).toEqual([
      { token: 'tokenFork', type: 'background', tag: undefined, nid: undefined, clear: `ready-ses_1@${NOW}`, badge: 0 },
      { token: 'tokenFork', type: 'background', tag: undefined, nid: undefined, clear: `ready-ses_1@${NOW + 1}`, badge: 0 },
    ]);
    expect(calls).toEqual([
      { token: 'tokenFork', type: 'alert', tag: 'ready-ses_1', nid: String(NOW), clear: undefined, badge: 1 },
      { token: 'tokenFork', type: 'alert', tag: 'ready-ses_1', nid: String(NOW + 1), clear: undefined, badge: 1 },
      { token: 'tokenFork', type: 'alert', tag: 'ready-ses_2', nid: String(NOW + 2), clear: undefined, badge: 1 },
      // Read on the desktop: the phone-only banner goes at once, as a hidden-time one would.
      { token: 'tokenFork', type: 'background', tag: undefined, nid: undefined, clear: `ready-ses_2@${NOW + 2}`, badge: 0 },
      { token: 'tokenFork', type: 'alert', tag: 'ready-ses_3', nid: String(NOW + 3), clear: `ready-ses_2@${NOW + 2},ready-ses_1@${NOW + 1}`, badge: 1 },
      { token: 'tokenFork', type: 'background', tag: undefined, nid: undefined, clear: `ready-ses_3@${NOW + 3}`, badge: 0 },
    ]);
  });

  it('never changes what the official app gets', async () => {
    const off = await makeServer();
    await visibleScript(off);
    const withSettingOff = officialCalls();

    fetchMock.mockClear();
    vi.setSystemTime(NOW);
    writeConfig({ ...fullConfig, whileDesktopVisible: true });
    const on = await makeServer();
    await visibleScript(on);

    expect(withSettingOff.map((call) => call.route)).toEqual(['send', 'clear', 'send', 'clear']);
    expect(officialCalls()).toEqual(withSettingOff);
  });

  it('keeps the setting off while the config is missing, broken or incomplete', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const breakConfig of [
      () => fs.rmSync(configFile()),
      () => fs.writeFileSync(configFile(), '{ "whileDesktopVisible": true'),
      () => writeConfig({ ...fullConfig, teamId: '', whileDesktopVisible: true }),
    ]) {
      breakConfig();
      const server = await makeServer();
      server.show();
      await server.push('ses_1');
      await server.clear('ses_1');
      expect(server.apple.requests).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
      writeConfig(fullConfig);
    }
  });

  it('reads the setting on every push, so turning it off needs no restart', async () => {
    writeConfig({ ...fullConfig, whileDesktopVisible: true });
    const server = await makeServer();
    server.show();
    await server.push('ses_1');
    writeConfig({ ...fullConfig, whileDesktopVisible: false });
    await server.push('ses_2');
    // A banner sent while it was on is still cleared after it went off.
    await server.clear('ses_1');

    expect(forkCalls(server.apple).map((call) => [call.type, call.tag ?? call.clear])).toEqual([
      ['alert', 'ready-ses_1'],
      ['background', `ready-ses_1@${NOW}`],
    ]);
  });
});

describe('the desktop focus check', () => {
  const gate = (focused, visible) => focusGateFork(() => focused, () => visible)();

  // A finished turn while the desktop window has the focus, in the default "only while away" mode.
  const finishTurnWhileFocused = async ({ visible = true } = {}) => {
    const apple = makeFakeApple();
    const split = createApnsSplitFork(createApnsRuntime, {
      fsPromises, path, crypto, http2: apple.http2,
      APNS_TOKENS_FILE_PATH: path.join(dir, 'apns-tokens.json'),
      readSettingsFromDiskMigrated: async () => ({}),
      relayKeyStore: makeMemoryKeyStore(),
    });
    await split.addOrUpdateApnsToken('s1', 'tokenFork', undefined, 'ios', 'sandbox', undefined, FORK_TOPIC);
    await split.addOrUpdateApnsToken('s2', 'tokenOfficial', undefined, 'ios', 'production');
    const emitDesktopNotification = vi.fn(() => true);
    const runtime = createNotificationTriggerRuntime({
      readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'hidden-only', notifyOnCompletion: true }),
      prepareNotificationLastMessage: async ({ message }) => message,
      buildTemplateVariables: async () => ({}),
      extractLastMessageText: () => 'done',
      fetchLastAssistantMessageText: async () => 'done',
      resolveNotificationTemplate: () => '',
      shouldApplyResolvedTemplateMessage: () => false,
      emitDesktopNotification,
      broadcastUiNotification: vi.fn(),
      sendApnsToAllUiSessions: split.sendApnsToAllUiSessions,
      clearApnsNotifications: split.clearApnsNotifications,
      isAnyInteractiveClientVisible: () => visible,
      isAnyUiVisible: () => visible,
      buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      readSessionMetadata: async () => ({}),
    });
    // The desktop app hands its focus check over as the server's host option; the fork's gate wraps it there.
    applyDesktopHostOptions({ getIsWindowFocused: () => true }, { notificationEmitter: { setOnDesktopNotification: () => {} }, notificationTrigger: runtime });
    fetchMock.mockClear();
    const info = { id: 'msg_1', sessionID: 'ses_1', role: 'assistant' };
    await runtime.maybeSendPushForTrigger({ type: 'message.updated', properties: { sessionID: 'ses_1', info: { ...info, agent: 'build', time: { created: 1 } } } });
    await runtime.maybeSendPushForTrigger({ type: 'message.updated', properties: { sessionID: 'ses_1', info: { ...info, finish: 'stop', time: { completed: 2 } } } });
    await runtime.maybeSendPushForTrigger({ type: 'session.idle', properties: { sessionID: 'ses_1' } });
    return {
      fork: apple.requests.map((request) => request.token),
      official: fetchMock.mock.calls.filter(([url]) => String(url).startsWith(RELAY)).length,
      desktopBanners: emitDesktopNotification.mock.calls.length,
    };
  };

  it('lets a focused-window notification reach the fork app alone when the setting is on', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await finishTurnWhileFocused()).toEqual({ fork: [], official: 0, desktopBanners: 0 });
    expect(await finishTurnWhileFocused({ visible: false })).toEqual({ fork: [], official: 0, desktopBanners: 0 });
    writeConfig({ ...fullConfig, whileDesktopVisible: true });
    expect(await finishTurnWhileFocused()).toEqual({ fork: ['tokenFork'], official: 0, desktopBanners: 0 });
    expect(await finishTurnWhileFocused({ visible: false })).toEqual({ fork: [], official: 0, desktopBanners: 0 });
  });

  it('drops notifications while a desktop window has the focus, unless the setting is on and the server sees that window', () => {
    expect([gate(true, true), gate(true, false), gate(false, true), gate(false, false)]).toEqual([true, true, false, false]);
    writeConfig({ ...fullConfig, whileDesktopVisible: true });
    expect([gate(true, true), gate(true, false), gate(false, true), gate(false, false)]).toEqual([false, true, false, false]);
  });
});

describe('the setting route', () => {
  const makeRoutes = () => {
    const routes = new Map();
    // The tunnel classifier stands in for upstream's tunnel auth: a tunnel daemon reaches the server over loopback with the tunnel's host.
    registerWhileDesktopVisibleRouteFork({
      get: (route, handler) => routes.set(`GET ${route}`, handler),
      post: (route, handler) => routes.set(`POST ${route}`, handler),
    }, { classifyRequestScope: (req) => (req.headers.host === 'mac.tunnel.test' ? 'tunnel' : 'local') });
    const call = async (method, { body, remoteAddress = '127.0.0.1', headers = {} } = {}) => {
      let status = 200;
      let answer;
      const res = { status(code) { status = code; return res; }, json(value) { answer = value; } };
      await routes.get(`${method} ${WHILE_DESKTOP_VISIBLE_ROUTE_FORK}`)({ body, headers, socket: { remoteAddress } }, res);
      return { status, answer };
    };
    return call;
  };

  it('answers this Mac with two booleans and writes only the setting, keeping the file private', async () => {
    const call = makeRoutes();
    fs.writeFileSync(configFile(), `${JSON.stringify({ ...fullConfig, note: 'kept' })}\n`, { mode: 0o600 });

    expect(await call('GET')).toEqual({ status: 200, answer: { configured: true, whileDesktopVisible: false } });
    expect(await call('POST', { body: { whileDesktopVisible: true }, remoteAddress: '::ffff:127.0.0.1' }))
      .toEqual({ status: 200, answer: { configured: true, whileDesktopVisible: true } });

    expect(JSON.parse(fs.readFileSync(configFile(), 'utf8'))).toEqual({ ...fullConfig, note: 'kept', whileDesktopVisible: true });
    expect(fs.statSync(configFile()).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(dir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('refuses other computers, relayed, tunnelled and proxied requests', async () => {
    const call = makeRoutes();
    for (const request of [
      { remoteAddress: '192.168.1.20' },
      { headers: { 'x-forwarded-for': '100.64.0.2' } },
      { headers: { 'x-openchamber-relay-connection': 'c1' } },
      { headers: { host: 'mac.tunnel.test' } },
    ]) {
      expect((await call('GET', request)).status).toBe(403);
      expect((await call('POST', { ...request, body: { whileDesktopVisible: true } })).status).toBe(403);
    }
    expect(JSON.parse(fs.readFileSync(configFile(), 'utf8'))).toEqual(fullConfig);
  });

  it('says not configured and changes nothing while the config is unusable', async () => {
    const call = makeRoutes();
    writeConfig({ ...fullConfig, p8Path: '~/nowhere.p8' });

    expect(await call('GET')).toEqual({ status: 200, answer: { configured: false, whileDesktopVisible: false } });
    expect((await call('POST', { body: { whileDesktopVisible: true } })).status).toBe(409);
    expect((await call('POST', { body: { whileDesktopVisible: 'yes' } })).status).toBe(400);
    expect(JSON.parse(fs.readFileSync(configFile(), 'utf8'))).toEqual({ ...fullConfig, p8Path: '~/nowhere.p8' });
  });
});
