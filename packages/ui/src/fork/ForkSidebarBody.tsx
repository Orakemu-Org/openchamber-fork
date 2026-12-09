import React from 'react';
import { createPortal } from 'react-dom';

import { PluginPane } from '@/components/layout/PluginPane';
import type { SidebarPeek } from '@/components/layout/useSidebarPeek';
import { SessionSidebar } from '@/components/session/SessionSidebar';
import { SidebarFooter } from '@/components/session/sidebar/shell/SidebarFooter';
import { useUIStore } from '@/stores/useUIStore';

import { INBOX_PANEL_MODE, useInboxSidebarAvailability } from './inboxGuest';
import { SidebarViewToggle } from './SidebarViewToggle';
import { useForkSidebarViewStore } from './sidebarView';
import { useForkHome } from './useForkHome';
import { keysOwnedElsewhere } from './keysOwned';
import { ForkOpenNextNotice } from './ForkOpenNextNotice';
import { useForkShortcuts } from './useForkShortcuts';
import { useInboxFrameFocus } from './useInboxFrameFocus';
import { useInboxFrameChannel } from './inboxFrameChannel';
import { useInboxPeekGuard } from './useInboxPeekGuard';
import { useSessionSearchSwitch } from './useSessionSearchSwitch';

const openSettings = () => useUIStore.getState().setSettingsDialogOpen(true);
const noUpdateFromSidebar = () => {};

type ForkSidebarBodyProps = {
  isSidebarOpen: boolean;
  peek: SidebarPeek;
  listControlsSlot: HTMLElement | null;
  isMobile: boolean;
};

export const ForkSidebarBody: React.FC<ForkSidebarBodyProps> = ({ isSidebarOpen, peek, listControlsSlot, isMobile }) => {
  const availability = useInboxSidebarAvailability(isMobile);
  const chosenView = useForkSidebarViewStore((state) => state.view);
  const view = availability === 'unavailable' ? 'sessions' : chosenView;
  const isVisible = isSidebarOpen || peek.state !== false;
  const paneRef = React.useRef<HTMLDivElement | null>(null);

  useForkShortcuts(availability === 'available');
  useForkHome(availability === 'available', keysOwnedElsewhere, true);
  useInboxPeekGuard(view === 'inbox', peek, paneRef);
  useInboxFrameFocus(view === 'inbox' && isVisible, paneRef);
  useSessionSearchSwitch(view === 'inbox');
  useInboxFrameChannel(availability === 'available', paneRef, 'desktop');

  return (
    <>
      <div
        className={view === 'inbox' ? 'pointer-events-none absolute inset-0 -z-10 opacity-0' : 'contents'}
        inert={view === 'inbox' || undefined}
      >
        <SessionSidebar
          isVisible={view === 'sessions' && isVisible}
          listControlsSlot={view === 'sessions' ? listControlsSlot : null}
        />
      </div>
      {view === 'inbox' ? (
        <div className="flex h-full flex-col">
          <div ref={paneRef} data-fork-inbox-pane="" className="min-h-0 flex-1">
            <PluginPane mode={INBOX_PANEL_MODE} item={null} />
          </div>
          <SidebarFooter onOpenSettings={openSettings} onOpenUpdate={noUpdateFromSidebar} showUpdateButton={false} />
        </div>
      ) : null}
      {availability === 'available' && listControlsSlot ? createPortal(<SidebarViewToggle />, listControlsSlot) : null}
      {availability === 'available' ? <ForkOpenNextNotice /> : null}
    </>
  );
};
