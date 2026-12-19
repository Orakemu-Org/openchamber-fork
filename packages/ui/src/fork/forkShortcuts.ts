import { eventMatchesShortcut } from '@/lib/shortcuts';
import { MARK_HANDLED_SHORTCUT } from '@/lib/shortcuts/bindings';
import { isTerminalEventTarget } from '@/lib/terminalFocus';

export type ForkShortcutCommand = 'toggle-view' | 'focus-inbox' | 'next-needs-me' | 'snooze-card' | 'settle-card' | 'new-thread' | 'go-home' | 'mark-handled';

type ForkShortcut = {
  command: ForkShortcutCommand;
  combo: string;
};

export const FORK_SHORTCUTS: readonly ForkShortcut[] = [
  { command: 'focus-inbox', combo: 'mod+.' },
  { command: 'toggle-view', combo: 'ctrl+alt+f' },
  { command: 'next-needs-me', combo: 'mod+shift+.' },
  { command: 'snooze-card', combo: 'ctrl+alt+s' },
  { command: 'settle-card', combo: 'ctrl+alt+e' },
  { command: 'go-home', combo: 'mod+h' },
  { command: 'mark-handled', combo: MARK_HANDLED_SHORTCUT },
];

export const TAKEN_OVER_SHORTCUTS: readonly (ForkShortcut & { upstreamAction: string })[] = [
  { command: 'new-thread', combo: 'mod+shift+n', upstreamAction: 'new_chat_worktree' },
];

export const matchTakenOverShortcut = (event: KeyboardEvent): ForkShortcutCommand | null => (
  TAKEN_OVER_SHORTCUTS.find((shortcut) => eventMatchesShortcut(event, shortcut.combo))?.command ?? null
);

export const forkShortcutCombo = (command: ForkShortcutCommand): string => (
  FORK_SHORTCUTS.find((shortcut) => shortcut.command === command)?.combo ?? ''
);

const withPhysicalPeriod = (event: KeyboardEvent): KeyboardEvent => (event.code === 'Period' && event.key !== '.'
  ? new KeyboardEvent(event.type, { key: '.', code: event.code, ctrlKey: event.ctrlKey, altKey: event.altKey, metaKey: event.metaKey, shiftKey: event.shiftKey })
  : event);

export const matchForkShortcut = (event: KeyboardEvent): ForkShortcutCommand | null => {
  const pressed = withPhysicalPeriod(event);
  const command = FORK_SHORTCUTS.find((shortcut) => eventMatchesShortcut(pressed, shortcut.combo))?.command ?? null;
  if (command === 'go-home' && event.ctrlKey && isTerminalEventTarget(event.target)) return null;
  return command;
};
