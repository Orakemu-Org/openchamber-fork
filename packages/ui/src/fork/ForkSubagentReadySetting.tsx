import React from 'react';
import { z } from 'zod';

import { SettingsCheckboxRow, SettingsSection } from '@/components/sections/shared/SettingsSection';
import { isVSCodeRuntime } from '@/lib/desktop';
import { reportSettingsSaveState } from '@/lib/persistence';
import { runtimeFetch } from '@/lib/runtime-fetch';

const ROUTE = '/api/notifications/fork/while-subagents-run';

const stateSchema = z.object({ notifyWhileSubagentsRun: z.boolean() });

const readSetting = async (response: Response): Promise<boolean | null> => {
  if (!response.ok) return null;
  const parsed = stateSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data.notifyWhileSubagentsRun : null;
};

export const ForkSubagentReadySetting: React.FC = () => {
  const [enabled, setEnabled] = React.useState<boolean | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (isVSCodeRuntime()) return;
    let cancelled = false;
    void runtimeFetch(ROUTE)
      .then(readSetting)
      .catch(() => null)
      .then((next) => {
        if (!cancelled) setEnabled(next);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async (notifyWhileSubagentsRun: boolean) => {
    setSaving(true);
    reportSettingsSaveState('saving');
    const next = await runtimeFetch(ROUTE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notifyWhileSubagentsRun }),
    }).then(readSetting).catch(() => null);
    setSaving(false);
    reportSettingsSaveState(next === null ? 'error' : 'saved');
    if (next !== null) setEnabled(next);
  };

  if (enabled === null) return null;

  return (
    <SettingsSection title="OpenChamber Inbox">
      <SettingsCheckboxRow
        checked={enabled}
        disabled={saving}
        onChange={(checked) => void save(checked)}
        label="Notify when a turn ends while its sub-agents still run"
        info="With this off, the notification waits until the sub-agents are done. It applies to desktop banners, web push and both iPhone apps."
      />
    </SettingsSection>
  );
};
