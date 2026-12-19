import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { getEffectiveShortcutCombo, getNativeMenuShortcutCombos, getReverseCycleAgentShortcut, getShortcutBindingConflicts, normalizeCombo, SHORTCUT_SCHEMA } from '@/lib/shortcuts';

import { FORK_SHORTCUTS, matchForkShortcut, matchTakenOverShortcut, TAKEN_OVER_SHORTCUTS } from './forkShortcuts';
import { isModifierAlone, NUMBER_PREFIX, numberOf } from './inboxNumbers';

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

  test('reserves mod+shift+d for Mark handled, including when a saved shortcut collides', () => {
    const presses = [
      press({ key: 'D', code: 'KeyD', ctrl: true, shift: true }),
      press({ key: 'D', code: 'KeyD', meta: true, shift: true }),
    ];
    expect(presses.map(matchForkShortcut).filter(Boolean)).toEqual(['mark-handled']);
    expect(presses.map(matchTakenOverShortcut)).toEqual([null, null]);
    expect(matchForkShortcut(press({ key: '∂', code: 'KeyD', ctrl: true, alt: true }))).toBeNull();
    expect(getNativeMenuShortcutCombos().toggle_memory_debug).toBe('');
    expect(getNativeMenuShortcutCombos({ toggle_memory_debug: 'Shift+Cmd+D' }).toggle_memory_debug).toBe('');
    expect(getNativeMenuShortcutCombos({ toggle_memory_debug: 'mod+alt+d' }).toggle_memory_debug).toBe('mod+alt+d');
    for (const binding of ['mod+shift+d', 'mod+control+shift+d', 'mod+shift+d x', 'mod+k mod+shift+d', 'mod+ctrl+shift+k d']) {
      expect(getEffectiveShortcutCombo('new_chat', { new_chat: binding })).toBe('mod+n');
      expect(getShortcutBindingConflicts('new_chat', binding)).toMatchObject([{ kind: 'reserved' }]);
    }
  });

  test('matches Command-Shift-D on macOS desktop and leaves Control-Shift-D available there', () => {
    const globals = {
      navigator: { userAgent: 'Macintosh' },
      window: { __OPENCHAMBER_ELECTRON__: { runtime: 'electron' } },
    };
    const descriptors = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    try {
      for (const [key, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
      }
      expect(matchForkShortcut(press({ key: 'D', code: 'KeyD', meta: true, shift: true }))).toBe('mark-handled');
      expect(matchForkShortcut(press({ key: 'D', code: 'KeyD', ctrl: true, shift: true }))).toBeNull();
      expect(getNativeMenuShortcutCombos({ toggle_memory_debug: 'ctrl+shift+d' }).toggle_memory_debug).toBe('ctrl+shift+d');
      expect(getShortcutBindingConflicts('toggle_memory_debug', 'ctrl+shift+d')).toEqual([]);
      expect(getEffectiveShortcutCombo('cycle_agent', { cycle_agent: 'cmd+d' })).toBe('mod+d');
      expect(getReverseCycleAgentShortcut('mod+d')).toBe('');
      expect(getReverseCycleAgentShortcut('ctrl+d')).toBe('ctrl+shift+d');
      expect(getShortcutBindingConflicts('cycle_agent', 'cmd+d')).toMatchObject([{ kind: 'reserved', derived: 'cycle-agent-reverse' }]);
      for (const binding of ['mod+cmd+shift+d', 'super+shift+d', 'mod+super+shift+d']) {
        expect(getNativeMenuShortcutCombos({ toggle_memory_debug: binding }).toggle_memory_debug).toBe('');
        expect(getShortcutBindingConflicts('toggle_memory_debug', binding)).toMatchObject([{ kind: 'reserved' }]);
      }
    } finally {
      for (const [key, descriptor] of descriptors) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });

  test('preserves the forward cycle binding and skips only a colliding reverse chord', () => {
    const forward = getEffectiveShortcutCombo('cycle_agent', { cycle_agent: 'mod+control+d' });
    expect(forward).toBe('mod+ctrl+d');
    expect(getReverseCycleAgentShortcut(forward)).toBe('');
    expect(getShortcutBindingConflicts('cycle_agent', forward)).toMatchObject([{ kind: 'reserved', derived: 'cycle-agent-reverse' }]);
    expect(getReverseCycleAgentShortcut('tab')).toBe('shift+tab');
    expect(getReverseCycleAgentShortcut('mod+k d')).toBe('');
    expect(getReverseCycleAgentShortcut('mod+shift+f')).toBe('');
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

  test('takes over exactly the upstream bindings it names, and upstream still binds them as expected', () => {
    for (const shortcut of TAKEN_OVER_SHORTCUTS) {
      const owners = SHORTCUT_SCHEMA.filter((action) => firstChord(action.defaultBinding) === normalizeCombo(shortcut.combo)).map((action) => action.id);
      expect(owners).toEqual([shortcut.upstreamAction]);
    }
    expect(TAKEN_OVER_SHORTCUTS.map((shortcut) => [shortcut.command, shortcut.combo, shortcut.upstreamAction])).toEqual([['new-thread', 'mod+shift+n', 'new_chat_worktree']]);
  });

  test('matches mod+shift+n for the new thread, and nothing near it', () => {
    const withMod = (shortcut: Omit<Press, 'ctrl' | 'meta'>) =>
      [matchTakenOverShortcut(press({ ...shortcut, ctrl: true })), matchTakenOverShortcut(press({ ...shortcut, meta: true }))].filter(Boolean);
    expect(withMod({ key: 'N', code: 'KeyN', shift: true })).toEqual(['new-thread']);
    expect(withMod({ key: 'n', code: 'KeyN' })).toEqual([]);
    expect(matchTakenOverShortcut(press({ key: 'N', code: 'KeyN', shift: true }))).toBeNull();
  });

  test('takes over mod+1…9 deliberately: upstream still switches session tabs with the bare mod prefix', () => {
    const tabs = SHORTCUT_SCHEMA.find((action) => action.id === NUMBER_PREFIX.upstreamAction);
    expect(tabs?.defaultBinding).toBe(NUMBER_PREFIX.combo);
    expect(tabs?.prefixStyle).toBe(true);
    // Here, as off macOS, mod is Control.
    expect(numberOf(press({ key: '3', code: 'Digit3', ctrl: true }))).toBe(3);
    expect(numberOf(press({ key: '9', code: 'Digit9', ctrl: true }))).toBe(9);
    expect(numberOf(press({ key: '0', code: 'Digit0', ctrl: true }))).toBeNull();
    expect(numberOf(press({ key: '#', code: 'Digit3', ctrl: true, shift: true }))).toBeNull();
    expect(numberOf(press({ key: '3', code: 'Digit3', ctrl: true, alt: true }))).toBeNull();
    expect(numberOf(press({ key: '3', code: 'Digit3' }))).toBeNull();
    expect(isModifierAlone({ key: 'Meta', shiftKey: false, altKey: false, ctrlKey: false, metaKey: true }, true)).toBe(true);
    expect(isModifierAlone({ key: 'Meta', shiftKey: true, altKey: false, ctrlKey: false, metaKey: true }, true)).toBe(false);
    expect(isModifierAlone({ key: 'Control', shiftKey: false, altKey: false, ctrlKey: true, metaKey: false }, false)).toBe(true);
    expect(isModifierAlone({ key: 'Control', shiftKey: false, altKey: false, ctrlKey: true, metaKey: false }, true)).toBe(false);
  });

  test('goes home on mod+h, no longer on ctrl+alt+h, and leaves Ctrl+H to a focused terminal', () => {
    // Here, as off macOS, mod is Control (on macOS it is Command, which a terminal never encodes).
    expect(matchForkShortcut(press({ key: 'h', code: 'KeyH', ctrl: true }))).toBe('go-home');
    expect(matchForkShortcut(press({ key: '˙', code: 'KeyH', ctrl: true, alt: true }))).toBeNull();
    expect(matchForkShortcut(press({ key: 'H', code: 'KeyH', ctrl: true, shift: true }))).toBeNull();
    const previousElement = Object.getOwnPropertyDescriptor(globalThis, 'Element');
    Object.defineProperty(globalThis, 'Element', { configurable: true, writable: true, value: dom.Element });
    try {
      dom.document.body.innerHTML = '<div data-terminal-owner="main"><textarea id="term"></textarea></div><textarea id="composer"></textarea>';
      const matchOn = (id: string) => {
        let command: string | null = 'unset';
        const target = dom.document.getElementById(id)!;
        target.addEventListener('keydown', (event) => {
          if (event instanceof KeyboardEvent) command = matchForkShortcut(event);
        });
        target.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'h', code: 'KeyH', ctrlKey: true, bubbles: true }));
        return command;
      };
      expect(matchOn('term')).toBeNull();
      expect(matchOn('composer')).toBe('go-home');
    } finally {
      if (previousElement) Object.defineProperty(globalThis, 'Element', previousElement);
      else Reflect.deleteProperty(globalThis, 'Element');
    }
  });
});
