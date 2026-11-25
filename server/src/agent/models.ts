import type { ConversationRow, ProviderRow } from '../core/db.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { assertMayUse } from '../chat/privacy.ts';
import { ModelChoice, asSaved, choiceProvider, resolveChoice } from '../models/endpoint.ts';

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
