import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { showError } from '@/state/store.ts';

// How agent commands are judged (server models/decision.ts): built-in rules, and the Decision model for unclear ones.
export type CommandChecks = { autoSafe: boolean; askModel: boolean };
export const commandChecksQuery = { queryKey: ['settings', 'agent-approval'], queryFn: () => api<CommandChecks>('/settings/agent-approval') };

// Whether the app's heavy tools go to the model as a name and a line until it needs them (server tools/index.ts deferTools).
export const toolLoadingQuery = { queryKey: ['settings', 'tool-loading'], queryFn: () => api<{ lazy: boolean }>('/settings/tool-loading') };
export const setToolLoading = (lazy: boolean) =>
  api<{ lazy: boolean }>('/settings/tool-loading', 'PUT', { lazy }).then(
    (r) => queryClient.setQueryData(toolLoadingQuery.queryKey, r),
    (e: Error) => showError(e.message),
  );

export async function setCommandChecks(next: Partial<CommandChecks>) {
  const { queryKey } = commandChecksQuery;
  const before = queryClient.getQueryData<CommandChecks>(queryKey);
  if (before) queryClient.setQueryData(queryKey, { ...before, ...next });
  try {
    queryClient.setQueryData(queryKey, await api<CommandChecks>('/settings/agent-approval', 'PUT', next));
  } catch (e) {
    queryClient.setQueryData(queryKey, before);
    showError((e as Error).message);
  }
}
