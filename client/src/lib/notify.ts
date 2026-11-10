// An agent run that ended or needs the user while this tab is in the background: a system notification (when allowed)
// and a short tone, so the user can do something else meanwhile.
export function notifyAgent(title: string, body: string) {
  if (!document.hidden) return;
  tone();
  try {
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body: body.slice(0, 200), tag: 'agent' });
  } catch {
    // a browser without notifications: the tone is enough
  }
}

// Asked when the user starts an agent task (a click, which browsers require); once answered it is not asked again.
export function askToNotify() {
  try {
    if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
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
