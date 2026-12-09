import React from 'react';
import { createPortal } from 'react-dom';

import { Icon } from '@/components/icon/Icon';
import { PluginPane } from '@/components/layout/PluginPane';
import { MOBILE_HEADER_BUTTON_CLASS } from '@/components/ui/mobileHeader';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

import { threadToReturnTo, toggleHome } from './home';
import { INBOX_FRAME_CHANNEL } from './inboxFrameChannel';
import { INBOX_PANEL_MODE } from './inboxGuest';
import { usePhoneHomeStatusStore } from './phoneHomeStatus';

type PaneProps = React.ComponentProps<typeof PluginPane>;

type HeaderSlots = { title: Element; end: Element };

const BackToThread: React.FC<{ title: string }> = ({ title }) => {
  const shown = title.trim() || 'Untitled thread';
  return (
    <div
      className="flex shrink-0 items-center justify-end px-3.5 pt-1 [.oc-keyboard-open_&]:hidden"
      style={{ paddingBottom: 'calc(var(--oc-safe-area-bottom, env(safe-area-inset-bottom, 0px)) + 4px)' }}
    >
      <button
        type="button"
        aria-label={`Back to thread: ${shown}`}
        onClick={() => toggleHome()}
        className="inline-flex h-11 max-w-full min-w-0 items-center gap-2 rounded-full border border-border bg-background ps-4 pe-3 text-foreground transition-colors active:bg-interactive-hover"
        style={{ touchAction: 'manipulation' }}
      >
        <span dir="auto" className="truncate typography-ui-label">{shown}</span>
        <Icon name="arrow-go-back" className="size-5 shrink-0" />
      </button>
    </div>
  );
};

type BarEvent = 'new-list' | 'new-thread' | 'open-settings';

const BAR_BUTTON_CLASS = `${MOBILE_HEADER_BUTTON_CLASS} after:absolute after:-inset-0.5 after:content-['']`;

const ListAddIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 6h12M4 12h12M4 18h7M17.5 14.5v7M14 18h7" />
  </svg>
);

export const PhoneHomeBarButtons: React.FC<{ tell: (event: BarEvent) => void }> = ({ tell }) => {
  const newList = usePhoneHomeStatusStore((state) => state.barEvents.includes('new-list'));
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {newList ? (
        <button type="button" className={BAR_BUTTON_CLASS} aria-label="New list" onClick={() => tell('new-list')} style={{ touchAction: 'manipulation' }}>
          <ListAddIcon />
        </button>
      ) : null}
      <button type="button" className={BAR_BUTTON_CLASS} aria-label="New thread" onClick={() => tell('new-thread')} style={{ touchAction: 'manipulation' }}>
        <Icon name="add" className="size-5" />
      </button>
      <button type="button" className={BAR_BUTTON_CLASS} aria-label="Inbox settings" onClick={() => tell('open-settings')} style={{ touchAction: 'manipulation' }}>
        <Icon name="settings-3" className="size-5" />
      </button>
    </div>
  );
};

const headerSlotsAround = (node: HTMLElement | null): HeaderSlots | null => {
  const header = node?.closest('section[role="dialog"]')?.querySelector(':scope > header');
  const title = header?.querySelector(':scope > div.flex-1');
  return header && title ? { title, end: header } : null;
};

const InboxHomePane: React.FC<PaneProps> = (props) => {
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const [slots, setSlots] = React.useState<HeaderSlots | null>(null);
  const status = usePhoneHomeStatusStore((state) => state.status);
  const target = threadToReturnTo();
  const session = useGlobalSessionsStore((state) => (target === null ? undefined : state.entityById.get(target)));
  const title = session && !session.time?.archived ? session.title ?? '' : null;

  React.useLayoutEffect(() => {
    setSlots(headerSlotsAround(rootRef.current));
    return () => usePhoneHomeStatusStore.setState({ status: null, barEvents: [] });
  }, []);

  const tellFrame = (event: BarEvent) => {
    rootRef.current?.querySelector('iframe')?.contentWindow?.postMessage({ channel: INBOX_FRAME_CHANNEL, v: 2, event }, '*');
  };

  return (
    <div ref={rootRef} data-fork-phone-home="" className="flex h-full flex-col">
      <div className="min-h-0 flex-1"><PluginPane {...props} /></div>
      {title === null ? null : <BackToThread title={title} />}
      {slots && status ? createPortal(
        <p className={status.attention ? 'truncate typography-micro text-foreground' : 'truncate typography-micro text-muted-foreground'}>{status.text}</p>,
        slots.title,
      ) : null}
      {slots && status ? createPortal(<PhoneHomeBarButtons tell={tellFrame} />, slots.end) : null}
    </div>
  );
};

export const ForkPhoneGuestPane: React.FC<PaneProps> = (props) => (
  props.mode === INBOX_PANEL_MODE && props.surface === 'page' ? <InboxHomePane {...props} /> : <PluginPane {...props} />
);
