export type ForkShortcutCommand = 'toggle-view' | 'focus-inbox' | 'next-needs-me' | 'snooze-card' | 'settle-card';

type ForkShortcut = {
  command: ForkShortcutCommand;
  combo: string;
  code: string;
};

export const FORK_SHORTCUTS: readonly ForkShortcut[] = [
  { command: 'focus-inbox', combo: 'ctrl+alt+i', code: 'KeyI' },
  { command: 'toggle-view', combo: 'ctrl+alt+f', code: 'KeyF' },
  { command: 'next-needs-me', combo: 'ctrl+alt+n', code: 'KeyN' },
  { command: 'snooze-card', combo: 'ctrl+alt+s', code: 'KeyS' },
  { command: 'settle-card', combo: 'ctrl+alt+e', code: 'KeyE' },
];

export const forkShortcutCombo = (command: ForkShortcutCommand): string => (
  FORK_SHORTCUTS.find((shortcut) => shortcut.command === command)?.combo ?? ''
);

type ShortcutKeyEvent = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>;

export const matchForkShortcut = (event: ShortcutKeyEvent): ForkShortcutCommand | null => {
  if (!event.ctrlKey || !event.altKey || event.metaKey || event.shiftKey) return null;
  return FORK_SHORTCUTS.find((shortcut) => shortcut.code === event.code)?.command ?? null;
};
