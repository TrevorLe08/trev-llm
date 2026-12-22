import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ChatCompletionContentPart, ChatCompletionContentPartImage, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { UPLOAD_DIR, type AttachmentRow, type MessageRow } from '../core/db.ts';
import { expandSkillCommand, scanSkills } from '../tools/skills.ts';
import type { Round, ToolCall } from '../tools/index.ts';
import { estTokens } from './context.ts';
import { attachmentsOf, loadAttachments } from './store.ts';
import { expandTutor } from './tutor.ts';
import { expandAgentCommand } from '../agent/commands.ts';

export const toolCallParams = (calls: ToolCall[], keepExtra = true) =>
  calls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.args }, ...(keepExtra && c.extra ? { extra_content: c.extra } : {}) }));

// An earlier reply's tool results are sent again with every later message: only their start, since the full result
// (a source_read is up to 10k+ tokens) was for that reply. The model can call the tool again for the rest.
export const OLD_RESULT = 2000; // characters
// Model-facing: a call the user stopped (or a server restart cut) before it ran or finished.
export const NOT_RUN = 'Not run: the user stopped the reply before this call finished.';
export const oldResult = (s = '') =>
  s.length > OLD_RESULT ? `${s.slice(0, OLD_RESULT)}\n…[${s.length - OLD_RESULT} more characters left out of this earlier result: call the tool again if you need them]` : s;

// Model-facing: what the user said to an agent run while it worked (generate.ts), before the turn that came next. What
// to do with it, as Codex and Muse Code are told: a "stop" or "not like that" ends the work at once, a new task replaces
// the old, more to do is added to it.
export const MIDRUN =
  'The user says, while you work. If it tells you to stop, or that what you are doing is not wanted, stop now: no more changes or commands for it; call finish with a short reply, or ask_user if you cannot tell what they want instead. If it asks for something else in place of the task, drop the task and do that. If it adds to the task, do both. If it only asks how it is going, keep working: your steps and checklist show it. Otherwise take it into account from now on:';
export const midRun = (said: string[] = []) => said.map((t): ChatCompletionMessageParam => ({ role: 'user', content: `${MIDRUN}\n${t}` }));

// A past tool-using reply is replayed as real tool messages when tools are on; otherwise (other model, tools off)
// it is flattened to text, since many providers reject tool messages in a request without tools.
// A round's thinking, sent back with its message to providers that take it (`thoughts`): DeepSeek with tools requires it
// (400 without it, or through a gateway the model thinks it all over again every step), llama.cpp's templates use it.
export const thoughtOf = (r: Pick<Round, 'reasoning'>, thoughts: boolean) => (thoughts && r.reasoning ? { reasoning_content: r.reasoning } : {});

// An earlier reply's long thinking keeps its end, where it decided: a model may think 180k characters in one step, and all
// of it would go with every step of every later message. Only once the chat fills half the model's window: changing what
// was sent voids the provider's cache from there on, which costs more than it saves while there is room. The field stays,
// since DeepSeek refuses a call without it, and the reply being written keeps its thinking whole (generate.ts).
export const OLD_THOUGHT = 2000; // characters kept, of thinking more than twice as long
const CROWDED = 0.5;
export const oldThought = (s = '') => (s.length > 2 * OLD_THOUGHT ? s.slice(-OLD_THOUGHT).replace(/^[^\n]*\n(?=.)/s, '') : s);

function parseProviderId(statsJson: string | null): string | null {
  if (!statsJson) return null;
  try {
    const id = (JSON.parse(statsJson) as { providerId?: unknown }).providerId;
    return typeof id === 'string' && id ? id : null;
  } catch {
    return null;
  }
}

function assistantHistory(
  m: MessageRow,
  nativeTools: boolean,
  thoughts: boolean,
  providerCtx?: { currentId: string; switched?: boolean; keepFullTools?: boolean },
  crowded = false,
): ChatCompletionMessageParam[] {
  const rounds: Round[] | null = m.steps_json ? JSON.parse(m.steps_json) : null;
  if (!rounds) return [{ role: 'assistant', content: m.content }];
  if (!nativeTools) {
    const text = rounds
      .flatMap((r) => [...(r.said ?? []).map((t) => `[The user said mid-run: ${t}]`), r.content, ...r.calls.map((c) => `[Called tool ${c.name}(${c.args}) → ${oldResult(c.result)}]`)])
      .filter(Boolean)
      .join('\n\n');
    return [{ role: 'assistant', content: text }];
  }
  const msgProviderId = parseProviderId(m.stats_json);
  const foreign = providerCtx ? (msgProviderId ? msgProviderId !== providerCtx.currentId : !!providerCtx.switched) : false;
  const keepThoughts = thoughts && !foreign;
  const keepExtra = !foreign;
  const keepFull = !!providerCtx?.keepFullTools && !foreign;
  const thought = (r: Round) => thoughtOf(crowded ? { reasoning: oldThought(r.reasoning) } : r, keepThoughts);
  // finish's result repeats its summary, which is sent as the call's arguments and as the reply's text already
  const resultOf = (c: ToolCall) =>
    c.status === 'pending' || c.status === 'running' ? NOT_RUN : c.name === 'finish' && c.status === 'done' ? 'Shown to the user.' : keepFull ? (c.result ?? '') : oldResult(c.result);
  return rounds.flatMap((r): ChatCompletionMessageParam[] => [
    ...midRun(r.said),
    ...((r.calls.length
      ? [
          { role: 'assistant', content: r.content || null, tool_calls: toolCallParams(r.calls, keepExtra), ...thought(r) },
          // pending/running: saved mid-run before a restart, or by a version that kept them as Stop left them
          ...r.calls.map((c) => ({ role: 'tool' as const, tool_call_id: c.id, content: resultOf(c) })),
        ]
      : r.content
        ? [{ role: 'assistant', content: r.content, ...thought(r) }]
        : []) as ChatCompletionMessageParam[]),
  ]);
}

export const imagePart = (f: AttachmentRow): ChatCompletionContentPartImage => ({
  type: 'image_url',
  image_url: { url: `data:${f.mime};base64,${readFileSync(path.join(UPLOAD_DIR, f.id)).toString('base64')}` },
});

// notebook: a notebook chat, where "/tutor" or "/guide" starts a tutoring session (chat/tutor.ts); agent: an agent chat, where
// "/init" and "/review" are sent as their instructions (agent/commands.ts)
export function toApiMessages(
  history: MessageRow[],
  systemPrompt: string,
  nativeTools: boolean,
  notebook = false,
  thoughts = false,
  agent = false,
  providerCtx?: { currentId: string; switched?: boolean; keepFullTools?: boolean; window?: number }, // window: the model's, in tokens
): ChatCompletionMessageParam[] {
  // measured on the whole thinking, so it does not flip back once that is cut
  const crowded = !!providerCtx?.window && history.reduce((n, m) => n + estTokens(m.steps_json ?? m.content), 0) > providerCtx.window * CROWDED;
  const out: ChatCompletionMessageParam[] = systemPrompt.trim() ? [{ role: 'system', content: systemPrompt }] : [];
  const skills = history.some((m) => m.role === 'user' && m.content.includes('/')) ? scanSkills() : [];
  for (const m of history) {
    if (m.role === 'assistant') {
      out.push(...assistantHistory(m, nativeTools, thoughts, providerCtx, crowded));
      continue;
    }
    const content = (notebook && expandTutor(m.content)) || (agent && expandAgentCommand(m.content)) || expandSkillCommand(m.content, skills, { mode: agent ? 'agent' : 'chat' });
    const files = loadAttachments(attachmentsOf(m).map((a) => a.id));
    if (!files.length) {
      out.push({ role: 'user', content });
      continue;
    }
    const parts: ChatCompletionContentPart[] = [];
    let text = content;
    for (const f of files) {
      if (f.mime.startsWith('image/')) {
        parts.push({ type: 'text', text: `Picture ${f.name}:` }, imagePart(f)); // named, so image_create can start from it
      } else {
        // uploads keep up to 4M characters (notebook scans); a message carries no more than it ever did
        text += `\n\n--- File: ${f.name} ---\n${(f.text ?? '').slice(0, 500_000)}`;
      }
    }
    out.push({ role: 'user', content: [{ type: 'text', text }, ...parts] });
  }
  return out;
}
