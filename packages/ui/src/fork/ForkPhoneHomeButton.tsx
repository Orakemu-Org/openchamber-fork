import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';

import { toggleHome } from './home';
import { useInboxOnPhone } from './phoneInbox';

export const ForkPhoneHomeButton: React.FC = () => {
  const available = useInboxOnPhone();
  if (!available || !isMobileSurfaceRuntime()) return null;
  return (
    <button
      type="button"
      aria-label="Inbox home"
      onClick={() => toggleHome()}
      className="me-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors active:bg-interactive-hover"
      style={{ touchAction: 'manipulation' }}
    >
      <Icon name="home" className="size-[18px]" />
    </button>
  );
};
