import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { useStore } from '@/state/store.ts';

// The agent's browser in the desktop app (desktop/src-tauri): real webviews, one per tab of each chat, laid over the
// browser view's page, which the user uses directly (at the screen's rate, sharp) and the server drives through their
// DevTools port (server agent/browser.ts). Drawn over the app, they hide what the app draws in their place: the view
// moves them away while a menu or a dialog covers it, and toasts go to the other side while one shows.

type Rect = { x: number; y: number; width: number; height: number };
const core = (window as { __TAURI__?: { core: { invoke: <T>(cmd: string, args: object) => Promise<T> } } }).__TAURI__?.core;
export const desktop = !!core;

type NativeEvent = { type: 'new' | 'close'; label: string } | { type: 'key'; key: string; code: string; ctrl: boolean; shift: boolean; alt: boolean };

let told: Promise<void> | null = null;
// Started out of sight and its port given to the server, once (an agent run's page): from then on the chats'
// browsers open in it, and this page does what the server asks for them (events) as long as the app is open. Where
// it cannot start, they stay headless, streamed as pictures.
export function nativeBrowser() {
  if (!core) return;
  told ??= core
    .invoke<number>('browser_start', {})
    .then((port) => api('/conversations/native-browser', 'POST', { port }))
    .then(() => void events())
    .catch((e: unknown) => {
      told = null; // the next agent page tries again
      toast.error(`The desktop browser could not start, so the agent's browser is streamed: ${e instanceof Error ? e.message : String(e)}`);
    });
}

// While the app is locked every ask is refused: wait for the unlock instead of asking every 2 seconds.
const unlocked = () =>
  new Promise<void>((ok) => {
    if (!useStore.getState().locked) return ok();
    const off = useStore.subscribe((s) => {
      if (!s.locked) {
        off();
        ok();
      }
    });
  });

// The server's asks, one batch after another: a tab's webview made or closed, an app shortcut pressed in a tab (the
// keys come back to the app's page, and the shortcut runs as if pressed here).
async function events() {
  for (;;) {
    let batch: NativeEvent[] = [];
    try {
      batch = await api<NativeEvent[]>('/conversations/native-browser-events');
    } catch (e) {
      if ((e as { status?: number }).status === 401 && useStore.getState().locked) await unlocked();
      else await new Promise((ok) => setTimeout(ok, 2000)); // the server restarts: ask again soon
    }
    for (const e of batch) {
      if (e.type === 'new') await core!.invoke('browser_new', { label: e.label }).catch(() => undefined);
      else if (e.type === 'close') await core!.invoke('browser_close', { label: e.label }).catch(() => undefined);
      else if (e.type === 'key') {
        await core!.invoke('browser_focus_app', {}).catch(() => undefined);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrl, shiftKey: e.shift, altKey: e.alt, cancelable: true }));
      }
    }
  }
}

export const placeBrowser = (label: string, r: Rect, shown: boolean) => void core?.invoke('browser_place', { label, x: r.x, y: r.y, width: r.width, height: r.height, shown }).catch(() => undefined);

// Whether the webview shows now, for the toasts to keep clear of it (pages/Layout.tsx).
let shownNow = false;
const listeners = new Set<() => void>();
export function setNativeShown(on: boolean) {
  if (on === shownNow) return;
  shownNow = on;
  listeners.forEach((l) => l());
}
export const useNativeShown = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => shownNow);

// What the app draws that may land on the webview's place: menus, dropdowns, popovers, dialogs and their dimming.
const OVER = '[data-radix-popper-content-wrapper], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-slot$="-overlay"]';

// Whether any of it covers `spot` now (checked once a frame at most, as the page changes).
export function useCovered(spot: RefObject<HTMLElement | null>, on: boolean) {
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (!on) return setCovered(false);
    let frame = 0;
    const check = () => {
      frame = 0;
      const r = spot.current?.getBoundingClientRect();
      if (!r) return;
      const hit = [...document.querySelectorAll(OVER)].some((e) => {
        const b = e.getBoundingClientRect();
        return b.width > 0 && b.height > 0 && b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom;
      });
      setCovered(hit);
    };
    const mo = new MutationObserver(() => (frame ||= requestAnimationFrame(check)));
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', 'style', 'hidden'] });
    check();
    return () => (mo.disconnect(), cancelAnimationFrame(frame));
  }, [on, spot]);
  return covered;
}

// What to place when the view goes from tab `before` to `now` ('': none). A shown tab sends the others out of sight by
// itself (desktop browser_place); a hidden one (the New tab page, drawn by the app) does not, so the tab before it is
// sent away too, or its page stayed over the New tab page.
export const placings = (before: string, now: string, show: boolean): [label: string, shown: boolean][] => [
  ...(before && before !== now && !show ? [[before, false] as [string, boolean]] : []),
  ...(now ? [[now, show] as [string, boolean]] : []),
];

// Keeps the tab in use (`label()`) on `spot` (moved and sized as the layout moves, each frame it changes), shown
// while `shown()`; the chat's other tabs, and every other chat's, out of sight.
export function useNativePlace(spot: RefObject<HTMLElement | null>, on: boolean, label: () => string | undefined, shown: () => boolean) {
  useEffect(() => {
    if (!on) return;
    let last = '';
    let lastLabel = '';
    let frame = 0;
    const tick = () => {
      const r = spot.current?.getBoundingClientRect();
      const l = label() ?? '';
      const show = !!r && !!l && shown();
      const rect = r ? { x: r.x, y: r.y, width: r.width, height: r.height } : { x: 0, y: 0, width: 1, height: 1 };
      const key = `${l},${rect.x},${rect.y},${rect.width},${rect.height},${show}`;
      if (key !== last) {
        last = key;
        for (const [tab, on] of placings(lastLabel, l, show)) placeBrowser(tab, rect, on);
        lastLabel = l || lastLabel;
        setNativeShown(show);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      if (lastLabel) placeBrowser(lastLabel, { x: 0, y: 0, width: 1, height: 1 }, false);
      setNativeShown(false);
    };
  }, [on, spot, label, shown]);
}
