import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_HOTKEYS, type Combo, type HotkeyId } from '@/lib/hotkeys.ts';

// The global shortcuts the user changed in Help (only those: a default that changes in a later version still reaches
// everyone who kept it), kept in this browser.
export const useHotkeyChanges = create<{ changed: Partial<Record<HotkeyId, Combo>> }>()(persist(() => ({ changed: {} }), { name: 'hotkeys' }));

export const useHotkeys = (): Record<HotkeyId, Combo> => {
  const changed = useHotkeyChanges((s) => s.changed);
  return { ...DEFAULT_HOTKEYS, ...changed };
};

export const setHotkey = (id: HotkeyId, combo: Combo | null) =>
  useHotkeyChanges.setState((s) => {
    const changed = { ...s.changed };
    if (combo) changed[id] = combo;
    else delete changed[id]; // null: back to the default
    return { changed };
  });
