import React from 'react';
import { z } from 'zod';

import { SettingsCheckboxRow, SettingsSection } from '@/components/sections/shared/SettingsSection';
import { isVSCodeRuntime } from '@/lib/desktop';
import { reportSettingsSaveState } from '@/lib/persistence';
import { runtimeFetch } from '@/lib/runtime-fetch';

import { ForkSubagentReadySetting } from './ForkSubagentReadySetting';

const ROUTE = '/api/push/fork/while-desktop-visible';

const stateSchema = z.object({ configured: z.boolean(), whileDesktopVisible: z.boolean() });
type InboxPushState = z.infer<typeof stateSchema>;

const readState = async (response: Response): Promise<InboxPushState | null> => {
  if (!response.ok) return null;
  const parsed = stateSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data : null;
};

export const ForkInboxPushSetting: React.FC = () => {
  const [state, setState] = React.useState<InboxPushState | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (isVSCodeRuntime()) return;
    let cancelled = false;
    void runtimeFetch(ROUTE)
      .then(readState)
      .catch(() => null)
      .then((next) => {
        if (!cancelled) setState(next);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async (whileDesktopVisible: boolean) => {
    setSaving(true);
    reportSettingsSaveState('saving');
    const next = await runtimeFetch(ROUTE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ whileDesktopVisible }),
    }).then(readState).catch(() => null);
    setSaving(false);
    reportSettingsSaveState(next ? 'saved' : 'error');
    if (next) setState(next);
  };

  return (
    <>
      <ForkSubagentReadySetting />
      {state?.configured ? (
        <SettingsSection title="OC Inbox on iPhone">
          <SettingsCheckboxRow
            checked={state.whileDesktopVisible}
            disabled={saving}
            onChange={(checked) => void save(checked)}
            label="Send to OC Inbox while this window is in front"
            description="Without this, OC Inbox gets pushes only while OpenChamber is in the background. The official OpenChamber app is not affected."
          />
        </SettingsSection>
      ) : null}
    </>
  );
};
