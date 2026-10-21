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

// Runs on this computer (Settings → Providers → "Where it runs"): works offline, and prompts never leave the machine.
export const isLocal = (p: Pick<Provider, 'location'> | undefined) => p?.location === 'local';
