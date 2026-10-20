// Remembers the last error each model answered with, so the UI can show it and Auto can skip that model.
// Cleared by the model's next successful reply or test; in memory only (a server restart forgets).
export interface ModelError {
  at: number;
  status?: number;
  label: string; // short, shown on the model's badge
  message: string;
}

const QUOTA = /quota|rate.?limit|too many requests|resource.?exhausted|insufficient.?(credit|balance|funds|quota)|out of credits|billing/i;
const CONTEXT = /context.?(length|window)|too many tokens|maximum context|prompt is too long|token limit/i;

// What the model's answer means, or null when it says nothing about the model itself
// (server unreachable, timeout, Stop, or a prompt too long for it).
export function classify(err: unknown): { status?: number; label: string } | null {
  const e = err as { status?: unknown; message?: string } | null;
  const status = typeof e?.status === 'number' ? e.status : undefined;
  const msg = e?.message ?? '';
  if (status === 429 || status === 402 || QUOTA.test(msg)) return { status, label: 'out of quota' };
  if (CONTEXT.test(msg)) return null;
  if (status === 401 || status === 403) return { status, label: `refused (${status})` };
  if (status === 404) return { status, label: 'model not found (404)' };
  if (status && status >= 500) return { status, label: `server error (${status})` };
  if (status) return { status, label: `HTTP ${status}` };
  return null;
}

const errors = new Map<string, ModelError>();
const key = (providerId: string, model: string) => `${providerId}:${model}`;

// Records `err` against the model when it is the model's fault; returns what was recorded.
export function noteModelError(providerId: string, model: string, err: unknown): ModelError | null {
  const c = classify(err);
  if (!c) return null;
  const e = { at: Date.now(), ...c, message: (err as Error)?.message ?? String(err) };
  errors.set(key(providerId, model), e);
  return e;
}

export const clearModelError = (providerId: string, model: string) => errors.delete(key(providerId, model));
export const modelError = (providerId: string, model: string) => errors.get(key(providerId, model));
