import { selectVisibleModelEntries } from '@/components/usage/usageModelSelection';
import { formatWindowLabel, quotaProviderList, type QuotaProviderMeta } from '@/lib/quota';
import { waitAtMost } from '@/lib/timing/waitAtMost';
import { useQuotaStore } from '@/stores/useQuotaStore';
import type { ProviderResult, UsageWindow } from '@/types';

type UsageRow = {
  key: string;
  label: string;
  model?: string;
  usedPercent: number | null;
  windowSeconds: number | null;
  resetAt: number | null;
  valueLabel?: string;
};

type UsageProvider = {
  id: string;
  name: string;
  plan: string | null;
  error?: string;
  rows: UsageRow[];
  login?: 'opencode';
  unavailable?: { reason: string };
};

const OPENCODE_LOGIN_PROVIDERS: ReadonlySet<string> = new Set(['codex']);

const CODEX_UNAVAILABLE = "Usage unavailable for OpenCode's ChatGPT login: ";

export type UsageReply = { fetchedAt: number | null; providers: UsageProvider[] };

type UsageSource = {
  results: readonly ProviderResult[];
  refreshErrors: Partial<Record<string, string>>;
  dropdownProviderIds: readonly string[];
  savedDropdownProviderIds: readonly string[] | null;
  selectedModels: Readonly<Record<string, readonly string[]>>;
  providers: readonly QuotaProviderMeta[];
  lastUpdated: number | null;
};

const FRESH_MS = 3 * 60 * 1000;
const ASK_AGAIN_MS = 15 * 1000;
const WAIT_MS = 8 * 1000;
const ERROR_MAX = 160;

const finite = (value: number | null | undefined): number | null => (value !== null && value !== undefined && Number.isFinite(value) ? value : null);

const usedPercentOf = (window: UsageWindow): number | null => {
  const used = finite(window.usedPercent);
  if (used !== null) return Math.max(0, Math.min(100, used));
  const remaining = finite(window.remainingPercent);
  return remaining === null ? null : Math.max(0, Math.min(100, 100 - remaining));
};

const withoutIdentity = (text: string): string => text.replace(/[^\s@<>()"']+@[^\s@<>()"']+/g, '…').slice(0, ERROR_MAX);

const rowOf = (key: string, label: string, window: UsageWindow, model?: string): UsageRow => {
  const row: UsageRow = {
    key,
    label,
    usedPercent: usedPercentOf(window),
    windowSeconds: finite(window.windowSeconds),
    resetAt: finite(window.resetAt),
  };
  if (model) row.model = model;
  const valueLabel = window.valueLabel?.trim();
  if (valueLabel) row.valueLabel = valueLabel.slice(0, 80);
  return row;
};

export const usageForInbox = (source: UsageSource): UsageReply => {
  const resultsByProvider = new Map(source.results.map((result) => [result.providerId, result]));
  const providers = source.providers
    .filter((meta) => source.dropdownProviderIds.includes(meta.id))
    .flatMap((meta): UsageProvider[] => {
      const result = resultsByProvider.get(meta.id);
      const refreshError = source.refreshErrors[meta.id];
      if (!result && !refreshError) return [];
      if (result && !result.configured) {
        return source.savedDropdownProviderIds?.includes(meta.id) ? [{ id: meta.id, name: meta.name, plan: null, error: 'Not connected', rows: [] }] : [];
      }
      const rows: UsageRow[] = Object.entries(result?.usage?.windows ?? {}).map(([label, window]) => rowOf(`window-${label}`, formatWindowLabel(label), window));
      const models = selectVisibleModelEntries(meta.id, Object.entries(result?.usage?.models ?? {}), source.selectedModels[meta.id] ?? []);
      for (const [model, usage] of models) {
        const [label, window] = Object.entries(usage.windows ?? {})[0] ?? [];
        if (label && window) rows.push(rowOf(`model-${model}-${label}`, formatWindowLabel(label), window, model));
      }
      const error = refreshError ?? (result && !result.ok ? result.error : undefined);
      const provider: UsageProvider = { id: meta.id, name: meta.name, plan: result?.planLabel?.trim() || null, rows };
      if (error) provider.error = withoutIdentity(error);
      if (OPENCODE_LOGIN_PROVIDERS.has(meta.id)) {
        provider.login = 'opencode';
        if (result && !result.ok && result.error?.startsWith(CODEX_UNAVAILABLE)) {
          provider.unavailable = { reason: withoutIdentity(result.error.slice(CODEX_UNAVAILABLE.length)) };
        }
      }
      return [provider];
    });
  return { fetchedAt: source.lastUpdated, providers };
};

let lastAskAt = 0;

export const readUsage = async (refresh = false, now = Date.now()): Promise<UsageReply> => {
  const store = useQuotaStore.getState();
  const stale = refresh || store.lastUpdated === null || now - store.lastUpdated > FRESH_MS;
  if (stale && now - lastAskAt > ASK_AGAIN_MS) {
    lastAskAt = now;
    await waitAtMost(WAIT_MS, store.ensureLoadedForRuntime({ refresh: true }));
  }
  const current = useQuotaStore.getState();
  return usageForInbox({
    results: current.results,
    refreshErrors: current.refreshErrors,
    dropdownProviderIds: current.dropdownProviderIds,
    savedDropdownProviderIds: current.savedDropdownProviderIds,
    selectedModels: current.selectedModels,
    providers: quotaProviderList(current.extensionProviders),
    lastUpdated: current.lastUpdated,
  });
};
