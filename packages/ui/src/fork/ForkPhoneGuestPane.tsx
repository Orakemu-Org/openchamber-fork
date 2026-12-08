import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { PluginPane } from '@/components/layout/PluginPane';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

import { threadToReturnTo, toggleHome } from './home';
import { INBOX_PANEL_MODE } from './inboxGuest';

type PaneProps = React.ComponentProps<typeof PluginPane>;

const BackToThread: React.FC<{ title: string }> = ({ title }) => {
  const shown = title.trim() || 'Untitled thread';
  return (
    <div
      className="flex shrink-0 items-center px-3.5 pt-1 [.oc-keyboard-open_&]:hidden"
      style={{ paddingBottom: 'calc(var(--oc-safe-area-bottom, env(safe-area-inset-bottom, 0px)) + 4px)' }}
    >
      <button
        type="button"
        aria-label={`Back to thread: ${shown}`}
        onClick={() => toggleHome()}
        className="inline-flex h-11 max-w-full min-w-0 items-center gap-2 rounded-full border border-border bg-background ps-3 pe-4 text-foreground transition-colors active:bg-interactive-hover"
        style={{ touchAction: 'manipulation' }}
      >
        <Icon name="arrow-go-back" className="size-5 shrink-0" />
        <span dir="auto" className="truncate typography-ui-label">{shown}</span>
      </button>
    </div>
  );
};

const InboxHomePane: React.FC<PaneProps> = (props) => {
  const target = threadToReturnTo();
  const session = useGlobalSessionsStore((state) => (target === null ? undefined : state.entityById.get(target)));
  const title = session && !session.time?.archived ? session.title ?? '' : null;
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1"><PluginPane {...props} /></div>
      {title === null ? null : <BackToThread title={title} />}
    </div>
  );
};

export const ForkPhoneGuestPane: React.FC<PaneProps> = (props) => (
  props.mode === INBOX_PANEL_MODE && props.surface === 'page' ? <InboxHomePane {...props} /> : <PluginPane {...props} />
);
