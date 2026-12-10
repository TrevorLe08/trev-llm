import test from 'node:test';
import assert from 'node:assert/strict';
import { comboOf, comboProblem, DEFAULT_HOTKEYS } from '../../src/lib/hotkeys.ts';

const press = (key: string, code: string, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean } = {}) => ({
  key,
  code,
  ctrlKey: !!mods.ctrl,
  metaKey: !!mods.meta,
  altKey: !!mods.alt,
  shiftKey: !!mods.shift,
});

test('a key press reads as Help writes it: Ctrl, Alt, Shift, then the key; Cmd is Ctrl; a modifier alone is nothing', () => {
  assert.deepEqual(comboOf(press('O', 'KeyO', { ctrl: true, shift: true })), DEFAULT_HOTKEYS.newChat);
  assert.deepEqual(comboOf(press('k', 'KeyK', { meta: true })), DEFAULT_HOTKEYS.search);
  assert.deepEqual(comboOf(press('¡', 'Digit1', { alt: true })), DEFAULT_HOTKEYS.toChat); // Alt+1 on a Mac layout
  assert.deepEqual(comboOf(press('F5', 'F5', { ctrl: true })), ['Ctrl', 'F5']);
  assert.deepEqual(comboOf(press('/', 'Slash', { ctrl: true })), ['Ctrl', '/']);
  assert.equal(comboOf(press('Control', 'ControlLeft', { ctrl: true })), null);
});

test('a global shortcut needs Ctrl or Alt and keys no other one uses', () => {
  assert.equal(comboProblem(['Ctrl', 'J'], 'search', DEFAULT_HOTKEYS), '');
  assert.equal(comboProblem(['Ctrl', 'K'], 'search', DEFAULT_HOTKEYS), ''); // its own keys again
  assert.equal(comboProblem(['Shift', 'J'], 'search', DEFAULT_HOTKEYS), 'modifier');
  assert.equal(comboProblem(['J'], 'search', DEFAULT_HOTKEYS), 'modifier');
  assert.equal(comboProblem(['Ctrl', 'B'], 'search', DEFAULT_HOTKEYS), 'sidebar');
});
