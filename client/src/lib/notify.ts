import { useStore } from '@/state/store.ts';

// An agent run that ended or needs the user while they look elsewhere (another tab, another app, minimized): a system
// notification and a short tone, so they can do something else meanwhile. Settings → Appearance turns either off.
// In the desktop app through its notification plugin (desktop/src-tauri), in a browser through the Notification API.

type Invoke = <T>(cmd: string, args?: object) => Promise<T>;
const core = (window as { __TAURI__?: { core: { invoke: Invoke } } }).__TAURI__?.core;

const told = new Set<string>(); // one notification per thing: a pending call is sent again on each of its updates

export function notifyAgent(title: string, body: string, o: { key?: string; path?: string; force?: boolean } = {}) {
  const { notify, notifySound } = useStore.getState();
  if (!o.force && (!notify || !away())) return;
  if (o.key) {
    if (told.has(o.key)) return;
    told.add(o.key);
  }
  if (notifySound) tone();
  const text = body.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (core) {
    void core.invoke('plugin:notification|notify', { options: { title, body: text } }).catch(() => {}); // an app built before the plugin: the tone is enough
    return;
  }
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const n = new Notification(title, { body: text, tag: o.key ?? 'agent' });
    n.onclick = () => {
      window.focus();
      if (o.path) void import('@/router.tsx').then(({ router }) => router.navigate(o.path!));
      n.close();
    };
  } catch {
    // a browser without notifications: the tone is enough
  }
}

const away = () => document.hidden || !document.hasFocus();

// Where notifications stand here: the desktop app's are always allowed; a browser asks once, and a "denied" can only be
// undone in the site's settings.
export function notifyPermission(): 'granted' | 'denied' | 'default' | 'unsupported' {
  if (core) return 'granted';
  return 'Notification' in window ? Notification.permission : 'unsupported';
}

// Asked when the user starts an agent task or turns notifications on (a click, which browsers require).
export async function askToNotify() {
  try {
    if (!core && useStore.getState().notify && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
  } catch {
    // not supported
  }
}

function tone() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.05;
    osc.connect(gain).connect(ctx.destination);
    osc.onended = () => void ctx.close();
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch {
    // no audio
  }
}
