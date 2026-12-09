import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createNotificationTriggerRuntime } from './runtime.js';
import { NOTIFY_WHILE_SUBAGENTS_RUN_ROUTE_FORK, registerSubagentReadyRouteFork } from './subagent-ready.fork.js';

const NOW = Date.UTC(2026, 0, 1);

let dir;
let savedSettingsPath;
let children;

const settingsFile = () => path.join(dir, 'settings.json');
const writeSettings = (settings) => fs.writeFileSync(settingsFile(), JSON.stringify(settings), { mode: 0o600 });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subagent-ready-'));
  savedSettingsPath = process.env.OPENCHAMBER_INBOX_SETTINGS;
  process.env.OPENCHAMBER_INBOX_SETTINGS = settingsFile();
  children = 'running';
  // OpenCode as the activity probe reads it: the job list shows a subagent of ses_1 while `children` runs.
  vi.stubGlobal('fetch', vi.fn(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/experimental/job') {
      return Response.json({ data: children === 'running' ? [{ kind: 'subagent', sessionID: 'ses_1', status: 'running', time: { started: 1 } }] : [] });
    }
    if (url.pathname === '/api/session/active') return Response.json({ data: {} });
    return Response.json({});
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (savedSettingsPath === undefined) delete process.env.OPENCHAMBER_INBOX_SETTINGS;
  else process.env.OPENCHAMBER_INBOX_SETTINGS = savedSettingsPath;
  fs.rmSync(dir, { recursive: true, force: true });
});

// The trigger runtime with every delivery the server makes: the desktop banner, web push and
// a phone that keeps one banner per tag, replaced by a push with the same tag, gone on a clear.
const makeServer = () => {
  const desktop = [];
  const webPushes = [];
  const phone = new Map();
  const runtime = createNotificationTriggerRuntime({
    readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notificationMode: 'hidden-only', notifyOnCompletion: true }),
    prepareNotificationLastMessage: async ({ message }) => message,
    buildTemplateVariables: async () => ({ session_name: 'Release' }),
    extractLastMessageText: () => '',
    fetchLastAssistantMessageText: async () => 'Three reviewers started; read the plan meanwhile.',
    resolveNotificationTemplate: () => '',
    shouldApplyResolvedTemplateMessage: () => false,
    emitDesktopNotification: (payload) => {
      desktop.push(payload);
      return true;
    },
    broadcastUiNotification: () => {},
    sendPushToAllUiSessions: async (payload) => {
      webPushes.push(payload);
    },
    sendApnsToAllUiSessions: async (payload) => {
      phone.set(payload.tag, payload);
    },
    clearApnsNotifications: async ({ tags }) => {
      for (const entry of tags) phone.delete(entry.slice(0, entry.lastIndexOf('@')));
    },
    isAnyInteractiveClientVisible: () => false,
    buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
    getOpenCodeAuthHeaders: () => ({}),
    readSessionMetadata: async () => ({}),
  });
  const at = async (ms, event) => {
    vi.setSystemTime(NOW + ms);
    await runtime.maybeSendPushForTrigger(event);
  };
  const idle = (ms) => at(ms, { type: 'session.idle', properties: { sessionID: 'ses_1' } });
  const turnStarts = (ms) => at(ms, { type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'busy' }, turnStartedAt: NOW + ms } });
  const viewed = async (ms) => {
    vi.setSystemTime(NOW + ms);
    await runtime.clearSessionPushNotifications('ses_1', { viewed: true });
  };
  return { desktop, webPushes, phone, idle, turnStarts, viewed };
};

describe('a turn that ends while its sub-agents still run', () => {
  it('reaches the desktop, web push and the phones by default, with upstream\'s ready payload and tag', async () => {
    const server = makeServer();

    await server.idle(0);

    expect(server.desktop).toMatchObject([{ kind: 'ready', tag: 'ready-ses_1', sessionId: 'ses_1', requireHidden: true }]);
    expect(server.webPushes).toMatchObject([{ tag: 'ready-ses_1', data: { type: 'ready', sessionId: 'ses_1', sessionName: 'Release' } }]);
    expect([...server.phone.keys()]).toEqual(['ready-ses_1']);
  });

  it('is held back with the setting off, and the turn that ends after the sub-agents announces', async () => {
    writeSettings({ notifyWhileSubagentsRun: false });
    const server = makeServer();

    await server.idle(0);
    expect(server.desktop).toEqual([]);
    expect(server.webPushes).toEqual([]);
    expect(server.phone.size).toBe(0);

    children = 'done';
    await server.turnStarts(60_000);
    await server.idle(90_000);
    expect(server.desktop).toMatchObject([{ kind: 'ready', tag: 'ready-ses_1' }]);
    expect([...server.phone.keys()]).toEqual(['ready-ses_1']);
  });

  it('keeps one banner through the sub-agents\' results, and the later notice replaces it', async () => {
    writeSettings({ notifyWhileSubagentsRun: true });
    const server = makeServer();

    await server.idle(0);
    const first = server.phone.get('ready-ses_1');

    // Each sub-agent's result runs the session again, and it goes idle again while the others run,
    // once within upstream's 5 s cooldown and twice well after it.
    await server.turnStarts(1_000);
    await server.idle(2_000);
    await server.turnStarts(10_000);
    await server.idle(12_000);
    await server.turnStarts(20_000);
    await server.idle(25_000);
    expect(server.desktop).toHaveLength(1);
    expect(server.webPushes).toHaveLength(1);
    expect(server.phone.get('ready-ses_1')).toBe(first);

    // The last sub-agent is done: its turn's notice takes the same tag.
    children = 'done';
    await server.turnStarts(30_000);
    await server.idle(31_000);
    expect(server.desktop.map((payload) => payload.tag)).toEqual(['ready-ses_1', 'ready-ses_1']);
    expect(server.webPushes.map((payload) => payload.tag)).toEqual(['ready-ses_1', 'ready-ses_1']);
    expect(server.phone.size).toBe(1);
    expect(server.phone.get('ready-ses_1').data.nid).not.toBe(first.data.nid);

    // That notice follows upstream again: the next turn clears it.
    await server.turnStarts(40_000);
    expect(server.phone.size).toBe(0);
  });

  it('announces again once the owner has looked, or after a turn that ended with no sub-agents', async () => {
    writeSettings({ notifyWhileSubagentsRun: true });
    const server = makeServer();

    await server.idle(0);
    await server.viewed(5_000);
    expect(server.phone.size).toBe(0);
    await server.turnStarts(10_000);
    await server.idle(20_000);
    expect(server.desktop).toHaveLength(2);

    children = 'done';
    await server.turnStarts(30_000);
    await server.idle(40_000);
    expect(server.desktop).toHaveLength(3);
    children = 'running';
    await server.turnStarts(50_000);
    await server.idle(60_000);
    await server.turnStarts(70_000);
    await server.idle(80_000);
    expect(server.desktop).toHaveLength(4);
  });
});

describe('the setting route', () => {
  const makeRoutes = () => {
    const routes = new Map();
    // The tunnel classifier stands in for upstream's tunnel auth: a tunnel daemon reaches the server over loopback with the tunnel's host.
    registerSubagentReadyRouteFork({
      get: (route, handler) => routes.set(`GET ${route}`, handler),
      post: (route, handler) => routes.set(`POST ${route}`, handler),
    }, { classifyRequestScope: (req) => (req.headers.host === 'mac.tunnel.test' ? 'tunnel' : 'local') });
    return async (method, { body, remoteAddress = '127.0.0.1', headers = {} } = {}) => {
      let status = 200;
      let answer;
      const res = { status(code) { status = code; return res; }, json(value) { answer = value; } };
      await routes.get(`${method} ${NOTIFY_WHILE_SUBAGENTS_RUN_ROUTE_FORK}`)({ body, headers, socket: { remoteAddress } }, res);
      return { status, answer };
    };
  };

  it('answers on by default with no file and no push setup, and writes only its key, privately', async () => {
    process.env.OPENCHAMBER_INBOX_SETTINGS = path.join(dir, 'new', 'settings.json');
    const call = makeRoutes();

    expect(await call('GET')).toEqual({ status: 200, answer: { notifyWhileSubagentsRun: true } });
    expect(await call('POST', { body: { notifyWhileSubagentsRun: false } })).toEqual({ status: 200, answer: { notifyWhileSubagentsRun: false } });
    const file = process.env.OPENCHAMBER_INBOX_SETTINGS;
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ notifyWhileSubagentsRun: false });
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);

    fs.writeFileSync(file, JSON.stringify({ notifyWhileSubagentsRun: false, other: 'kept' }));
    expect(await call('POST', { body: { notifyWhileSubagentsRun: true }, remoteAddress: '::ffff:127.0.0.1' })).toEqual({ status: 200, answer: { notifyWhileSubagentsRun: true } });
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ notifyWhileSubagentsRun: true, other: 'kept' });
    expect(fs.readdirSync(path.dirname(file)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('refuses other computers, relayed and proxied requests, and a body that is no boolean', async () => {
    writeSettings({ notifyWhileSubagentsRun: false });
    const call = makeRoutes();
    for (const request of [
      { remoteAddress: '192.168.1.20' },
      { headers: { 'x-forwarded-for': '100.64.0.2' } },
      { headers: { 'x-openchamber-relay-connection': 'c1' } },
      { headers: { host: 'mac.tunnel.test' } },
    ]) {
      expect((await call('GET', request)).status).toBe(403);
      expect((await call('POST', { ...request, body: { notifyWhileSubagentsRun: true } })).status).toBe(403);
    }
    expect((await call('POST', { body: { notifyWhileSubagentsRun: 'yes' } })).status).toBe(400);
    expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({ notifyWhileSubagentsRun: false });
  });
});
