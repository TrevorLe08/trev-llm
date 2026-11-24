import Anthropic from '@anthropic-ai/sdk';
import type { ChatCompletionContentPart, ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import type { ProviderRow } from '../core/db.ts';

// Claude through Anthropic's own Messages API instead of its OpenAI-compatible layer, which has no prompt caching:
// every tool round of a reply sends the whole chat again, and with the cache that repeat costs a tenth. The chat code
// builds OpenAI-style requests (one shape for every provider); toClaude turns one into a Messages request, and
// chat/stream.ts reads Claude's stream back into the same result.

export const claudeClient = (p: ProviderRow) =>
  new Anthropic({ apiKey: p.api_key, baseURL: p.base_url.replace(/\/v1\/?$/, ''), maxRetries: 0 });

// Claude's own blocks of an assistant turn (thinking with its signature, text, tool calls), kept on the turn's first
// tool call (its `extra`, which goes back with the history) so the turn is sent back unchanged: thinking before tool
// results must be, and an unchanged history is what the cache matches.
export type ClaudeExtra = { anthropic: Anthropic.ContentBlockParam[] };

// Models that predate adaptive thinking (they take a token budget, or none): left at their defaults.
// The 4.x name may end in a date (-20250929, Vertex's @20250929), -latest, or Bedrock's -v1:0.
const NO_ADAPTIVE = /claude-(3|instant|2)|claude-(opus|sonnet|haiku)-4(-[0-5])?([-@]\d{8})?(-latest|-v\d+(:\d+)?)?$/;

const EFFORT: Record<string, Anthropic.OutputConfig['effort']> = { none: 'low', minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' };

function image(url: string): Anthropic.ImageBlockParam {
  const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.*)$/s.exec(url);
  return { type: 'image', source: m ? { type: 'base64', media_type: m[1] as 'image/png', data: m[2] } : { type: 'url', url } };
}

function parts(content: string | ChatCompletionContentPart[] | null | undefined): Anthropic.ContentBlockParam[] {
  if (!content) return [];
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
  return content.flatMap((p): Anthropic.ContentBlockParam[] =>
    p.type === 'text' ? (p.text ? [{ type: 'text', text: p.text }] : []) : p.type === 'image_url' ? [image(p.image_url.url)] : [],
  );
}
const text = (c: unknown) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p: { text?: string }) => p.text ?? '').join('') : '');
const input = (args: string) => {
  try {
    const v = JSON.parse(args || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {}; // a cut-off call: its result already says so
  }
};

// One OpenAI-style chat request as a Claude Messages request. The system messages at the start become `system`;
// tool results become tool_result blocks, the ones of one round in one user message; an assistant turn Claude wrote
// is sent back as its own blocks. Cached (top-level cache_control): the tools, the system prompt and the history up
// to the last block, which the next round of the reply, or the next message, reads again.
export function toClaude(body: ChatCompletionCreateParamsStreaming): Anthropic.MessageCreateParamsStreaming {
  const all = body.messages as ChatCompletionMessageParam[];
  const lead = all.findIndex((m) => m.role !== 'system');
  const system = (lead < 0 ? all : all.slice(0, lead)).map((m) => text(m.content)).filter(Boolean).join('\n\n');
  const messages: Anthropic.MessageParam[] = [];
  const push = (role: 'user' | 'assistant', blocks: Anthropic.ContentBlockParam[]) => {
    if (!blocks.length) return;
    const last = messages.at(-1);
    if (last?.role === role) (last.content as Anthropic.ContentBlockParam[]).push(...blocks);
    else messages.push({ role, content: blocks });
  };
  for (const m of lead < 0 ? [] : all.slice(lead)) {
    if (m.role === 'assistant') {
      const calls = (m.tool_calls ?? []) as { id: string; function: { name: string; arguments: string }; extra_content?: ClaudeExtra }[];
      const own = calls[0]?.extra_content?.anthropic;
      push('assistant', own ?? [...parts(m.content as string), ...calls.map((c): Anthropic.ToolUseBlockParam => ({ type: 'tool_use', id: c.id, name: c.function.name, input: input(c.function.arguments) }))]);
    } else if (m.role === 'tool') push('user', [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: text(m.content) || '(empty)' }]);
    else if (m.role === 'user') push('user', parts(m.content));
    else push('user', [{ type: 'text', text: text(m.content) }]); // a system note later in the chat
  }
  const b = body as ChatCompletionCreateParamsStreaming & { reasoning_effort?: string; max_completion_tokens?: number };
  const effort = b.reasoning_effort ? EFFORT[b.reasoning_effort] : undefined;
  const adaptive = !NO_ADAPTIVE.test(body.model);
  return {
    model: body.model,
    max_tokens: b.max_tokens ?? b.max_completion_tokens ?? 32_000,
    stream: true,
    cache_control: { type: 'ephemeral' },
    ...(system && { system }),
    messages,
    ...(body.tools?.length && {
      tools: body.tools.flatMap((t) =>
        t.type === 'function' ? [{ name: t.function.name, description: t.function.description, input_schema: (t.function.parameters ?? { type: 'object', properties: {} }) as Anthropic.Tool.InputSchema }] : [],
      ),
      ...(body.tool_choice === 'none' && { tool_choice: { type: 'none' as const } }),
      // "any" is refused while thinking: then the agent's prompt alone asks for a tool call
      ...(body.tool_choice === 'required' && !adaptive && { tool_choice: { type: 'any' as const } }),
    }),
    ...(body.stop && { stop_sequences: typeof body.stop === 'string' ? [body.stop] : body.stop }),
    ...(adaptive && { thinking: { type: 'adaptive', display: 'summarized' } }), // summarized: shown as it thinks
    ...(adaptive && effort && { output_config: { effort } }),
  };
}

// Claude's stop reasons in OpenAI's words (chat/stream.ts: cutOff reads them).
export const finishOf = (r: string | null | undefined) =>
  !r ? null : r === 'tool_use' ? 'tool_calls' : r === 'max_tokens' || r === 'model_context_window_exceeded' ? 'length' : r === 'refusal' ? 'content_filter' : 'stop';

// The blocks of a turn as they can be sent back: only the fields a request takes.
export const ownBlocks = (content: Anthropic.ContentBlock[]): Anthropic.ContentBlockParam[] =>
  content.flatMap((b): Anthropic.ContentBlockParam[] =>
    b.type === 'thinking' ? [{ type: 'thinking', thinking: b.thinking, signature: b.signature }]
    : b.type === 'redacted_thinking' ? [{ type: 'redacted_thinking', data: b.data }]
    : b.type === 'text' ? (b.text ? [{ type: 'text', text: b.text }] : [])
    : b.type === 'tool_use' ? [{ type: 'tool_use', id: b.id, name: b.name, input: b.input }]
    : [],
  );
