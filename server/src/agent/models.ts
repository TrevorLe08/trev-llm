import { all, type ConversationRow, type ProviderRow } from '../core/db.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { assertMayUse } from '../chat/privacy.ts';
import { ModelChoice, asSaved, choiceProvider, resolveChoice } from '../models/endpoint.ts';
import { canStopThinking, isEmbeddingModel } from '../models/gguf.ts';
import { scanModels } from '../models/llama.ts';
import { listModelsWithState, type ModelInfo } from '../models/providers.ts';

// Global models picked on Models → Agent for planning rounds and read-only subagents.
export const AgentModelChoice = ModelChoice;
export type AgentModelChoice = ModelChoice;

function readChoice(key: string): AgentModelChoice | null {
  try {
    return resolveChoice(AgentModelChoice.parse(JSON.parse(getSetting(key) ?? 'null')));
  } catch {
    return null;
  }
}

export const planChoice = () => readChoice('agent_plan');
export const setPlanChoice = (c: AgentModelChoice | null) => setSetting('agent_plan', c && JSON.stringify(asSaved(c)));

export const subChoice = () => readChoice('agent_sub');
export const setSubChoice = (c: AgentModelChoice | null) => setSetting('agent_sub', c && JSON.stringify(asSaved(c)));

// Resolves a global Agent model choice against current providers and local-only policy; falls back cleanly to null if unavailable.
export function resolveAgentModel(choice: AgentModelChoice | null, conv?: ConversationRow): { provider: ProviderRow; model: string } | null {
  if (!choice) return null;
  try {
    const provider = choiceProvider(choice);
    assertMayUse(provider, conv);
    return { provider, model: choice.model };
  } catch {
    return null;
  }
}

const normModel = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
const baseId = (id: string) => id.split('/').pop() ?? id;
const pickMatch = (hits: ModelInfo[]) =>
  [...hits].sort((a, b) => +!!a.hidden - +!!b.hidden || +!!b.starred - +!!a.starred || baseId(a.id).length - baseId(b.id).length)[0] ?? null;

// Finds the closest model in `models` for a user-requested name or id (exact id, base id/display name, normalized, then all words).
export function matchModelInfo(query: string, models: ModelInfo[]): ModelInfo | null {
  const q = query.trim().toLowerCase();
  if (!q || !models.length) return null;
  const exact = models.find((m) => m.id.toLowerCase() === q);
  if (exact) return exact;
  const byBaseOrName = pickMatch(models.filter((m) => baseId(m.id).toLowerCase() === q || m.name?.toLowerCase() === q));
  if (byBaseOrName) return byBaseOrName;
  const nq = normModel(q);
  if (!nq) return null;
  const byNorm = pickMatch(models.filter((m) => normModel(baseId(m.id)) === nq || normModel(m.name ?? '') === nq));
  if (byNorm) return byNorm;
  const tokens = nq.split(/\s+/).filter(Boolean);
  return pickMatch(
    models.filter((m) => {
      const hay = `${normModel(m.id)} ${normModel(m.name ?? '')}`;
      return tokens.every((t) => hay.includes(t));
    }),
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
): Promise<{ provider: ProviderRow; model: string; info?: ModelInfo } | { error: string }> {
  const currentList = currentInfos?.length ? currentInfos : await modelsForSubLookup(currentProvider);
  const currentHit = matchModelInfo(requested, currentList);
  if (currentHit) {
    try {
      assertMayUse(currentProvider, conv);
      return { provider: currentProvider, model: currentHit.id, info: currentHit };
    } catch (err) {
      return { error: (err as Error).message };
    }
  }

  let blocked = false;
  const allowed: ProviderRow[] = [];
  for (const p of all<ProviderRow>('SELECT * FROM providers WHERE id != ?', currentProvider.id)) {
    try {
      assertMayUse(p, conv);
      allowed.push(p);
    } catch {
      blocked = true;
    }
  }

  const others = await Promise.all(allowed.map(async (p) => ({ p, list: await modelsForSubLookup(p) })));
  for (const { p, list } of others) {
    const hit = matchModelInfo(requested, list);
    if (hit) return { provider: p, model: hit.id, info: hit };
  }

  if (!currentList.length && others.every((o) => !o.list.length)) {
    try {
      assertMayUse(currentProvider, conv);
      return { provider: currentProvider, model: requested };
    } catch (err) {
      return { error: (err as Error).message };
    }
  }

  return {
    error: `Model "${requested}" was not found in your enabled providers${blocked ? ' (cloud providers are disabled in local-only mode)' : ''}. Check the model name or omit "model" to use the main run model.`,
  };
}
