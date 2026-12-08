import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';

import { toggleHome } from './home';
import { useInboxOnPhone } from './phoneInbox';

export const ForkPhoneHomeSlot: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const available = useInboxOnPhone();
  if (!available || !isMobileSurfaceRuntime()) return children;
  return (
    <div className="flex shrink-0 items-center gap-1">
      {children}
      <span aria-hidden="true" className="ms-1.5 h-5 w-px bg-border" />
      <button
        type="button"
        aria-label="Inbox home"
        onClick={() => toggleHome()}
        className="-me-1.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors active:bg-interactive-hover"
        style={{ touchAction: 'manipulation' }}
      >
        <Icon name="home" className="size-5" />
      </button>
    </div>
  );
};
