import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client.ts';
import { notebookQuery, privacyQuery, projectQuery, projectsQuery, queryClient } from '@/api/queries.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import { useCurrentProvider } from '@/state/models.ts';
import { get, setSkipCloudFileConfirm, showError, useStore } from '@/state/store.ts';
import type { Provider } from '@/types.ts';

// Ends this browser's session and drops everything loaded, so nothing stays readable behind the lock screen.
export async function lockApp() {
  try {
    await api('/auth/lock', 'POST');
  } catch (e) {
    return showError((e as Error).message);
  }
  queryClient.clear();
  useStore.setState({ locked: true });
}

export async function unlockApp(password: string) {
  await api('/auth/unlock', 'POST', { password });
  useStore.setState({ locked: false });
  await queryClient.invalidateQueries();
}

// Why a cloud provider may not be used here, or null. The server enforces the same rules (chat/privacy.ts);
// this only lets the UI say so before sending.
export function useCloudBlock(projectId?: string | null) {
  const localOnly = useQuery(privacyQuery).data?.localOnly ?? false;
  const project = useQuery(projectsQuery).data?.find((p) => p.id === projectId);
  return localOnly ? 'Local only mode is on (Settings → Privacy)' : project?.local_only ? `Trev "${project.name}" is local only` : null;
}

// Where the next message goes: the current provider, whether it is a cloud one, and what blocks it.
export function useDestination(projectId?: string | null) {
  const provider = useCurrentProvider();
  const rule = useCloudBlock(projectId);
  const cloud = provider?.location === 'cloud';
  return { provider, cloud, blocked: cloud ? rule : null };
}

// Asked before a message that looks like it holds a password, API key or private key goes to a cloud model: a key's
// shape, or a decision model on this computer that says so (server models/decision.ts). A failed check never blocks.
export async function confirmSecretSend(provider: Provider | undefined, text: string) {
  if (provider?.location !== 'cloud' || !text.trim()) return true;
  const r = await api<{ found: 'pattern' | 'model' | null }>('/settings/decision/secret', 'POST', { text }).catch(() => ({ found: null }));
  if (!r.found) return true;
  const ok = await ask({
    title: `Send what looks like a secret to ${provider.name}?`,
    description: `${r.found === 'pattern' ? 'This message holds what looks like a password, API key or private key' : 'The decision model on this computer thinks this message holds a password, key or other secret'}. ${provider.name} is a cloud provider, so it would leave this computer. Remove it, or use a local model, unless you mean to share it.`,
    confirm: 'Send anyway',
    destructive: true,
  });
  return ok !== null;
}

// Asked before files first go to a cloud model: attached ones, or a project's files when a chat in it starts.
// Resolves false when the user cancels.
export async function confirmCloudSend(provider: Provider | undefined, files: number, projectId?: string, notebookId?: string) {
  if (provider?.location !== 'cloud' || get().skipCloudFileConfirm) return true;
  const projectFiles = projectId ? (queryClient.getQueryData(projectQuery(projectId).queryKey)?.files.length ?? 0) : 0;
  const sources = notebookId ? (queryClient.getQueryData(notebookQuery(notebookId).queryKey)?.sources.filter((s) => s.selected).length ?? 0) : 0;
  if (!files && !projectFiles && !sources) return true;
  const what = [
    files && `${files} attached file${files > 1 ? 's' : ''}`,
    projectFiles && `this Trev's ${projectFiles} file${projectFiles > 1 ? 's' : ''} (the AI may read any of them)`,
    sources && `this notebook's ${sources} selected source${sources > 1 ? 's' : ''}`,
  ]
    .filter(Boolean)
    .join(' and ');
  let dontAsk = false;
  const ok = await ask({
    title: `Send files to ${provider.name}?`,
    description: `${provider.name} is a cloud provider: ${what} will leave this computer. Use a local model for anything sensitive.`,
    confirm: 'Send',
    checkbox: "Don't ask again",
    onCheck: (v) => {
      dontAsk = v;
    },
  });
  if (ok !== null && dontAsk) setSkipCloudFileConfirm(true);
  return ok !== null;
}

// Asked before a Paid API request exceeding the provider's largePromptThreshold is sent.
export async function confirmLargePaidPrompt(provider: Provider | undefined, estimatedTokens: number) {
  if (!provider || provider.category !== 'paid' || !provider.guard || provider.guard.unrestricted || !provider.guard.largePromptThreshold) return true;
  if (estimatedTokens <= provider.guard.largePromptThreshold) return true;
  const ok = await ask({
    title: `Send ~${Math.round(estimatedTokens).toLocaleString()} tokens to ${provider.name}?`,
    description: `This Paid API request exceeds your ${provider.guard.largePromptThreshold.toLocaleString()}-token confirmation threshold. Continue sending, or adjust thresholds in Settings → Providers.`,
    confirm: 'Send anyway',
    destructive: true,
  });
  return ok !== null;
}
