// Client-side file download helpers: prompts for a save path in the Tauri desktop app (via `pick_save_path`)
// or in Chromium browsers (via `showSaveFilePicker`), with a standard `<a download>` fallback elsewhere.

type TauriCore = { invoke: <T>(cmd: string, args?: object) => Promise<T> };
type SavePickerWindow = Window & {
  __TAURI__?: { core?: TauriCore };
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle>;
};

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.bib': 'text/plain',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

export const sanitizeName = (name: string) => name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'download';

function extPickerTypes(name: string) {
  const m = /(\.[a-z0-9]{1,10})$/i.exec(name);
  if (!m) return undefined;
  const ext = m[1].toLowerCase();
  const mime = MIME_BY_EXT[ext];
  return mime ? [{ description: ext.slice(1).toUpperCase(), accept: { [mime]: [ext] } }] : undefined;
}

function filenameFromDisposition(header: string | null): string | undefined {
  if (!header) return undefined;
  const star = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].replace(/^["']|["']$/g, ''));
    } catch {
      // fall through
    }
  }
  const plain = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\r\n]+)/i.exec(header);
  return (plain?.[1] ?? plain?.[2])?.trim();
}

function basenameFromUrl(url: string): string {
  try {
    const seg = new URL(url, window.location.href).pathname.split('/').filter(Boolean).pop();
    return seg ? decodeURIComponent(seg) : 'download';
  } catch {
    return 'download';
  }
}

function triggerDirectDownload(href: string, name?: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = name ? sanitizeName(name) : '';
  a.dataset.trevDirect = '1';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const tauriCore = () => (window as SavePickerWindow).__TAURI__?.core;

export async function downloadBlob(name: string, blob: Blob): Promise<boolean> {
  const clean = sanitizeName(name);
  const core = tauriCore();
  if (core) {
    const picked = await core.invoke<string | null>('pick_save_path', { name: clean });
    if (!picked) return false;
    const url = URL.createObjectURL(blob);
    triggerDirectDownload(url, clean);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  }
  const picker = (window as SavePickerWindow).showSaveFilePicker;
  if (picker) {
    try {
      const types = extPickerTypes(clean);
      const handle = await picker({ suggestedName: clean, ...(types ? { types } : {}) });
      const writable = await handle.createWritable();
      try {
        await writable.write(blob);
        await writable.close();
      } catch (err) {
        await writable.abort().catch(() => undefined);
        throw err;
      }
      return true;
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(blob);
  triggerDirectDownload(url, clean);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

export async function downloadUrl(url: string, suggestedName?: string): Promise<boolean> {
  const core = tauriCore();
  if (core) {
    let raw = suggestedName?.trim();
    if (!raw) {
      try {
        const head = await fetch(url, { method: 'HEAD' });
        raw = filenameFromDisposition(head.headers.get('content-disposition'));
      } catch {
        // ignore HEAD failure
      }
    }
    const clean = sanitizeName(raw || basenameFromUrl(url));
    const picked = await core.invoke<string | null>('pick_save_path', { name: clean });
    if (!picked) return false;
    triggerDirectDownload(url, clean);
    return true;
  }
  const clean = sanitizeName(suggestedName?.trim() || basenameFromUrl(url));
  const picker = (window as SavePickerWindow).showSaveFilePicker;
  if (picker) {
    try {
      const types = extPickerTypes(clean);
      const handle = await picker({ suggestedName: clean, ...(types ? { types } : {}) });
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const writable = await handle.createWritable();
      try {
        if (res.body) await res.body.pipeTo(writable);
        else {
          await writable.write(await res.blob());
          await writable.close();
        }
      } catch (err) {
        await writable.abort().catch(() => undefined);
        throw err;
      }
      return true;
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return false;
    }
  }
  triggerDirectDownload(url, clean);
  return true;
}

let installed = false;
export function installDownloadInterceptor() {
  if (installed) return;
  installed = true;
  const w = window as SavePickerWindow;
  if (!w.__TAURI__?.core && !w.showSaveFilePicker) return;
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target as Element | null;
    const a = target?.closest?.('a[download]') as HTMLAnchorElement | null;
    if (!a || a.dataset.trevDirect === '1') return;
    const href = a.getAttribute('href');
    if (!href || href.startsWith('blob:') || href.startsWith('data:')) return;
    try {
      if (new URL(a.href, window.location.href).origin !== window.location.origin) return;
    } catch {
      return;
    }
    e.preventDefault();
    const suggested = a.getAttribute('download') || a.dataset.filename || undefined;
    void downloadUrl(a.href, suggested);
  });
}
