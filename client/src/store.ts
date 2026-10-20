import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { toast } from 'sonner';
import { api, sse } from './api.ts';
import {
  conversationQuery,
  modelSettingsQuery,
  modelsQuery,
  presetsQuery,
  providersQuery,
  queryClient,
  refreshConversations,
  refreshModels,
  setConversation,
} from './queries.ts';
import { isLocal, isOnline } from './network.ts';
import type { ConvView, Effort, ModelInfo, ModelSettings, Params, Preset, Round, ToolCall } from './types.ts';

// UI state and the live stream only; anything that comes from the server is a query (see queries.ts).
interface Streaming {
  conversationId: string;
  id: string; // assistant message being written
  reasoning: string;
  rounds: Round[]; // text + tool calls per model turn; a reply without tools has one round
  model?: string; // the model Auto picked for this reply
  startedAt: number;
  phase?: { label: string; key?: string; at: number }; // what it waits on before tokens flow (loading model, upstream…)
}

export const roundsText = (rounds: Round[]) =>
  rounds
    .map((r) => r.content)
    .filter(Boolean)
    .join('\n\n');

interface State {
  showParams: boolean;
  showSidebar: boolean;
  toolsEnabled: boolean;
  shareProfile: boolean; // send profile name + bio to the model
  effort: Effort | ''; // reasoning picked in the chat box; '' = the model's settings
  sidebarWidth: number;
  paramsWidth: number;
  theme: Theme;
  dark: boolean; // what is shown: the theme, or the OS setting for 'system'
  providerId: string;
  model: string;
  // Prompt/params saved in this browser before they moved to per-model settings on the server; uploaded once, then cleared.
  legacy: { systemPrompt: string; params: Params } | null;
  profile: Profile;
  streaming: Streaming | null;
  tests: Record<string, TestResult>; // key: `${providerId}:${model}`, kept for this session only
}

// Kept in this browser only; avatar is a small data URL.
export interface Profile {
  name: string;
  avatar: string;
  email: string;
  bio: string;
}

export type TestResult = { status: 'busy' } | { status: 'ok'; ms: number; reply: string } | { status: 'error'; ms: number; error: string };

let abort: AbortController | null = null;

export type Theme = 'light' | 'dark' | 'system';
const OS_DARK = matchMedia('(prefers-color-scheme: dark)');
const resolveDark = (t: Theme) => (t === 'system' ? OS_DARK.matches : t === 'dark');

export const useStore = create<State>()(
  persist(
    (): State => ({
      showParams: true,
      showSidebar: true,
      toolsEnabled: true,
      shareProfile: true,
      effort: '',
      sidebarWidth: 256,
      paramsWidth: 320,
      theme: 'system',
      dark: OS_DARK.matches,
      providerId: 'lmstudio',
      model: '',
      legacy: null,
      profile: { name: '', avatar: '', email: '', bio: '' },
      streaming: null,
      tests: {},
    }),
    {
      name: 'web-genai',
      version: 2,
      partialize: ({ showParams, showSidebar, toolsEnabled, shareProfile, effort, sidebarWidth, paramsWidth, theme, providerId, model, legacy, profile }) =>
        ({ showParams, showSidebar, toolsEnabled, shareProfile, effort, sidebarWidth, paramsWidth, theme, providerId, model, legacy, profile }),
      // v0 kept one global system prompt + params here; keep them aside until useLegacySettings() moves them to the server.
      // Before v2 a light/dark choice was stored as `dark`.
      migrate: (old, version) => {
        const { systemPrompt = '', params = {}, dark, ...rest } = old as Record<string, unknown> & { systemPrompt?: string; params?: Params; dark?: boolean };
        const had = version === 0 && (systemPrompt.trim() || Object.keys(params).length);
        const theme = (rest.theme as Theme | undefined) ?? (dark === undefined ? 'system' : dark ? 'dark' : 'light');
        return { ...rest, theme, legacy: had ? { systemPrompt, params } : (rest.legacy ?? null) } as unknown as State;
      },
    },
  ),
);

const set = useStore.setState;
const get = useStore.getState;
set({ dark: resolveDark(get().theme) }); // localStorage is read synchronously, so the saved theme is already here

// Runs an action and shows its error as a toast instead of throwing.
async function guard<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    showError((e as Error).message);
  }
}

export const showError = (message: string) => void toast.error(message);
export const toggleParams = () => set((s) => ({ showParams: !s.showParams }));
export const saveProfile = (profile: Profile) => set({ profile });
export const toggleSidebar = () => set((s) => ({ showSidebar: !s.showSidebar }));
export const setSidebarWidth = (sidebarWidth: number) => set({ sidebarWidth });
export const setParamsWidth = (paramsWidth: number) => set({ paramsWidth });
export const setTheme = (theme: Theme) => set({ theme, dark: resolveDark(theme) });
OS_DARK.addEventListener('change', () => get().theme === 'system' && set({ dark: OS_DARK.matches }));
export const setEffort = (effort: Effort | '') => set({ effort });
export const toggleShareProfile = () => set((s) => ({ shareProfile: !s.shareProfile }));
export const toggleTools = () => set((s) => ({ toolsEnabled: !s.toolsEnabled }));
// Model value meaning "let the server pick a model for each reply".
export const AUTO = 'auto';
export const setModel = (model: string) => set({ model });
export const setProvider = (providerId: string) => set({ providerId });

// ---------- model / provider hooks ----------
export function useModels() {
  const providerId = useStore((s) => s.providerId);
  const q = useQuery(modelsQuery(providerId));
  return { models: q.data ?? [], error: q.error?.message ?? null, loading: q.isFetching };
}

export function useSelectedModel(): ModelInfo | undefined {
  const model = useStore((s) => s.model);
  return useModels().models.find((m) => m.id === model);
}

export function useCurrentProvider() {
  const providerId = useStore((s) => s.providerId);
  return useQuery(providersQuery).data?.find((p) => p.id === providerId);
}

// For event handlers that run outside render.
export const selectedModel = () => {
  const { providerId, model } = get();
  return queryClient.getQueryData(modelsQuery(providerId).queryKey)?.find((m) => m.id === model);
};
export const currentProvider = () => queryClient.getQueryData(providersQuery.queryKey)?.find((p) => p.id === get().providerId);

// Keeps providerId/model pointing at something that exists once the lists arrive.
export function useModelSync() {
  const providerId = useStore((s) => s.providerId);
  const { data: providers } = useQuery(providersQuery);
  const { data: models } = useQuery(modelsQuery(providerId));
  useEffect(() => {
    if (providers?.length && !providers.some((p) => p.id === providerId)) set({ providerId: providers[0].id });
  }, [providers, providerId]);
  useEffect(() => {
    if (!models) return;
    const chat = models.filter((m) => m.type !== 'embedding');
    if (get().model !== AUTO && !chat.some((m) => m.id === get().model)) set({ model: chat.find((m) => m.loaded.length)?.id ?? chat[0]?.id ?? '' });
  }, [models]);
}

export const loadModels = () => refreshModels(get().providerId);

// ---------- conversations ----------
// Opening a conversation restores the provider, model and settings it was last used with.
export function applyConversationSettings(v: ConvView) {
  const c = v.conversation;
  if (c.provider_id) set({ providerId: c.provider_id, ...(c.model && { model: c.model }) });
}

export async function renameConversation(id: string, title: string) {
  await guard(async () => {
    setConversation(await api<ConvView>(`/conversations/${id}`, 'PATCH', { title }));
    await refreshConversations();
  });
}

export async function deleteConversation(id: string) {
  await guard(async () => {
    await api(`/conversations/${id}`, 'DELETE');
    queryClient.removeQueries({ queryKey: conversationQuery(id).queryKey });
    await refreshConversations();
  });
}

async function stream(path: string, body: object) {
  const { providerId, model, toolsEnabled, shareProfile, profile, effort } = get();
  if (!model) return showError('No model selected');
  const p = currentProvider();
  if (!isOnline() && !isLocal(p)) return showError(`No internet connection: ${p?.name ?? 'this provider'} can't be reached. Local models (LM Studio, llama.cpp) still work.`);
  const user = shareProfile ? { name: profile.name, bio: profile.bio } : undefined; // email stays in the browser
  // the server fits it to the model that answers (Auto's pick too)
  const pick = effort && (model === AUTO || selectedModel()?.reasoning?.length) ? effort : undefined;
  await follow(path, { providerId, model, tools: toolsEnabled, user, effort: pick, ...body }); // prompt + params: the server uses the model's saved settings
}

// Re-attaches to a reply the server is still generating (after a reload, or coming back to that chat).
export async function resume(conversationId: string, messageId: string) {
  if (get().streaming) return;
  // It may have finished in between: then just load the final state.
  await follow(`/messages/${messageId}/stream`, null, () => void queryClient.invalidateQueries({ queryKey: conversationQuery(conversationId).queryKey }));
}

// Reads a reply's event stream into the store. With a body it starts the reply; without, it follows one already running.
async function follow(path: string, body: object | null, onFail: (message: string) => void = showError) {
  const ac = new AbortController();
  abort = ac;

  // Tokens arrive far faster than the screen refreshes: buffer them and apply once per frame.
  // contentAt/reasoningAt: server time of the first buffered piece of each (timers stay right when replaying)
  let buffered: { content: string; reasoning: string; contentAt?: number; reasoningAt?: number } = { content: '', reasoning: '' };
  let frame = 0;
  const flush = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    const { content, reasoning, contentAt = Date.now(), reasoningAt = Date.now() } = buffered;
    buffered = { content: '', reasoning: '' };
    if (content || reasoning)
      lastRound((r) => {
        const thinkStart = r.thinkStart ?? (reasoning ? reasoningAt : undefined);
        // thinking ends with the first answer text of the turn
        const thinkMs = r.thinkMs ?? (content && thinkStart !== undefined ? contentAt - thinkStart : undefined);
        return { ...r, content: r.content + content, reasoning: (r.reasoning ?? '') + reasoning, thinkStart, thinkMs };
      }, reasoning);
    if (content || reasoning) clearPhase(); // tokens are flowing: the thinking block / text says what happens now
  };
  // Rounds are only ever appended to or updated at the end, so this rebuilds just the last one.
  const lastRound = (fn: (r: Round) => Round, reasoning = '') =>
    set((s) =>
      s.streaming
        ? { streaming: { ...s.streaming, reasoning: s.streaming.reasoning + reasoning, rounds: [...s.streaming.rounds.slice(0, -1), fn(s.streaming.rounds.at(-1)!)] } }
        : {},
    );

  const clearPhase = () => set((s) => (s.streaming?.phase ? { streaming: { ...s.streaming, phase: undefined } } : {}));

  try {
    await sse(path, body, ac.signal, (event, data, at) => {
      if (event === 'delta') {
        if (data.content) buffered.contentAt ??= at;
        if (data.reasoning) buffered.reasoningAt ??= at;
        buffered.content += data.content ?? '';
        buffered.reasoning += data.reasoning ?? '';
        frame ||= requestAnimationFrame(flush);
        return;
      }
      flush(); // keep order: text written before a tool call shows before its card
      if (event === 'start') {
        setConversation(data);
        set({ streaming: { conversationId: data.conversation.id, id: data.messages.at(-1).id, reasoning: '', rounds: [{ content: '', calls: [] }], startedAt: at } });
        void refreshConversations(); // sidebar shows this chat as busy
      } else if (event === 'phase') {
        // progress updates of one phase (same key) keep its timer running
        set((s) => {
          if (!s.streaming) return {};
          const prev = s.streaming.phase;
          const since = data.key && prev && prev.key === data.key ? prev.at : at;
          return { streaming: { ...s.streaming, phase: { label: data.label, key: data.key, at: since } } };
        });
      } else if (event === 'tool') {
        clearPhase();
        const call = data as ToolCall;
        lastRound((r) => ({
          ...r,
          thinkMs: r.thinkMs ?? (r.thinkStart !== undefined ? at - r.thinkStart : undefined), // a tool call also ends thinking
          calls: r.calls.some((c) => c.id === call.id) ? r.calls.map((c) => (c.id === call.id ? call : c)) : [...r.calls, call],
        }));
      } else if (event === 'round') set((s) => (s.streaming ? { streaming: { ...s.streaming, rounds: [...s.streaming.rounds, { content: '', calls: [] }] } } : {}));
      else if (event === 'model') set((s) => (s.streaming ? { streaming: { ...s.streaming, model: data.model } } : {}));
      else if (event === 'error') showError(data.message);
      else if (event === 'done' && data) setConversation(data); // null: the chat was deleted meanwhile
    });
  } catch (e) {
    if (!ac.signal.aborted) onFail((e as Error).message);
  } finally {
    flush();
    // After Stop the server saves the partial reply; mirror it locally to avoid racing that save.
    const st = get().streaming;
    if (ac.signal.aborted && st)
      queryClient.setQueryData(conversationQuery(st.conversationId).queryKey, (v) =>
        v && {
          ...v,
          messages: v.messages.map((m) =>
            m.id === st.id
              ? { ...m, model: st.model ?? m.model, content: roundsText(st.rounds), reasoning: st.reasoning, steps: st.rounds.some((r) => r.calls.length) ? st.rounds : null, stats: { finishReason: 'stopped' } }
              : m,
          ),
        },
      );
    set({ streaming: null });
    abort = null;
    void refreshConversations();
    void loadModels(); // model error flags may have changed; with LM Studio, JIT loading may have changed what's loaded
  }
}

// Stop happens on the server (the reply keeps running when this page goes away); the stream then ends with `done`.
// Only if the server can't be reached is the local stream cut.
export async function stop() {
  const st = get().streaming;
  if (st) await api(`/messages/${st.id}/stop`, 'POST').catch(() => abort?.abort());
}

// Answers a pending tool call; the server is waiting on it inside the open stream.
export async function decideTool(messageId: string, callId: string, decision: 'allow' | 'always' | 'deny') {
  await guard(() => api('/tool-calls/decide', 'POST', { messageId, callId, decision }));
}

// Without a conversation, creates one first and reports its id (the caller moves the URL there).
export async function send(conversationId: string | undefined, content: string, attachmentIds: string[], onCreated?: (id: string) => void) {
  let id = conversationId;
  if (!id) {
    const v = await guard(() => api<ConvView>('/conversations', 'POST'));
    if (!v) return;
    setConversation(v);
    id = v.conversation.id;
    onCreated?.(id);
  }
  await stream(`/conversations/${id}/messages`, { content, attachmentIds });
}

export const regenerate = (messageId: string) => stream(`/messages/${messageId}/regenerate`, {});

// /compact [instructions]: the model summarizes the chat; later replies send the summary instead of the messages before it.
export const compact = (conversationId: string, instructions: string) => stream(`/conversations/${conversationId}/compact`, { instructions });

export const editAndSend = (messageId: string, content: string, attachmentIds: string[]) =>
  stream(`/messages/${messageId}/edit`, { content, attachmentIds });

export async function editInPlace(messageId: string, content: string) {
  await guard(async () => setConversation(await api<ConvView>(`/messages/${messageId}`, 'PATCH', { content })));
}

export async function deleteMessage(messageId: string) {
  await guard(async () => setConversation(await api<ConvView>(`/messages/${messageId}`, 'DELETE')));
}

export async function switchBranch(conversationId: string, messageId: string) {
  if (get().streaming) return;
  await guard(async () => setConversation(await api<ConvView>(`/conversations/${conversationId}/leaf`, 'PUT', { messageId })));
}

// ---------- model settings (system prompt + params per model, '*' = defaults for every model) ----------
export async function saveModelSettings(v: ModelSettings) {
  await guard(async () => queryClient.setQueryData(modelSettingsQuery.queryKey, await api<ModelSettings[]>('/model-settings', 'PUT', v)));
}

// One-time move of the old browser-only prompt/params to the server, as the defaults for every model (unless set there).
export function useLegacySettings() {
  const legacy = useStore((s) => s.legacy);
  useEffect(() => {
    if (!legacy) return;
    void (async () => {
      const list = await queryClient.fetchQuery(modelSettingsQuery).catch(() => null);
      if (!list) return;
      if (!list.some((x) => x.providerId === '*')) await saveModelSettings({ providerId: '*', model: '*', ...legacy });
      set({ legacy: null });
    })();
  }, [legacy]);
}

// ---------- presets ----------
const setPresets = (list: Preset[]) => queryClient.setQueryData(presetsQuery.queryKey, list);

export async function savePreset(name: string, systemPrompt: string, params: Params) {
  await guard(async () => setPresets(await api<Preset[]>('/presets', 'POST', { name, system_prompt: systemPrompt, params })));
}

export async function deletePreset(id: string) {
  await guard(async () => setPresets(await api<Preset[]>(`/presets/${id}`, 'DELETE')));
}

// Starred models are listed first and preferred by Auto.
export async function toggleStar(model: string, starred: boolean) {
  const { providerId } = get();
  queryClient.setQueryData(modelsQuery(providerId).queryKey, (list) => list?.map((m) => (m.id === model ? { ...m, starred } : m)));
  await guard(() => api(`/providers/${providerId}/stars`, 'PUT', { model, starred }));
  void refreshModels(providerId);
}

export const starredFirst = <T extends { starred?: boolean }>(list: T[]) => [...list].sort((a, b) => +!!b.starred - +!!a.starred);

// ---------- LM Studio models ----------
export async function loadModel(body: { model: string; context_length?: number; flash_attention?: boolean; offload_kv_cache_to_gpu?: boolean }) {
  await guard(() => api(`/providers/${get().providerId}/load`, 'POST', body));
  await loadModels();
}

export async function unloadModel(instance_id: string) {
  await guard(() => api(`/providers/${get().providerId}/unload`, 'POST', { instance_id }));
  await loadModels();
}

export const testKey = (providerId: string, model: string) => `${providerId}:${model}`;

// Sends a tiny real request; the result shows whether the model actually answers right now.
export async function testModel(model: string, providerId = get().providerId): Promise<TestResult> {
  const key = testKey(providerId, model);
  set((s) => ({ tests: { ...s.tests, [key]: { status: 'busy' } } }));
  type Res = { ok: boolean; ms: number; reply?: string; error?: string };
  const r = await api<Res>(`/providers/${providerId}/test-model`, 'POST', { model }).catch((e: Error): Res => ({ ok: false, ms: 0, error: e.message }));
  const result: TestResult = r.ok ? { status: 'ok', ms: r.ms, reply: r.reply ?? '' } : { status: 'error', ms: r.ms, error: r.error ?? 'Error' };
  set((s) => ({ tests: { ...s.tests, [key]: result } }));
  return result;
}

// Three at a time: fast enough for a long 9router list without flooding the router.
export async function testModels(models: string[], providerId = get().providerId) {
  const queue = [...models];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let m = queue.shift(); m; m = queue.shift()) await testModel(m, providerId);
    }),
  );
}
