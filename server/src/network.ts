import { connect } from 'node:net';

// Public DNS servers on 443: reachable from almost any network, and no DNS lookup is needed to try them.
const PROBES = [
  { host: '1.1.1.1', port: 443 },
  { host: '8.8.8.8', port: 443 },
];

// Whether the internet is really reachable (the browser's online flag only knows a network adapter is up).
// shortcut: a captive portal (hotel Wi-Fi login page) still counts as online; check an HTTP 204 URL if that matters.
export function internetUp(probes = PROBES, timeoutMs = 2500): Promise<boolean> {
  return new Promise((resolve) => {
    let left = probes.length;
    for (const p of probes) {
      const s = connect(p);
      const done = (ok: boolean) => {
        s.destroy();
        if (ok) resolve(true);
        else if (--left === 0) resolve(false);
      };
      s.setTimeout(timeoutMs, () => done(false));
      s.once('connect', () => done(true));
      s.once('error', () => done(false));
    }
  });
}
