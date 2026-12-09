import { describe, expect, test } from 'bun:test';

import type { QuotaProviderMeta } from '@/lib/quota';
import type { ProviderResult, UsageWindow } from '@/types';

import { usageForInbox } from './inboxUsage';

const window = (over: Partial<UsageWindow> = {}): UsageWindow => ({
  usedPercent: 40, remainingPercent: 60, windowSeconds: 18_000, resetAfterSeconds: 3_600, resetAt: 1_000_000, resetAtFormatted: 'soon', resetAfterFormatted: '1h', ...over,
});
// SAFETY: the grouping reads only id and name of a provider's metadata.
const providers: QuotaProviderMeta[] = [
  { id: 'claude', name: 'Claude' },
  { id: 'codex', name: 'Codex' },
  { id: 'openai', name: 'OpenAI' },
] as QuotaProviderMeta[];
const result = (over: Partial<ProviderResult>): ProviderResult => ({
  providerId: 'claude', providerName: 'Claude', ok: true, configured: true, planLabel: 'Max', accountLabel: 'owner@example.com', usage: null, fetchedAt: 1, ...over,
});

describe('usage for the Inbox', () => {
  test('keeps the ticked providers and their selected models, with each window as a row, and leaves the account out', () => {
    const reply = usageForInbox({
      providers,
      dropdownProviderIds: ['claude', 'codex'],
      savedDropdownProviderIds: null,
      selectedModels: { claude: ['opus'] },
      lastUpdated: 42,
      refreshErrors: {},
      results: [
        result({ usage: { windows: { '5h': window(), '7d': window({ usedPercent: null, remainingPercent: 25, windowSeconds: null, valueLabel: ' $12 of $50 ' }) }, models: { opus: { windows: { '7d': window({ usedPercent: 70 }) } }, sonnet: { windows: { '7d': window() } } } } }),
        result({ providerId: 'openai', providerName: 'OpenAI', usage: { windows: { daily: window() } } }),
      ],
    });
    expect(JSON.stringify(reply)).not.toContain('owner@example.com');
    expect(reply.fetchedAt).toBe(42);
    expect(reply.providers.map((p) => p.id)).toEqual(['claude']);
    const [claude] = reply.providers;
    expect(claude).toMatchObject({ id: 'claude', name: 'Claude', plan: 'Max' });
    expect(Object.keys(claude!)).toEqual(['id', 'name', 'plan', 'rows']);
    expect(claude!.rows).toEqual([
      { key: 'window-5h', label: '5-Hour', usedPercent: 40, windowSeconds: 18_000, resetAt: 1_000_000 },
      { key: 'window-7d', label: '7-Day Limit', usedPercent: 75, windowSeconds: null, resetAt: 1_000_000, valueLabel: '$12 of $50' },
      { key: 'model-opus-7d', label: '7-Day Limit', model: 'opus', usedPercent: 70, windowSeconds: 18_000, resetAt: 1_000_000 },
    ]);
  });

  test('says when a ticked provider is not connected or failed, without anything identifying in the message', () => {
    const reply = usageForInbox({
      providers,
      dropdownProviderIds: ['claude', 'codex', 'openai'],
      savedDropdownProviderIds: ['claude', 'codex'],
      selectedModels: {},
      lastUpdated: null,
      refreshErrors: { codex: 'Token for owner@example.com expired' },
      results: [result({ configured: false, ok: false, usage: null }), result({ providerId: 'codex', providerName: 'Codex', ok: false, error: 'old' })],
    });
    expect(reply.providers).toEqual([
      { id: 'claude', name: 'Claude', plan: null, error: 'Not connected', rows: [] },
      { id: 'codex', name: 'Codex', plan: 'Max', error: 'Token for … expired', rows: [], login: 'opencode' },
    ]);
  });

  test('leaves out unconfigured providers that are only ticked by default, as the app’s Usage menu does', () => {
    const reply = usageForInbox({
      providers,
      dropdownProviderIds: ['claude', 'codex'],
      savedDropdownProviderIds: null,
      selectedModels: {},
      lastUpdated: null,
      refreshErrors: {},
      results: [result({ configured: false, ok: false, usage: null })],
    });
    expect(reply.providers).toEqual([]);
  });

  test('says Codex numbers are OpenCode\'s own login, and passes the unavailable state with its plain reason', () => {
    const codex = (over: Partial<ProviderResult>) => usageForInbox({
      providers,
      dropdownProviderIds: ['codex'],
      savedDropdownProviderIds: null,
      selectedModels: {},
      lastUpdated: 1,
      refreshErrors: {},
      results: [result({ providerId: 'codex', providerName: 'Codex', planLabel: null, ...over })],
    }).providers[0];
    expect(codex({ usage: { windows: { '5h': window() } } })).toMatchObject({ login: 'opencode', rows: [{ key: 'window-5h' }] });
    expect(codex({ usage: { windows: { '5h': window() } } })?.unavailable).toBeUndefined();
    const refused = "Usage unavailable for OpenCode's ChatGPT login: the usage endpoint refused this login. The Codex app is signed in to another account, so its numbers are not shown.";
    expect(codex({ ok: false, usage: null, error: refused })).toEqual({
      id: 'codex', name: 'Codex', plan: null, rows: [], login: 'opencode', error: refused.slice(0, 160),
      unavailable: { reason: 'the usage endpoint refused this login. The Codex app is signed in to another account, so its numbers are not shown.'.slice(0, 160) },
    });
    expect(codex({ ok: false, usage: null, error: 'Request timed out' })?.unavailable).toBeUndefined();
  });
});
