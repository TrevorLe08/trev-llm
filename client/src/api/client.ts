import { useStore } from '@/state/store.ts';

// The server refuses everything but /auth while the app lock is on: show the lock screen.
const noteLocked = (status: number, data: { locked?: boolean }) => status === 401 && data.locked && useStore.setState({ locked: true });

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
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += value;
    for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      const id = Number(/^id: (\d+)$/m.exec(block)?.[1]);
      if (event && data) await on(event, JSON.parse(data), id || Date.now()); // a handler may hold the stream back (state/chat.ts lets text out smoothly)
    }
  }
}
