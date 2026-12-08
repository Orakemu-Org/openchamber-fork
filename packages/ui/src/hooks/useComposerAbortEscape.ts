import React from 'react';
import { isIMECompositionEvent } from '@/lib/ime';
import { eventMatchesShortcut, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useUIStore } from '@/stores/useUIStore';

type ComposerAbortTarget = { sessionId: string | null; working: boolean };

type Options = {
  isBlocked: () => boolean;
  resolveTarget: (target: Element) => ComposerAbortTarget;
  abort: (sessionId: string) => void;
};

export const useComposerAbortEscape = (options: Options) => {
  const clearAbortPrompt = useSessionUIStore((s) => s.clearAbortPrompt);
  const optionsRef = React.useRef(options);
  optionsRef.current = options;

  const reset = React.useCallback(() => clearAbortPrompt(), [clearAbortPrompt]);

  const handleKeyDown = React.useCallback((event: KeyboardEvent) => {
    if (!eventMatchesShortcut(event, getEffectiveShortcutCombo('abort_run', useUIStore.getState().shortcutOverrides))) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || event.defaultPrevented || event.repeat || target.closest('[data-btw-composer="true"]') || isIMECompositionEvent(event)) return;
    const { sessionId, working } = optionsRef.current.resolveTarget(target);
    if (optionsRef.current.isBlocked() || !working || !sessionId) return;
    event.preventDefault();
    optionsRef.current.abort(sessionId);
  }, []);

  React.useEffect(() => () => reset(), [reset]);

  return { handleKeyDown, reset };
};
