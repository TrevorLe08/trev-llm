import { useEffect, useState } from 'react';
import { api } from '@/api/client.ts';
import { llamaConfigQuery, llamaQuery, queryClient, refreshModels } from '@/api/queries.ts';
import { showError } from '@/state/store.ts';
import type { LlamaLoadConfig, LlamaSettings, LlamaStatus } from '@/types.ts';

export const LLAMA = 'llamacpp'; // id of the provider this app runs

export async function saveLlamaSettings(s: LlamaSettings) {
  try {
    queryClient.setQueryData(llamaQuery.queryKey, await api<LlamaStatus>('/llama/settings', 'PUT', s));
    void refreshModels(LLAMA);
    return true;
  } catch (e) {
    showError((e as Error).message);
    return false;
  }
}

export async function saveLoadConfig(model: string, config: LlamaLoadConfig) {
  try {
    queryClient.setQueryData(llamaConfigQuery.queryKey, await api<Record<string, LlamaLoadConfig>>('/llama/config', 'PUT', { model, config }));
    void refreshModels(LLAMA);
    return true;
  } catch (e) {
    showError((e as Error).message);
    return false;
  }
}

// Load progress per model (0..100) from the router's events while the provider's Models tab / top bar shows llama.cpp;
// the model list is refreshed whenever a model finishes loading, unloads, or a download ends.
export function useLlamaProgress(active: boolean) {
  const [progress, setProgress] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!active) return;
    const es = new EventSource('/api/llama/events');
    es.onmessage = (m) => {
      type Ev = { model?: string; event?: string; data?: { status?: string; progress?: { value?: number } } };
      let e: Ev;
      try {
        e = JSON.parse(m.data);
      } catch {
        return;
      }
      const model = e.model ?? '';
      const v = e.data?.progress?.value;
      if (typeof v === 'number') setProgress((p) => ({ ...p, [model]: Math.round(v * 100) }));
      else if (e.event === 'download_progress' && e.data) {
        // download events: { "<file url>": { done, total } } per file being fetched
        const files = Object.values(e.data as Record<string, { done?: number; total?: number }>).filter((f) => typeof f?.total === 'number');
        const done = files.reduce((n, f) => n + (f.done ?? 0), 0);
        const total = files.reduce((n, f) => n + (f.total ?? 0), 0);
        if (total) setProgress((p) => ({ ...p, [model]: Math.round((done / total) * 100) }));
      }
      const settled = ['loaded', 'unloaded', 'sleeping'].includes(e.data?.status ?? '') || /remove|reload|finished|failed/.test(e.event ?? '');
      if (e.data?.status === 'loading' && v === undefined) void refreshModels(LLAMA);
      if (settled) {
        setProgress(({ [model]: _, ...rest }) => rest);
        void refreshModels(LLAMA);
      }
    };
    return () => es.close();
  }, [active]);
  return progress;
}
