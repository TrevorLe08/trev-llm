// The app's global shortcuts, which the user can change from Help → Keyboard shortcuts (state/hotkeys.ts keeps the
// changes, layout/Sidebar.tsx acts on them). A combo is written as Help draws it: ['Ctrl', 'Shift', 'O'], modifiers
// in the order Ctrl, Alt, Shift. No imports: the server reads the defaults through components/help/shortcuts.ts.

export type HotkeyId = 'search' | 'newChat' | 'toChat' | 'toAgent' | 'sidebar';
export type Combo = string[];

export const DEFAULT_HOTKEYS: Record<HotkeyId, Combo> = {
  search: ['Ctrl', 'K'],
  newChat: ['Ctrl', 'Shift', 'O'],
  toChat: ['Alt', '1'],
  toAgent: ['Alt', '2'],
  sidebar: ['Ctrl', 'B'],
};

type Key = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

// The key's name, from e.code for letters and digits: Alt with a digit types other characters on some layouts
function keyName(e: Key) {
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
  if (/^Digit\d$/.test(e.code)) return e.code.slice(5);
  if (/^F\d{1,2}$/.test(e.code)) return e.code;
  return e.key.length === 1 ? e.key.toUpperCase() : e.code;
}

// The combo a key press makes; null for a modifier pressed alone. Cmd counts as Ctrl, as Help says for macOS.
export function comboOf(e: Key): Combo | null {
  if (['Control', 'Meta', 'Alt', 'Shift', 'AltGraph'].includes(e.key)) return null;
  return [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', keyName(e)].filter(Boolean);
}

export const sameCombo = (a: Combo, b: Combo) => a.join('+') === b.join('+');

// Why a combo cannot be a global shortcut, or '' when it can. Without Ctrl or Alt it would fire while typing.
export function comboProblem(combo: Combo, id: HotkeyId, keys: Record<HotkeyId, Combo>): '' | 'modifier' | HotkeyId {
  if (!combo.includes('Ctrl') && !combo.includes('Alt')) return 'modifier';
  const other = (Object.keys(keys) as HotkeyId[]).find((k) => k !== id && sameCombo(keys[k], combo));
  return other ?? '';
}
