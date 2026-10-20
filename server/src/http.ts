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
  return e?.message ?? String(err);
}
