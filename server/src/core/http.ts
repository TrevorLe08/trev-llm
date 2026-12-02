import type { RequestHandler } from 'express';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

// Local-only app: block DNS rebinding (Host) and other websites posting to us (Origin).
export const localOnly: RequestHandler = (req, res, next) => {
  const origin = req.headers.origin;
  if (!LOCAL.test(req.headers.host ?? '') || (origin && !LOCAL.test(origin.replace(/^https?:\/\//i, '')))) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
};

// Single-segment identifier safe to join under a data subdirectory (blocks path traversal).
export const isSafeId = (id: string) => /^[A-Za-z0-9._-]+$/.test(id) && id !== '.' && id !== '..';

// Turns upstream/network failures into a message the user can act on.
export function friendlyError(err: unknown, where: string): string {
  const e = err as { status?: number; message?: string; code?: string; cause?: { code?: string } };
  const code = e?.cause?.code ?? e?.code;
  if (code === 'ECONNREFUSED' || /ECONNREFUSED|Connection error|fetch failed/i.test(e?.message ?? ''))
    return `Could not connect to ${where}. Is it running?`;
  if (e?.status === 401 || e?.status === 403) return `${where} refused access (${e.status}). Check the API key in Settings.`;
  const msg = innermost(e?.message ?? String(err));
  if (e?.status === 503 || /UNAVAILABLE|overloaded|high demand/i.test(msg)) return `The model is busy at ${where} (503): ${msg}`;
  return msg;
}

// No credit or quota left, or the key refused: trying again (or asking for more) fails the same way until the user acts.
export const outOfCredit = (err: unknown) => {
  const status = (err as { status?: number })?.status;
  return status === 401 || status === 402 || status === 403 || /quota|RESOURCE_EXHAUSTED|billing|credit|insufficient|payment required/i.test(String((err as Error)?.message ?? err));
};
// An error that trying again a little later can get past: a timeout, a busy or rate-limited server, a dropped connection.
export const transient = (err: unknown) => {
  if (err instanceof HttpError && typeof err.extra?.code === 'string' && err.extra.code.startsWith('PAID_')) return false;
  const status = (err as { status?: number })?.status;
  return status ? status === 408 || status === 429 || status >= 500 : /connect|network|fetch failed|socket|ECONN|ETIMEDOUT/i.test(String((err as Error)?.message));
};

// Google's errors reach us through a gateway as JSON inside JSON: the innermost "message" is the one written for people.
export function innermost(text: string) {
  let msg = text;
  for (let depth = 0; depth < 4; depth++) {
    const m = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(msg);
    if (!m) break;
    try {
      msg = JSON.parse(`"${m[1]}"`) as string;
    } catch {
      break;
    }
  }
  return msg.trim();
}
