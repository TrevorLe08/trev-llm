import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Request, RequestHandler, Response } from 'express';
import { getSetting, setSetting } from './settings.ts';

// Optional app lock: with a password set, the API answers only a browser that unlocked it (session cookie).
// It keeps other programs and people on this computer out; it does not encrypt the data on disk.
// Sessions live in memory, so restarting the server locks the app again.
export const COOKIE = 'webgenai_session';
const sessions = new Set<string>();

export const lockEnabled = () => !!getSetting('lock_hash');

const hash = (password: string, salt: Buffer) => scryptSync(password, salt, 32);
const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export function setPassword(password: string | null) {
  const salt = randomBytes(16);
  setSetting('lock_hash', password === null ? null : `${salt.toString('hex')}:${hash(password, salt).toString('hex')}`);
  sessions.clear(); // a new or removed password ends every session
}

function parseLockHash(): { salt: Buffer; stored: Buffer } | null {
  const parts = (getSetting('lock_hash') ?? '').split(':');
  if (parts.length !== 2) return null;
  const [saltHex, storedHex] = parts;
  if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]{64}$/i.test(storedHex)) return null;
  const salt = Buffer.from(saltHex, 'hex');
  const stored = Buffer.from(storedHex, 'hex');
  return salt.length > 0 && stored.length === 32 ? { salt, stored } : null;
}

export function checkPassword(password: string) {
  const parsed = parseLockHash();
  if (!parsed) return false;
  return timingSafeEqual(hash(password, parsed.salt), parsed.stored);
}

export async function checkPasswordAsync(password: string): Promise<boolean> {
  const parsed = parseLockHash();
  if (!parsed) return false;
  const derived = await scryptAsync(password, parsed.salt, 32);
  return timingSafeEqual(derived, parsed.stored);
}

const tokenOf = (req: Request) =>
  req.headers.cookie
    ?.split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);

export const isUnlocked = (req: Request) => !lockEnabled() || sessions.has(tokenOf(req) ?? '');

export function startSession(res: Response) {
  const token = randomBytes(32).toString('hex');
  sessions.add(token);
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`);
}

// A session for the app's own headless browser (chat/video-render.ts), as its cookie; it ends with end().
export function innerSession() {
  const token = randomBytes(32).toString('hex');
  sessions.add(token);
  return { name: COOKIE, value: token, end: () => void sessions.delete(token) };
}

export function endSession(req: Request, res: Response) {
  sessions.delete(tokenOf(req) ?? '');
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
}

// Mounted on /api: everything but /api/auth needs an unlocked session once a password is set.
export const requireUnlocked: RequestHandler = (req, res, next) => {
  if (/^\/auth(\/|$)/.test(req.path) || isUnlocked(req)) return next();
  res.status(401).json({ error: 'The app is locked', locked: true });
};
