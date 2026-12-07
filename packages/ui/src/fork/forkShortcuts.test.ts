import { describe, expect, test } from 'bun:test';

import { normalizeCombo, SHORTCUT_SCHEMA } from '@/lib/shortcuts';

import { FORK_SHORTCUTS, matchForkShortcut } from './forkShortcuts';

const press = (code: string, modifiers: { ctrl?: boolean; alt?: boolean; meta?: boolean; shift?: boolean }) => ({
  code,
  ctrlKey: modifiers.ctrl ?? false,
  altKey: modifiers.alt ?? false,
  metaKey: modifiers.meta ?? false,
  shiftKey: modifiers.shift ?? false,
});

describe('fork shortcuts', () => {
  test('no upstream default binding takes one of the fork combinations, alone or as a sequence leader', () => {
    const forkCombos = new Set(FORK_SHORTCUTS.map((shortcut) => normalizeCombo(shortcut.combo)));
    const taken = SHORTCUT_SCHEMA.filter((action) => {
      const chords = normalizeCombo(action.defaultBinding).split(' ');
      return forkCombos.has(chords[0] ?? '');
    }).map((action) => `${action.id}: ${action.defaultBinding}`);
    expect(taken).toEqual([]);
  });

  test('matches the physical key with Control and Option held, whatever character Option produces', () => {
    for (const shortcut of FORK_SHORTCUTS) {
      expect(matchForkShortcut(press(shortcut.code, { ctrl: true, alt: true }))).toBe(shortcut.command);
    }
  });

  test('ignores the same key with another modifier set', () => {
    expect(matchForkShortcut(press('KeyI', { ctrl: true }))).toBeNull();
    expect(matchForkShortcut(press('KeyI', { alt: true }))).toBeNull();
    expect(matchForkShortcut(press('KeyI', { meta: true, alt: true }))).toBeNull();
    expect(matchForkShortcut(press('KeyI', { ctrl: true, alt: true, shift: true }))).toBeNull();
    expect(matchForkShortcut(press('KeyI', { ctrl: true, alt: true, meta: true }))).toBeNull();
    expect(matchForkShortcut(press('KeyJ', { ctrl: true, alt: true }))).toBeNull();
  });
});
