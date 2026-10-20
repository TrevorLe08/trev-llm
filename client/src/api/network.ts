import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import type { Provider } from '@/types.ts';

// Internet status, as checked by the server (a real connection out, not just "a network adapter is up").
// Rechecked every 15 s, and right away whenever the browser reports going on- or offline.
export const networkQuery = queryOptions({
  queryKey: ['network'],
  queryFn: async () => (await api<{ online: boolean }>('/network')).online,
  refetchInterval: 15_000,
  staleTime: 0,
});

for (const e of ['online', 'offline']) window.addEventListener(e, () => void queryClient.refetchQueries({ queryKey: networkQuery.queryKey }));

// true until the first check says otherwise
export const useOnline = () => useQuery(networkQuery).data ?? true;
export const isOnline = () => queryClient.getQueryData(networkQuery.queryKey) ?? true;

// Runs on this computer, so it works without internet. 9router and other OpenAI-compatible servers are online
// services (9router itself is local but forwards to the internet).
// shortcut: an OpenAI-compatible provider counts as local only on Ollama's port 11434; add a per-provider flag if more appear.
export const isLocal = (p: Pick<Provider, 'kind' | 'base_url'> | undefined) =>
  !!p && (p.kind !== 'openai' || /:11434(\/|$)/.test(p.base_url));
