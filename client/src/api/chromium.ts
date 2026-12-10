import { useEffect } from 'react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import { showError } from '@/state/store.ts';

// The app's own Chromium (server chat/chromium.ts): slides, videos and the agent's browser run in it. It is downloaded
// only when the user says so: a feature that needs it while it is missing is refused, and the server says which one
// (`wanted`) on /settings/chromium/events, so the app asks here; Settings → Storage has the same button.
export type Chromium =
  | { status: 'missing'; build: string; wanted?: string }
  | { status: 'ready'; build: string; path: string }
  | { status: 'downloading'; build: string; done: number; total: number }
  | { status: 'error'; build: string; error: string; wanted?: string };

export const chromiumQuery = { queryKey: ['storage', 'chromium'], queryFn: () => api<Chromium>('/settings/chromium') };

export async function downloadChromium() {
  try {
    queryClient.setQueryData(chromiumQuery.queryKey, await api<Chromium>('/settings/chromium', 'POST'));
  } catch (e) {
    showError((e as Error).message);
  }
}

const NOT_NOW_MS = 10 * 60_000; // after "Not now", an agent trying again and again does not ask again for a while
let notNowUntil = 0;
let asking = false;

// Mounted once (Layout): listens while the browser is not there yet, asks when a feature needs it, shows the download.
export function useChromiumPrompt(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const es = new EventSource('/api/settings/chromium/events');
    let first = true; // the state as it was when the page opened: an old `wanted` is not asked about again
    es.onmessage = (m) => {
      let c: Chromium;
      try {
        c = JSON.parse(m.data);
      } catch {
        return;
      }
      queryClient.setQueryData(chromiumQuery.queryKey, c);
      const wasFirst = first;
      first = false;
      if (c.status === 'downloading') {
        const pct = c.total ? Math.floor((c.done / c.total) * 100) : 0;
        toast.loading(`Downloading the app's browser… ${pct}%`, { id: 'chromium', description: c.total ? `${Math.round(c.done / 1024 ** 2)} of ${Math.round(c.total / 1024 ** 2)} MB` : undefined });
      } else if (c.status === 'ready') {
        if (!wasFirst) toast.success("The app's browser is ready: try again what needed it.", { id: 'chromium', description: undefined });
        es.close(); // nothing more to hear this session
      } else if (c.status === 'error' && !c.wanted) {
        toast.error(`The app's browser could not be downloaded: ${c.error}`, { id: 'chromium', description: 'Try again in Settings → Storage.' });
      } else if (c.wanted && !wasFirst && !asking && Date.now() > notNowUntil) {
        asking = true;
        void ask({
          title: "Download the app's browser?",
          description: `${c.wanted} needs a browser of the app's own: Chromium ${c.build}, about 200 MB to download (450 MB on disk, in the data folder). The Edge or Chrome on this computer is never used. Once it is there, try again.`,
          confirm: 'Download (200 MB)',
        }).then((yes) => {
          asking = false;
          if (yes === null) notNowUntil = Date.now() + NOT_NOW_MS;
          else void downloadChromium();
        });
      }
    };
    return () => es.close();
  }, [on]);
}
