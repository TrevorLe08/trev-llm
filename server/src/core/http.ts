export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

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
