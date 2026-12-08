import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { normalizeCombo, SHORTCUT_SCHEMA } from '@/lib/shortcuts';

import { FORK_SHORTCUTS, matchForkShortcut } from './forkShortcuts';

type Press = { key: string; code: string; ctrl?: boolean; alt?: boolean; meta?: boolean; shift?: boolean };

const dom = new Window();
const previous = Object.getOwnPropertyDescriptor(globalThis, 'KeyboardEvent');
beforeAll(() => {
  Object.defineProperty(globalThis, 'KeyboardEvent', { configurable: true, writable: true, value: dom.KeyboardEvent });
});
afterAll(() => {
  if (previous) Object.defineProperty(globalThis, 'KeyboardEvent', previous);
  else Reflect.deleteProperty(globalThis, 'KeyboardEvent');
});

const press = ({ key, code, ...modifiers }: Press): KeyboardEvent => new KeyboardEvent('keydown', {
  key,
  code,
  ctrlKey: modifiers.ctrl ?? false,
  altKey: modifiers.alt ?? false,
  metaKey: modifiers.meta ?? false,
  shiftKey: modifiers.shift ?? false,
});

const firstChord = (binding: string) => normalizeCombo(binding).split(' ')[0] ?? '';

describe('fork shortcuts', () => {
  test('no upstream default binding takes one of the fork combinations, alone or as a sequence leader', () => {
    const forkCombos = new Set(FORK_SHORTCUTS.map((shortcut) => normalizeCombo(shortcut.combo)));
    const taken = SHORTCUT_SCHEMA.filter((action) => forkCombos.has(firstChord(action.defaultBinding)))
      .map((action) => `${action.id}: ${action.defaultBinding}`);
    expect(taken).toEqual([]);
  });

  test('stopping a run is ctrl+alt+x, nothing else uses it, and Escape stops nothing', () => {
    const stop = normalizeCombo('ctrl+alt+x');
    expect(SHORTCUT_SCHEMA.filter((action) => firstChord(action.defaultBinding) === stop).map((action) => action.id)).toEqual(['abort_run']);
    expect(SHORTCUT_SCHEMA.find((action) => action.id === 'abort_run')?.customizable).toBe(false);
    expect(SHORTCUT_SCHEMA.filter((action) => firstChord(action.defaultBinding) === normalizeCombo('escape')).map((action) => action.id)).toEqual([]);
    expect(FORK_SHORTCUTS.some((shortcut) => normalizeCombo(shortcut.combo) === stop)).toBe(false);
  });

  test('matches Control-Option keys by physical key, whatever character Option produces', () => {
    expect(matchForkShortcut(press({ key: 'ƒ', code: 'KeyF', ctrl: true, alt: true }))).toBe('toggle-view');
    expect(matchForkShortcut(press({ key: 'ß', code: 'KeyS', ctrl: true, alt: true }))).toBe('snooze-card');
    expect(matchForkShortcut(press({ key: '´', code: 'KeyE', ctrl: true, alt: true }))).toBe('settle-card');
  });

  test('tells mod+. and mod+shift+. apart by Shift, with mod as the host defines it', () => {
    const withMod = (shortcut: Omit<Press, 'ctrl' | 'meta'>) =>
      [matchForkShortcut(press({ ...shortcut, ctrl: true })), matchForkShortcut(press({ ...shortcut, meta: true }))].filter(Boolean);
    expect(withMod({ key: '.', code: 'Period' })).toEqual(['focus-inbox']);
    // Shift turns "." into ">" on a US keyboard; the binding still means the Period key.
    expect(withMod({ key: '>', code: 'Period', shift: true })).toEqual(['next-needs-me']);
  });

  test('ignores the same keys with another modifier set', () => {
    expect(matchForkShortcut(press({ key: 'f', code: 'KeyF', ctrl: true }))).toBeNull();
    expect(matchForkShortcut(press({ key: 'ƒ', code: 'KeyF', alt: true }))).toBeNull();
    expect(matchForkShortcut(press({ key: 'ƒ', code: 'KeyF', ctrl: true, alt: true, shift: true }))).toBeNull();
    expect(matchForkShortcut(press({ key: 'ˆ', code: 'KeyI', ctrl: true, alt: true }))).toBeNull();
    expect(matchForkShortcut(press({ key: '˜', code: 'KeyN', ctrl: true, alt: true }))).toBeNull();
    expect(matchForkShortcut(press({ key: '≥', code: 'Period', ctrl: true, alt: true }))).toBeNull();
    expect(matchForkShortcut(press({ key: '.', code: 'Period' }))).toBeNull();
    expect(matchForkShortcut(press({ key: '>', code: 'Period', ctrl: true, meta: true, shift: true }))).toBeNull();
  });
});
