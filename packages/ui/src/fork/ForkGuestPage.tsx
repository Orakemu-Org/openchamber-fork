import React from 'react';

import { guestPaneVisibility } from '@/components/layout/guestPaneVisibility';
import { PluginPane } from '@/components/layout/PluginPane';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import type { useGuestPages } from '@/hooks/useGuestSurfaces';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';

import { INBOX_GUEST_ID, INBOX_PANEL_MODE } from './inboxGuest';

type GuestPage = ReturnType<typeof useGuestPages>[number];

const closePage = () => useUIStore.getState().setOpenGuestPage(null);

const KeptHome: React.FC<{ shown: boolean }> = ({ shown }) => {
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const visibility = guestPaneVisibility(shown);

  React.useLayoutEffect(() => {
    const active = document.activeElement;
    if (!shown && active instanceof HTMLElement && rootRef.current?.contains(active)) active.blur();
  }, [shown]);

  return (
    <div ref={rootRef} data-fork-home="" className={cn('absolute inset-0 bg-background', shown ? 'z-10' : visibility.className)} inert={visibility.inert || undefined}>
      <ErrorBoundary><PluginPane mode={INBOX_PANEL_MODE} surface="page" item={null} onDismiss={closePage} /></ErrorBoundary>
    </div>
  );
};

export const ForkGuestPage: React.FC<{ page: GuestPage | undefined; pages: readonly GuestPage[] }> = ({ page, pages }) => {
  const homeListed = pages.some((entry) => entry.id === INBOX_GUEST_ID);
  const homeOpen = page?.id === INBOX_GUEST_ID;
  const [homeKept, setHomeKept] = React.useState(false);
  if (homeOpen && !homeKept) setHomeKept(true);
  if (!homeListed && homeKept) setHomeKept(false);

  return (
    <>
      {page && !homeOpen ? (
        <div className="absolute inset-0 z-10 bg-background">
          <ErrorBoundary><PluginPane mode={`plugin:${page.id}`} surface="page" item={null} onDismiss={closePage} /></ErrorBoundary>
        </div>
      ) : null}
      {homeListed && (homeKept || homeOpen) ? <KeptHome shown={homeOpen} /> : null}
    </>
  );
};
