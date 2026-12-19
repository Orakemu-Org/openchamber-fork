import { isDesktopShell } from '@/lib/desktop';
import { isMacOS } from '@/lib/utils';
import {
  eventMatchesShortcut,
  getShortcutConflict,
  heldSequenceChord,
  isValidShortcutCombo,
  MARK_HANDLED_SHORTCUT,
  normalizeCombo,
  parseShortcut,
  UNASSIGNED_SHORTCUT,
  type ShortcutCombo,
  type ShortcutConflict,
} from './bindings';
import { SHORTCUT_SCHEMA } from './config';

export { SHORTCUT_SCHEMA } from './config';

export type ShortcutAction = (typeof SHORTCUT_SCHEMA)[number];
export type ShortcutActionId = ShortcutAction['id'];
export type ShortcutCategory = ShortcutAction['category'];
export type CustomizableShortcutAction = Extract<ShortcutAction, { customizable: true }>;
export type ShortcutBindingConflictKind = ShortcutConflict | 'contextual-prefix' | 'hidden-prefix';
const markHandled = { id: 'fork_mark_handled', customizable: false, defaultBinding: MARK_HANDLED_SHORTCUT } as const;
export type ShortcutBindingConflict = {
  action: ShortcutAction;
  kind: ShortcutBindingConflictKind;
} | { action: typeof markHandled; kind: 'reserved'; derived?: 'cycle-agent-reverse' };

export function getShortcutAction(id: string): ShortcutAction | undefined {
  return SHORTCUT_SCHEMA.find((action) => action.id === id);
}

export function getCustomizableShortcutActions(): ReadonlyArray<CustomizableShortcutAction> {
  return SHORTCUT_SCHEMA.filter(
    (action): action is CustomizableShortcutAction => action.customizable,
  );
}

type ShortcutPlatform = { isDesktop: boolean; isMac: boolean };

function isShortcutAvailableOnPlatform(action: ShortcutAction, platform?: ShortcutPlatform): boolean {
  if (!('nativeMenu' in action)) return true;
  return (platform?.isDesktop ?? isDesktopShell()) && (action.nativeMenu === 'all' || !(platform?.isMac ?? isMacOS()));
}

export function isShortcutAvailable(
  action: ShortcutAction,
  overviewFeatureAvailable: boolean,
  platform?: ShortcutPlatform,
): boolean {
  if (action.id === 'open_overview' && !overviewFeatureAvailable) return false;
  return isShortcutAvailableOnPlatform(action, platform);
}

export function isSingleChordShortcut(action: ShortcutAction): boolean {
  return 'singleChord' in action || 'nativeMenu' in action;
}

export function getNativeMenuShortcutCombos(
  overrides?: Record<string, ShortcutCombo>,
): Record<string, ShortcutCombo> {
  return Object.fromEntries(SHORTCUT_SCHEMA
    .filter((action) => 'nativeMenu' in action)
    .map((action) => [action.id, getEffectiveShortcutCombo(action.id, overrides)]));
}

export function getEffectiveShortcutCombo(
  actionId: string,
  overrides?: Record<string, ShortcutCombo>,
): ShortcutCombo {
  const action = getShortcutAction(actionId);
  if (!action) return '';
  const defaultBinding = action.defaultBinding === UNASSIGNED_SHORTCUT ? '' : action.defaultBinding;
  if (!action.customizable) return defaultBinding;

  const override = overrides?.[actionId];
  if (typeof override === 'string') {
    const normalized = normalizeCombo(override);
    if (normalized === UNASSIGNED_SHORTCUT) return '';
    if (isValidShortcutCombo(normalized) && !usesMarkHandledShortcut(normalized, action)) return normalized;
  }

  return defaultBinding;
}

function usesMarkHandledShortcut(binding: ShortcutCombo, action?: ShortcutAction): boolean {
  const [leader, second] = binding.split(' ');
  const chords = second === undefined ? [leader] : [leader, second, heldSequenceChord(leader, second)];
  const mac = isMacOS();
  const native = action && ('nativeMenu' in action || action.category === 'desktop');
  return chords.some((combo) => {
    if (!combo?.endsWith('+d')) return false;
    const press = { key: 'D', code: 'KeyD', shiftKey: true, altKey: false };
    if (eventMatchesShortcut({ ...press, metaKey: mac, ctrlKey: !mac }, combo)) return true;
    if (mac && !isDesktopShell() && (eventMatchesShortcut({ ...press, metaKey: false, ctrlKey: true }, combo)
      || eventMatchesShortcut({ ...press, metaKey: true, ctrlKey: true }, combo))) return true;
    if (!native || !mac) return false;
    const modifiers = parseShortcut(combo)?.chords[0]?.modifiers;
    return Boolean(modifiers?.has('shift') && modifiers.has('super') && !modifiers.has('ctrl') && !modifiers.has('alt'));
  });
}

function deriveReverseCycleAgentShortcut(forward: ShortcutCombo): ShortcutCombo {
  const chords = parseShortcut(forward)?.chords;
  return chords?.length === 1 && chords[0].key && !chords[0].modifiers.has('shift')
    ? normalizeCombo(`shift+${forward}`)
    : '';
}

export function getReverseCycleAgentShortcut(forward: ShortcutCombo): ShortcutCombo {
  const reverse = deriveReverseCycleAgentShortcut(forward);
  return usesMarkHandledShortcut(reverse) ? '' : reverse;
}

export function getEffectiveShortcutPrefix(
  actionId: string,
  overrides?: Record<string, ShortcutCombo>,
): ShortcutCombo {
  const action = getShortcutAction(actionId);
  if (!action) return '';
  if (!action.customizable) return action.defaultBinding;

  const override = overrides?.[actionId];
  if (typeof override === 'string' && override.trim() !== '') {
    const normalized = normalizeCombo(override);
    if (normalized === UNASSIGNED_SHORTCUT) return UNASSIGNED_SHORTCUT;
    const chord = usesMarkHandledShortcut(normalized, action) ? undefined : parseShortcut(normalized)?.chords[0];
    if (chord && (chord.modifiers.size > 0 || chord.key)) return normalized;
  }

  return action.defaultBinding;
}

export function getEffectiveShortcutBinding(
  action: ShortcutAction,
  overrides?: Record<string, ShortcutCombo>,
): ShortcutCombo {
  return 'prefixStyle' in action && action.prefixStyle
    ? getEffectiveShortcutPrefix(action.id, overrides)
    : getEffectiveShortcutCombo(action.id, overrides);
}

export function shortcutMatchesRecordedCombo(
  action: ShortcutAction,
  recorded: ShortcutCombo,
  overrides?: Record<string, ShortcutCombo>,
): boolean {
  const binding = normalizeCombo(getEffectiveShortcutBinding(action, overrides));
  if (binding === recorded) return true;
  const [leader, secondChord] = binding.split(' ');
  if (secondChord) return recorded === `${leader} ${heldSequenceChord(leader, secondChord)}`;
  if (!('prefixStyle' in action && action.prefixStyle)) return false;
  const digitChord = /^(.+)\+(\d)$/.exec(recorded);
  if (digitChord?.[1] !== binding) return false;
  return action.id !== 'switch_session_tab' || digitChord[2] !== '0';
}

export function getShortcutBindingConflicts(
  actionId: ShortcutActionId,
  combo: ShortcutCombo,
  overrides?: Record<string, ShortcutCombo>,
  overviewFeatureAvailable = true,
): ShortcutBindingConflict[] {
  const conflicts: ShortcutBindingConflict[] = [];
  const action = getShortcutAction(actionId);
  if (!action) return conflicts;
  if (usesMarkHandledShortcut(normalizeCombo(combo), action)) {
    return [{ action: markHandled, kind: 'reserved' }];
  }
  if (actionId === 'cycle_agent' && usesMarkHandledShortcut(deriveReverseCycleAgentShortcut(combo))) {
    return [{ action: markHandled, kind: 'reserved', derived: 'cycle-agent-reverse' }];
  }
  for (const candidate of SHORTCUT_SCHEMA) {
    if (candidate.id === actionId || !isShortcutAvailableOnPlatform(candidate)) continue;
    const kind = getShortcutConflict(combo, getEffectiveShortcutBinding(candidate, overrides));
    if (!kind) continue;
    const hidden = !isShortcutAvailable(candidate, overviewFeatureAvailable);
    conflicts.push({ action: candidate, kind: kind === 'prefix' && hidden ? 'hidden-prefix' : kind });
  }
  return conflicts;
}
