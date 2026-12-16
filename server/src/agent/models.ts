import { all, type ConversationRow, type ProviderRow } from '../core/db.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { assertMayUse, mayUseHelper } from '../chat/privacy.ts';
import { guardOf } from '../chat/paid-guard.ts';
import { ModelChoice, asSaved, choiceProvider, resolveChoice } from '../models/endpoint.ts';
import { canStopThinking, isEmbeddingModel } from '../models/gguf.ts';
import { scanModels } from '../models/llama.ts';
import { listModelsWithState, type ModelInfo } from '../models/providers.ts';

// Global models picked on Models → Agent for planning rounds, subagents, and browser testing.
export const AgentModelChoice = ModelChoice;
export type AgentModelChoice = ModelChoice;
export const PLAN_EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type PlanEffort = (typeof PLAN_EFFORTS)[number];

function readChoice(key: string): AgentModelChoice | null {
  try {
    return resolveChoice(AgentModelChoice.parse(JSON.parse(getSetting(key) ?? 'null')));
  } catch {
    return null;
  }
}

export const planChoice = () => readChoice('agent_plan');
export const setPlanChoice = (c: AgentModelChoice | null) => setSetting('agent_plan', c && JSON.stringify(asSaved(c)));

export function planEffortChoice(): PlanEffort | null {
  const raw = getSetting('agent_plan_effort');
  return raw && (PLAN_EFFORTS as readonly string[]).includes(raw) ? (raw as PlanEffort) : null;
}
export const setPlanEffortChoice = (e: PlanEffort | null) => setSetting('agent_plan_effort', e);

export const subChoice = () => readChoice('agent_sub');
export const setSubChoice = (c: AgentModelChoice | null) => setSetting('agent_sub', c && JSON.stringify(asSaved(c)));

export const browserChoice = () => readChoice('agent_browser');
export const setBrowserChoice = (c: AgentModelChoice | null) => setSetting('agent_browser', c && JSON.stringify(asSaved(c)));

// More subagent models besides that one: the run's agent picks one of them all per job (sub_agent's `model`)
export function subMoreChoices(): AgentModelChoice[] {
  try {
    const list = JSON.parse(getSetting('agent_sub_more') ?? '[]') as unknown[];
    return list.flatMap((x) => {
      const c = AgentModelChoice.safeParse(x);
      const r = c.success ? resolveChoice(c.data) : null;
      return r ? [r] : [];
    });
  } catch {
    return [];
  }
}
export const setSubMoreChoices = (list: AgentModelChoice[]) => setSetting('agent_sub_more', list.length ? JSON.stringify(list.map(asSaved)) : null);

// Resolves a global Agent model choice against current providers and local-only policy; falls back cleanly to null if unavailable.
export function resolveAgentModel(choice: AgentModelChoice | null, conv?: ConversationRow): { provider: ProviderRow; model: string } | null {
  if (!choice) return null;
  try {
    const provider = choiceProvider(choice);
    assertMayUse(provider, conv);
    if (!mayUseHelper(provider, conv)) return null;
    return { provider, model: choice.model };
  } catch {
    return null;
  }
}

const normModel = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
const baseId = (id: string) => id.split('/').pop() ?? id;
const pickMatch = (hits: ModelInfo[], preferredIds: string[] = []) => {
  const pref = new Set(preferredIds.map((x) => x.toLowerCase()));
  return (
    [...hits].sort(
      (a, b) =>
        +!pref.has(a.id.toLowerCase()) - +!pref.has(b.id.toLowerCase()) ||
        +!!a.hidden - +!!b.hidden ||
        +!!b.starred - +!!a.starred ||
        baseId(a.id).length - baseId(b.id).length,
    )[0] ?? null
  );
};

// Finds the closest model in `models` for a user-requested name or id (exact id, base id/display name, normalized, then all words).
// When `query` includes a vendor/provider prefix (`prefix/name`) and has no exact match, only models with that same prefix are considered.
export function matchModelInfo(query: string, models: ModelInfo[], preferredIds: string[] = []): ModelInfo | null {
  const q = query.trim().toLowerCase();
  if (!q || !models.length) return null;
  const exact = models.find((m) => m.id.toLowerCase() === q);
  if (exact) return exact;
  const slash = q.indexOf('/');
  const reqPrefix = slash >= 0 ? q.slice(0, slash) : '';
  const pool = reqPrefix
    ? models.filter((m) => {
        const idx = m.id.indexOf('/');
        return idx >= 0 && m.id.slice(0, idx).toLowerCase() === reqPrefix;
      })
    : models;
  if (!pool.length) return null;
  const byBaseOrName = pickMatch(
    pool.filter((m) => baseId(m.id).toLowerCase() === q || m.name?.toLowerCase() === q),
    preferredIds,
  );
  if (byBaseOrName) return byBaseOrName;
  const nq = normModel(q);
  if (!nq) return null;
  const byNorm = pickMatch(
    pool.filter((m) => normModel(baseId(m.id)) === nq || normModel(m.name ?? '') === nq),
    preferredIds,
  );
  if (byNorm) return byNorm;
  const tokens = nq.split(/\s+/).filter(Boolean);
  return pickMatch(
    pool.filter((m) => {
      const hay = `${normModel(m.id)} ${normModel(m.name ?? '')}`;
      return tokens.every((t) => hay.includes(t));
    }),
    preferredIds,
  );
}

// Lists models for a provider without starting llama-server (listing llamacpp via routerApi spawns llama-server.exe).
async function modelsForSubLookup(p: ProviderRow): Promise<ModelInfo[]> {
  if (p.kind === 'llamacpp') {
    return scanModels()
      .filter((m) => !isEmbeddingModel(m.path))
      .map((m) => ({
        id: m.id,
        loaded: [],
        reasoning: canStopThinking(m.path) ? ['none'] : undefined,
      }));
  }
  return listModelsWithState(p).catch(() => []);
}

// Resolves a specific model requested for a sub_agent call: checks the active provider first, then all allowed providers.
export async function resolveRequestedSubModel(
  requested: string,
  currentProvider: ProviderRow,
  currentInfos: ModelInfo[] | undefined,
  conv?: ConversationRow,
  opts?: { currentModel?: string; subTarget?: { provider: ProviderRow; model: string } | null },
): Promise<{ provider: ProviderRow; model: string; info?: ModelInfo } | { error: string }> {
  const allowedUnderManualOnly = (p: ProviderRow, modelId: string) => {
    const g = guardOf(p);
    if (!g || g.unrestricted || !g.manualOnly) return true;
    if (opts?.currentModel && p.id === currentProvider.id && modelId === opts.currentModel) return true;
    if (opts?.subTarget && p.id === opts.subTarget.provider.id && modelId === opts.subTarget.model) return true;
    return false;
  };
  const manualOnlyError = (p: ProviderRow) =>
    `Model switching on Paid provider "${p.name}" is disabled while "Manual pick only" is on. Omit "model" to use the active model, or turn off "Manual pick only" in Settings → Providers.`;

  const preferred = [opts?.subTarget?.model, opts?.currentModel].filter((x): x is string => !!x);
  const currentList = currentInfos?.length ? currentInfos : await modelsForSubLookup(currentProvider);
  const currentHit = matchModelInfo(requested, currentList, preferred);
  if (currentHit) {
    try {
      assertMayUse(currentProvider, conv);
      if (!allowedUnderManualOnly(currentProvider, currentHit.id)) return { error: manualOnlyError(currentProvider) };
      return { provider: currentProvider, model: currentHit.id, info: currentHit };
    } catch (err) {
      return { error: (err as Error).message };
    }
  }

  let blocked = false;
  const allowed: ProviderRow[] = [];
  for (const p of all<ProviderRow>('SELECT * FROM providers WHERE id != ?', currentProvider.id)) {
    const g = guardOf(p);
    if (g && !g.unrestricted && g.manualOnly && opts?.subTarget?.provider.id !== p.id) continue;
    try {
      assertMayUse(p, conv);
      allowed.push(p);
    } catch {
      blocked = true;
    }
  }

  const others = await Promise.all(allowed.map(async (p) => ({ p, list: await modelsForSubLookup(p) })));
  for (const { p, list } of others) {
    const hit = matchModelInfo(requested, list, preferred);
    if (hit && allowedUnderManualOnly(p, hit.id)) return { provider: p, model: hit.id, info: hit };
  }

  if (!currentList.length && others.every((o) => !o.list.length)) {
    try {
      assertMayUse(currentProvider, conv);
      if (!allowedUnderManualOnly(currentProvider, requested)) return { error: manualOnlyError(currentProvider) };
      return { provider: currentProvider, model: requested };
    } catch (err) {
      return { error: (err as Error).message };
    }
  }

  return {
    error: `Model "${requested}" was not found in your enabled providers${blocked ? ' (cloud providers are disabled in local-only mode)' : ''}. Check the model name or omit "model" to use the main run model.`,
  };
}
