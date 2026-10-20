import { z } from 'zod';
import type { ProviderRow } from '../core/db.ts';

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

export const Settings = z.object({
  providerId: z.string(),
  model: z.string().min(1, 'No model selected'),
  // Normally empty: the server uses the model's saved settings (Models page). When sent, they override those.
  systemPrompt: z.string().max(200_000).optional(),
  params: Params.optional(),
  tools: z.boolean().default(false), // offer MCP + skill tools to the model
  user: z.object({ name: z.string().max(60), bio: z.string().max(1000) }).partial().optional(), // profile from the browser
  effort: z.enum(['none', 'low', 'medium', 'high']).optional(), // reasoning picked in the chat box (Auto too)
});
export type Settings = z.infer<typeof Settings>;

export const SendBody = Settings.extend({
  content: z.string().max(1_000_000),
  attachmentIds: z.array(z.string()).max(20).default([]),
});

// Only LM Studio understands the llama.cpp-style samplers; strict upstreams behind 9router would reject them.
export function apiParams({ top_k, min_p, repeat_penalty, json_schema, stop, ...std }: Params, kind: ProviderRow['kind']) {
  return {
    ...std,
    ...(stop?.length && { stop }),
    ...(kind !== 'openai' && { top_k, min_p, repeat_penalty }),
    ...(json_schema && {
      response_format: { type: 'json_schema' as const, json_schema: { name: 'response', strict: true, schema: JSON.parse(json_schema) } },
    }),
  };
}
