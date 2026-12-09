import React from 'react';

import { INBOX_PANEL_MODE } from './inboxGuest';

export const ForkInboxPanelMark: React.FC<{ mode: string; children: React.ReactNode }> = ({ mode, children }) => (
  mode === INBOX_PANEL_MODE ? <div data-fork-inbox-panel="" className="contents">{children}</div> : <>{children}</>
);
