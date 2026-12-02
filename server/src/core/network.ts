import { connect } from 'node:net';

// Public DNS servers on 443: reachable from almost any network, and no DNS lookup is needed to try them.
const PROBES = [
  { host: '1.1.1.1', port: 443 },
  { host: '8.8.8.8', port: 443 },
];

// Whether the internet is really reachable (the browser's online flag only knows a network adapter is up).
// shortcut: a captive portal (hotel Wi-Fi login page) still counts as online; check an HTTP 204 URL if that matters.
export function internetUp(probes = PROBES, timeoutMs = 2500): Promise<boolean> {
  if (!probes.length) return Promise.resolve(false);
  return new Promise((resolve) => {
    let left = probes.length;
    let answered = false;
    const sockets = probes.map((p) => {
      const s = connect(p);
      let settled = false; // timeout, error and connect may each fire: count this probe once
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        s.destroy();
        if (answered) return;
        if (ok) {
          answered = true;
          for (const o of sockets) o.destroy(); // one answer is enough: stop the others
          resolve(true);
        } else if (--left === 0) {
          answered = true;
          resolve(false);
        }
      };
      s.setTimeout(timeoutMs, () => done(false));
      s.once('connect', () => done(true));
      s.once('error', () => done(false));
      return s;
    });
  });
}
