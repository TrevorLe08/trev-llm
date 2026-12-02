import { Router } from 'express';
import { z } from 'zod';
import { checkPasswordAsync, endSession, isUnlocked, lockEnabled, setPassword, startSession } from '../core/auth.ts';
import { HttpError } from '../core/http.ts';

export const auth = Router();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_FAILS = 5;
const LOCK_MS = 30_000;
let failures = 0;
let lockedUntil = 0;
let authQueue: Promise<unknown> = Promise.resolve();

export function resetAuthThrottle() {
  failures = 0;
  lockedUntil = 0;
}

function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = authQueue.then(fn, fn);
  authQueue = next.catch(() => {});
  return next;
}

async function verifyOrLock(password: string): Promise<boolean> {
  return serialized(async () => {
    if (Date.now() < lockedUntil) throw new HttpError(429, 'Too many failed attempts; try again shortly');
    const ok = await checkPasswordAsync(password);
    if (ok) {
      resetAuthThrottle();
      return true;
    }
    failures++;
    if (failures >= MAX_FAILS) lockedUntil = Date.now() + LOCK_MS;
    await sleep(1000); // slows down guessing
    return false;
  });
}

auth.get('/', (req, res) => {
  res.json({ enabled: lockEnabled(), unlocked: isUnlocked(req) });
});

auth.post('/unlock', async (req, res) => {
  const { password } = z.object({ password: z.string().max(200) }).parse(req.body);
  if (!lockEnabled()) return void res.json({ ok: true });
  if (!(await verifyOrLock(password))) {
    return void res.status(401).json({ error: 'Wrong password', locked: true });
  }
  startSession(res);
  res.json({ ok: true });
});

auth.post('/lock', (req, res) => {
  endSession(req, res);
  res.json({ ok: true });
});

// Set, change or remove (next: null) the password. Changing or removing it needs the current one.
auth.put('/password', async (req, res) => {
  const b = z
    .object({ current: z.string().max(200).default(''), next: z.string().min(6, 'Use at least 6 characters').max(200).nullable() })
    .parse(req.body);
  if (lockEnabled()) {
    if (!isUnlocked(req)) throw new HttpError(401, 'The app is locked');
    if (!(await verifyOrLock(b.current))) throw new HttpError(401, 'The current password is wrong');
  }
  setPassword(b.next);
  resetAuthThrottle();
  if (b.next !== null) startSession(res); // this browser stays unlocked
  res.json({ enabled: lockEnabled() });
});
