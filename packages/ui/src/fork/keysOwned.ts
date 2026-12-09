import { hasActiveSelectionToolbar } from '@/lib/addSelectionToChat';
import { shortcutRegistry } from '@/lib/shortcuts';

const POPUPS = '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]';

const ownsKeys = (popup: Element): boolean => (
  popup.getClientRects().length > 0
  && (popup.getAttribute('aria-modal') === 'true' || !document.getElementById('root')?.contains(popup))
);

export const keysOwnedElsewhere = (): boolean => (
  shortcutRegistry.isSuspended()
  || hasActiveSelectionToolbar()
  || Array.from(document.querySelectorAll(POPUPS)).some(ownsKeys)
);
