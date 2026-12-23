import { QueryClient, queryOptions } from '@tanstack/react-query';
import { api } from '@/api/client.ts';
import type {
  AgentProject,
  ConvSummary,
  ConvView,
  EmbedStatus,
  LlamaLoadConfig,
  LlamaStatus,
  SdStatus,
  McpServer,
  ModelInfo,
  ModelPrice,
  ModelSettings,
  UsageFilter,
  UsageReport,
  Notebook,
  NotebookView,
  Preset,
  Project,
  ProjectView,
  Provider,
  Skill,
  StudioOutput,
} from '@/types.ts';

// 502/503/504: the server is not up yet (restarting after a code change, or still starting), so keep asking for about a minute.
export const retryQuery = (failures: number, err: unknown) => failures < ([502, 503, 504].includes((err as { status?: number })?.status ?? 0) ? 6 : 1);

// Server data lives here (cached, shared, refetched on demand); zustand keeps only UI state and the live stream.
export const queryClient = new QueryClient({
  // networkMode 'always': every request goes to our own local server, so the browser being offline must not pause them
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: retryQuery, networkMode: 'always' }, mutations: { networkMode: 'always' } },
});

export const providersQuery = queryOptions({ queryKey: ['providers'], queryFn: () => api<Provider[]>('/providers') });

export const modelsQuery = (providerId: string) => queryOptions({ queryKey: ['models', providerId], queryFn: () => api<ModelInfo[]>(`/providers/${providerId}/models`), enabled: !!providerId, staleTime: 120_000 });

export const rolesSummaryQuery = queryOptions({ queryKey: ['roles-summary'], queryFn: () => api<{ configured: number; total: number }>('/settings/roles-summary') });

// polled while a reply runs, so an agent run that stops to wait for the user shows it (Sidebar's dot)
export const conversationsQuery = (q: string) =>
  queryOptions({ queryKey: ['conversations', q], queryFn: () => api<ConvSummary[]>(`/conversations${q ? `?q=${encodeURIComponent(q)}` : ''}`), refetchInterval: (s) => (s.state.data?.some((c) => c.active) ? 3000 : false) });

export const conversationQuery = (id: string) => queryOptions({ queryKey: ['conversation', id], queryFn: () => api<ConvView>(`/conversations/${id}`), staleTime: Infinity }); // only changes through this app

export const projectsQuery = queryOptions({ queryKey: ['projects'], queryFn: () => api<Project[]>('/projects') });
export const projectQuery = (id: string) =>
  queryOptions({
    queryKey: ['project', id],
    queryFn: () => api<ProjectView>(`/projects/${id}`),
    refetchInterval: (q) =>
      q.state.data?.files.some((f) => f.ocr?.status === 'queued' || f.ocr?.status === 'running' || f.ocr?.vision?.status === 'running') ? 3000 : false,
  });
export const agentProjectsQuery = queryOptions({ queryKey: ['agent-projects'], queryFn: () => api<AgentProject[]>('/agent-projects') });
export const refreshAgentProjects = () => queryClient.invalidateQueries({ queryKey: ['agent-projects'] });
export const notebooksQuery = queryOptions({ queryKey: ['notebooks'], queryFn: () => api<Notebook[]>('/notebooks') });
// polled while a scan is being read or summarised
export const notebookQuery = (id: string) =>
  queryOptions({
    queryKey: ['notebook', id],
    queryFn: () => api<NotebookView>(`/notebooks/${id}`),
    refetchInterval: (q) => (q.state.data?.sources.some((s) => [s.ocr?.status, s.ocr?.vision?.status, s.summary?.status].some((x) => x === 'queued' || x === 'running')) ? 3000 : false),
  });
// polled while something is being made
export const studioQuery = (id: string) =>
  queryOptions({
    queryKey: ['studio', id],
    queryFn: () => api<StudioOutput[]>(`/notebooks/${id}/studio`),
    refetchInterval: (q) => (q.state.data?.some((o) => o.status === 'running') ? 1500 : false),
  });

export const privacyQuery = queryOptions({ queryKey: ['privacy'], queryFn: () => api<{ localOnly: boolean }>('/settings/privacy') });
// polled while sources are being embedded
export const embeddingQuery = queryOptions({
  queryKey: ['embedding'],
  queryFn: () => api<EmbedStatus>('/settings/embedding'),
  refetchInterval: (q) => (q.state.data?.running ? 2000 : false),
});
export const authQuery = queryOptions({ queryKey: ['auth'], queryFn: () => api<{ enabled: boolean; unlocked: boolean }>('/auth') });

export const presetsQuery = queryOptions({ queryKey: ['presets'], queryFn: () => api<Preset[]>('/presets') });

// Listing MCP servers connects to each one, so it can be slow: keep it cached and refresh on request.
export const mcpQuery = queryOptions({ queryKey: ['mcp'], queryFn: () => api<McpServer[]>('/mcp'), staleTime: 60_000 });

export const skillsQuery = queryOptions({ queryKey: ['skills'], queryFn: async () => (await api<{ skills: Skill[] }>('/skills')).skills });
// the app's own skills not installed now; under ['skills'], so whatever refreshes the skills refreshes these too
export const suggestedSkillsQuery = queryOptions({ queryKey: ['skills', 'suggested'], queryFn: async () => (await api<{ skills: { folder: string; name: string; description: string }[] }>('/skills/suggested')).skills });

export const toolAllowQuery = queryOptions({ queryKey: ['tool-allow'], queryFn: () => api<string[]>('/tool-allow') });

export const modelSettingsQuery = queryOptions({ queryKey: ['model-settings'], queryFn: () => api<ModelSettings[]>('/model-settings') });
export const modelPricesQuery = queryOptions({ queryKey: ['model-prices'], queryFn: () => api<ModelPrice[]>('/model-prices') });
// the icons picked for models of every provider and sub provider
export const modelIconsQuery = queryOptions({ queryKey: ['model-icons'], queryFn: () => api<{ providerId: string; model: string; icon: string }[]>('/model-icons') });
export const usageQuery = (range: string, page = 0, f?: UsageFilter) =>
  queryOptions({
    queryKey: ['usage', range, page, f],
    queryFn: () => {
      const qs = new URLSearchParams({ range, page: String(page), q: f?.q ?? '' });
      for (const k of ['kind', 'provider', 'model'] as const) for (const t of f?.[k] ?? []) qs.append(k, t);
      return api<UsageReport>(`/usage?${qs}`);
    },
  });

export const llamaQuery = queryOptions({ queryKey: ['llama'], queryFn: () => api<LlamaStatus>('/llama') });
export const sdQuery = queryOptions({ queryKey: ['sd'], queryFn: () => api<SdStatus>('/sd') });
export const llamaConfigQuery = queryOptions({ queryKey: ['llama-config'], queryFn: () => api<Record<string, LlamaLoadConfig>>('/llama/config') });

export const setConversation = (v: ConvView) => queryClient.setQueryData(conversationQuery(v.conversation.id).queryKey, v);
export const refreshConversations = () => Promise.all([queryClient.invalidateQueries({ queryKey: ['conversations'] }), queryClient.invalidateQueries({ queryKey: ['board'] })]); // a generation lists its agent's chats
// Models removed from this app's lists (the provider still has them), to bring back.
export const removedModelsQuery = (providerId: string) => queryOptions({ queryKey: ['models-removed', providerId], queryFn: () => api<string[]>(`/providers/${providerId}/removed`) });
export const refreshModels = (providerId: string) => queryClient.invalidateQueries({ queryKey: ['models', providerId] });

/** Forces a live upstream refresh of a provider's model list and updates cached queries. */
export async function reloadModels(providerId: string): Promise<void> {
  const data = await api<ModelInfo[]>(`/providers/${providerId}/models?refresh=1`);
  if (Array.isArray(data)) queryClient.setQueryData(modelsQuery(providerId).queryKey, data);
  for (const tab of ['agent', 'title', 'ocr']) {
    void queryClient.invalidateQueries({ queryKey: [`${tab}-models`, providerId] });
  }
}
