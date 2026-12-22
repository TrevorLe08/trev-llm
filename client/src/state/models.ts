import { useEffect, useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { api } from '@/api/client.ts';
import { modelIconsQuery, modelPricesQuery, modelSettingsQuery, modelsQuery, presetsQuery, providersQuery, queryClient, refreshModels, reloadModels, removedModelsQuery } from '@/api/queries.ts';
import type { ModelInfo, ModelPrice, ModelSettings, Params, Preset } from '@/types.ts';
import { get, guard, set, useStore, type TestResult } from '@/state/store.ts';

// Model value meaning "let the server pick a model for each reply".
export const AUTO = 'auto';
export const setModel = (model: string) => set({ model });
export const setProvider = (providerId: string) => set({ providerId });

// ---------- model / provider hooks ----------
export function useModels() {
  const providerId = useStore((s) => s.providerId);
  const { data: providers } = useQuery(providersQuery);
  const valid = !!providers?.some((p) => p.id === providerId);
  const q = useQuery({ ...modelsQuery(providerId), enabled: valid });
  return { models: q.data ?? [], error: q.error?.message ?? null, loading: q.isFetching };
}

// Prices for what replies cost (lib/cost.ts): the ones typed in on a provider's Models tab first, then those the provider in
// use lists itself (OpenRouter). shortcut: another provider's own prices are not looked up; type them in for its old replies.
export function usePrices(): ModelPrice[] {
  const { data: typed = [] } = useQuery(modelPricesQuery);
  const providerId = useStore((s) => s.providerId);
  const { models } = useModels();
  return useMemo(() => [...typed, ...models.flatMap((m) => (m.price ? [{ providerId, model: m.id, ...m.price }] : []))], [typed, models, providerId]);
}

// Every price known for these providers: the typed ones first, then those each lists itself (OpenRouter). Only
// OpenAI-style providers are asked: listing llama.cpp's models would start its server.
export function usePriceBook(providerIds: string[]): ModelPrice[] {
  const { data: typed = [] } = useQuery(modelPricesQuery);
  const { data: providers = [] } = useQuery(providersQuery);
  const ids = providerIds.filter((id) => providers.find((p) => p.id === id)?.kind === 'openai');
  const lists = useQueries({ queries: ids.map((id) => ({ ...modelsQuery(id), retry: false })) });
  return [...typed, ...lists.flatMap((q, i) => (q.data ?? []).flatMap((m) => (m.price ? [{ providerId: ids[i], model: m.id, ...m.price }] : [])))];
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
  const valid = !!providers?.some((p) => p.id === providerId);
  const { data: models } = useQuery({ ...modelsQuery(providerId), enabled: valid });
  useEffect(() => {
    if (providers?.length && !providers.some((p) => p.id === providerId)) set({ providerId: providers[0].id });
  }, [providers, providerId]);
  useEffect(() => {
    if (!models) return;
    const chat = models.filter((m) => m.type !== 'embedding');
    const curProv = providers?.find((p) => p.id === providerId);
    const blockAuto = curProv?.category === 'paid' && !!curProv.guard && !curProv.guard.unrestricted && curProv.guard.manualOnly;
    if ((get().model !== AUTO || blockAuto) && !chat.some((m) => m.id === get().model)) set({ model: chat.find((m) => m.loaded.length)?.id ?? chat[0]?.id ?? '' });
  }, [models, providers, providerId]);
}

export const loadModels = () => refreshModels(get().providerId);
export const reloadModelsNow = () => {
  const id = get().providerId;
  return id ? guard(() => reloadModels(id)) : Promise.resolve();
};

// ---------- model settings (system prompt + params per model, '*' = defaults for every model) ----------
export async function saveModelSettings(v: ModelSettings) {
  return !!(await guard(async () => (queryClient.setQueryData(modelSettingsQuery.queryKey, await api<ModelSettings[]>('/model-settings', 'PUT', v)), true)));
}

// One-time move of what the browser used to keep (the old global prompt/params, Personalization's custom instructions)
// to the server: added to the default system prompt for every model.
export function useLegacySettings() {
  const legacy = useStore((s) => s.legacy);
  useEffect(() => {
    if (!legacy) return;
    void (async () => {
      const list = await queryClient.fetchQuery(modelSettingsQuery).catch(() => null);
      if (!list) return; // locked or offline: try again next time
      const base = list.find((x) => x.providerId === '*');
      const add = legacy.systemPrompt.trim();
      const prompt = !base?.systemPrompt.trim() ? add : !add || base.systemPrompt.includes(add) ? base.systemPrompt : `${base.systemPrompt.trimEnd()}\n\n${add}`;
      if (prompt !== base?.systemPrompt || Object.keys(legacy.params).length)
        if (!(await saveModelSettings({ providerId: '*', model: '*', systemPrompt: prompt, params: { ...legacy.params, ...base?.params } }))) return;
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
export async function toggleStar(model: string, starred: boolean, providerId = get().providerId) {
  queryClient.setQueryData(modelsQuery(providerId).queryKey, (list) => list?.map((m) => (m.id === model ? { ...m, starred } : m)));
  // the list already shows it: asking the provider for the whole list again only on failure
  if ((await guard(() => api(`/providers/${providerId}/stars`, 'PUT', { model, starred }))) === undefined) void refreshModels(providerId);
}

// The icon shown for a model (logo or emoji); null goes back to the one guessed from its name.
export async function setModelIcon(model: string, icon: string | null, providerId = get().providerId) {
  queryClient.setQueryData(modelsQuery(providerId).queryKey, (list) => list?.map((m) => (m.id === model ? { ...m, icon: icon ?? undefined } : m)));
  await guard(() => api(`/providers/${providerId}/icons`, 'PUT', { model, icon }));
  void queryClient.invalidateQueries({ queryKey: modelIconsQuery.queryKey });
  void refreshModels(providerId);
}

// Hides or shows models in the pickers (not deleting them); the provider's Models tab still lists every one.
export async function setHidden(models: string[], hidden: boolean, providerId = get().providerId) {
  const ids = new Set(models);
  queryClient.setQueryData(modelsQuery(providerId).queryKey, (list) => list?.map((m) => (ids.has(m.id) ? { ...m, hidden } : m)));
  if ((await guard(() => api(`/providers/${providerId}/hidden`, 'PUT', { models, hidden }))) === undefined) void refreshModels(providerId);
}

// Removes models from every list of this app, Auto included (the provider keeps them), or brings them back.
export async function setRemoved(models: string[], removed: boolean, providerId = get().providerId) {
  const ids = new Set(models);
  if (removed) queryClient.setQueryData(modelsQuery(providerId).queryKey, (list) => list?.filter((m) => !ids.has(m.id)));
  await guard(() => api(`/providers/${providerId}/removed`, 'PUT', { models, removed }));
  void refreshModels(providerId);
  void queryClient.invalidateQueries({ queryKey: removedModelsQuery(providerId).queryKey });
}

export const starredFirst = <T extends { starred?: boolean }>(list: T[]) => [...list].sort((a, b) => +!!b.starred - +!!a.starred);

// The models a picker offers: chat models that are not hidden (`keep`, the one already chosen, stays so it shows its name).
export const pickable = (list: ModelInfo[], keep?: string) => starredFirst(list.filter((m) => m.type !== 'embedding' && (!m.hidden || m.id === keep)));

// ---------- llama.cpp models ----------
export async function loadModel(body: { model: string }, providerId = get().providerId) {
  await guard(() => api(`/providers/${providerId}/load`, 'POST', body));
  await refreshModels(providerId);
}

export async function unloadModel(instance_id: string, providerId = get().providerId) {
  await guard(() => api(`/providers/${providerId}/unload`, 'POST', { instance_id }));
  await refreshModels(providerId);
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
