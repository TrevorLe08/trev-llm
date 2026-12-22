import { z } from 'zod';
import type { ProviderRow } from '../core/db.ts';
import { vendorParams, vendorOf } from '../models/vendors.ts';
import { EFFORTS } from '../models/providers.ts';

export const Params = z
  .object({
    temperature: z.number().min(0).max(2),
    top_p: z.number().min(0).max(1),
    top_k: z.number().int().min(0),
    min_p: z.number().min(0).max(1),
    repeat_penalty: z.number().min(0).max(3),
    max_tokens: z.number().int().positive(),
    seed: z.number().int(),
    presence_penalty: z.number().min(-2).max(2),
    frequency_penalty: z.number().min(-2).max(2),
    stop: z.array(z.string()).max(4).transform((a) => a.filter(Boolean)),
    reasoning_effort: z.enum(['none', 'low', 'medium', 'high']),
    auto_compact_pct: z.number().int().min(10).max(90),
    json_schema: z.string().refine((s) => {
      try {
        return typeof JSON.parse(s) === 'object';
      } catch {
        return false;
      }
    }, 'Invalid JSON schema'),
  })
  .partial();
export type Params = z.infer<typeof Params>;

const Level = z.enum(['default', 'more', 'less']);
// How the user wants answers written (like ChatGPT's personalization); turned into text by styleGuide().
export const Style = z
  .object({
    tone: z.enum(['default', 'professional', 'friendly', 'candid', 'quirky', 'efficient', 'nerdy', 'cynical']),
    warmth: Level,
    enthusiasm: Level,
    emoji: Level,
    visual: Level,
    headers: Level,
  })
  .partial();
export type Style = z.infer<typeof Style>;

export const Settings = z.object({
  providerId: z.string(),
  model: z.string().min(1, 'No model selected'),
  // Normally empty: the server uses the model's saved settings (the Models tab of the provider). When sent, they override those.
  systemPrompt: z.string().max(200_000).optional(),
  params: Params.optional(),
  tools: z.boolean().default(false), // offer MCP + skill tools to the model
  ui: z.boolean().default(true), // offer interactive answers (chat/ui-blocks.ts), Settings → Personalization
  overview: z.boolean().default(false), // a notebook chat: answer from the prepared summaries of whole sources (chat/summaries.ts)
  searchFirst: z.boolean().default(false), // a notebook chat: no passages sent up front, the AI searches with the source tools
  user: z.object({ name: z.string().max(60), bio: z.string().max(1000) }).partial().optional(), // profile from the browser
  effort: z.enum(EFFORTS).optional(), // reasoning picked in the chat box (Auto too); capped per model (capEffort)
  agentEffort: z.enum(EFFORTS).optional(), // the same for agent runs, which go above high
  planEffort: z.enum(EFFORTS).optional(), // optional separate reasoning effort for Agent planning rounds
  style: Style.optional(), // Settings → Personalization
  confirmLargePrompt: z.boolean().optional(),
});
export type Settings = z.infer<typeof Settings>;

export const SendBody = Settings.extend({
  content: z.string().max(1_000_000),
  attachmentIds: z.array(z.string()).max(20).default([]),
});

// Only llama.cpp understands its own samplers (top_k, min_p, repeat_penalty); strict upstreams behind 9router would reject them.
// OpenAI, Gemini and Claude used directly get the fields in the form each takes (models/vendors.ts).
export function apiParams({ top_k, min_p, repeat_penalty, json_schema, stop, auto_compact_pct: _autoCompact, ...std }: Params, provider: Pick<ProviderRow, 'kind' | 'base_url'>) {
  const { kind } = provider;
  return vendorParams(vendorOf(provider), {
    ...std,
    ...(stop?.length && { stop }),
    ...(kind === 'llamacpp' && { top_k, min_p, repeat_penalty }),
    ...(kind === 'gemini' && { top_k }), // Google's API has topK (models/gemini.ts)
    ...(json_schema && {
      response_format: { type: 'json_schema' as const, json_schema: { name: 'response', strict: true, schema: JSON.parse(json_schema) } },
    }),
  });
}
