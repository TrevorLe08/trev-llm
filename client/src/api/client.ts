import { useStore } from '@/state/store.ts';

// The server refuses everything but /auth while the app lock is on: show the lock screen.
export const noteLocked = (status: number, data: { locked?: boolean }) => status === 401 && data.locked && useStore.setState({ locked: true });

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    method,
    headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: isForm ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    noteLocked(res.status, data);
    throw Object.assign(new Error(data.error ?? `Error ${res.status}`), { status: res.status, code: data.code, data });
  }
  return data as T;
}

// A form upload that says how many bytes of it have been sent (fetch cannot), for big files.
export function upload<T>(path: string, form: FormData, onSent: (bytes: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api${path}`);
    xhr.upload.onprogress = (e) => onSent(e.loaded);
    xhr.onload = () => {
      let data: { error?: string; locked?: boolean } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // not JSON: the status says it
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data as T);
      noteLocked(xhr.status, data);
      reject(new Error(data.error ?? `Error ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('The upload was cut off'));
    xhr.send(form);
  });
}

// Request answered with Server-Sent Events: POST with a body, GET without (EventSource can't POST).
// `at`: when the server sent the event (its `id`), so replayed events keep their real times.
export async function sse(path: string, body: unknown, signal: AbortSignal, on: (event: string, data: any, at: number) => void | Promise<void>) {
  const res = await fetch(`/api${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    noteLocked(res.status, data);
    throw Object.assign(new Error(data.error ?? `Error ${res.status}`), { status: res.status, code: data.code, data });
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buf += value ?? '';
      if (!done && buf.endsWith('\r')) continue; // its \n may be in the next piece
      buf = buf.replace(/\r\n?/g, '\n');
      const blocks = buf.split('\n\n');
      buf = done ? '' : blocks.pop()!; // at the end, a last event without its blank line still counts
      for (const block of blocks) {
        const { event, data, id } = sseFields(block);
        if (!event || !data) continue;
        let parsed: unknown;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue; // a broken event is dropped, not the whole reply
        }
        await on(event, parsed, id || Date.now()); // a handler may hold the stream back (state/chat.ts lets text out smoothly)
      }
      if (done) return;
    }
  } finally {
    reader.cancel().catch(() => {}); // a handler that threw, or Stop: the connection is let go
  }
}

// One event's fields, as the SSE standard reads them: `data:` lines joined, the space after the colon optional.
function sseFields(block: string) {
  let event = '';
  let id = 0;
  const data: string[] = [];
  for (const line of block.split('\n')) {
    const colon = line.indexOf(':');
    if (colon === 0) continue; // a comment
    const name = colon < 0 ? line : line.slice(0, colon);
    const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (name === 'event') event = value;
    else if (name === 'data') data.push(value);
    else if (name === 'id' && /^\d+$/.test(value)) id = Number(value);
  }
  return { event, data: data.join('\n'), id };
}
