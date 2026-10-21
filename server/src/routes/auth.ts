import { Router } from 'express';
import { z } from 'zod';
import { checkPassword, endSession, isUnlocked, lockEnabled, setPassword, startSession } from '../core/auth.ts';
import { HttpError } from '../core/http.ts';

export const auth = Router();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

auth.get('/', (req, res) => {
  res.json({ enabled: lockEnabled(), unlocked: isUnlocked(req) });
});

auth.post('/unlock', async (req, res) => {
  const { password } = z.object({ password: z.string().max(200) }).parse(req.body);
  if (!lockEnabled()) return void res.json({ ok: true });
  if (!checkPassword(password)) {
    await sleep(1000); // slows down guessing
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
  if (lockEnabled() && !(isUnlocked(req) && checkPassword(b.current))) {
    await sleep(1000);
    throw new HttpError(401, 'The current password is wrong');
  }
  setPassword(b.next);
  if (b.next !== null) startSession(res); // this browser stays unlocked
  res.json({ enabled: lockEnabled() });
});
