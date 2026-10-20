import { Router, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { ChatCompletionContentPart, ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { all, get, run, UPLOAD_DIR, type AttachmentRow, type ConversationRow, type MessageRow, type ProviderRow } from '../db.ts';
import { HttpError, friendlyError } from '../http.ts';
import { effortParams, getProvider, listModels, listModelsWithState, openaiClient, type ModelInfo } from '../providers.ts';
import { watchLoad } from '../llama.ts';
import { AUTO, MAX_AUTO_TRIES, coolDown, needOf, rankModels } from '../auto.ts';
import { emit, endJob, getJob, startJob, watch } from '../jobs.ts';
import { settingsFor } from '../model-settings.ts';
import { clearModelError, noteModelError } from '../model-errors.ts';
import { aboutUser, estTokens, splitContext, type ContextParts } from '../context.ts';
import { ThinkSplitter } from '../reasoning.ts';
import { expandSkillCommand, scanSkills } from '../tools/skills.ts';
import { allowAlways, approvalKey, buildToolset, isAlwaysAllowed, runTool, waitDecision, type Round, type ToolCall, type Toolset } from '../tools/index.ts';
import { afterSummary, pathTo } from '../tree.ts';
import { allMessages, getConversation, getMessage, setLeaf, view } from './conversations.ts';

export const chat = Router();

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
type Params = z.infer<typeof Params>;

const Settings = z.object({
  providerId: z.string(),
  model: z.string().min(1, 'No model selected'),
  // Normally empty: the server uses the model's saved settings (Models page). When sent, they override those.
  systemPrompt: z.string().max(200_000).optional(),
  params: Params.optional(),
  tools: z.boolean().default(false), // offer MCP + skill tools to the model
  user: z.object({ name: z.string().max(60), bio: z.string().max(1000) }).partial().optional(), // profile from the browser
  effort: z.enum(['none', 'low', 'medium', 'high']).optional(), // reasoning picked in the chat box (Auto too)
});
type Settings = z.infer<typeof Settings>;

const SendBody = Settings.extend({
  content: z.string().max(1_000_000),
  attachmentIds: z.array(z.string()).max(20).default([]),
});

// Only LM Studio understands the llama.cpp-style samplers; strict upstreams behind 9router would reject them.
function apiParams({ top_k, min_p, repeat_penalty, json_schema, stop, ...std }: Params, kind: ProviderRow['kind']) {
  return {
    ...std,
    ...(stop?.length && { stop }),
    ...(kind !== 'openai' && { top_k, min_p, repeat_penalty }),
    ...(json_schema && {
      response_format: { type: 'json_schema' as const, json_schema: { name: 'response', strict: true, schema: JSON.parse(json_schema) } },
    }),
  };
}

const attachmentsOf = (m: MessageRow): { id: string }[] => JSON.parse(m.attachments_json);

function loadAttachments(ids: string[]) {
  if (!ids.length) return [];
  const rows = all<AttachmentRow>(`SELECT * FROM attachments WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  if (rows.length !== ids.length) throw new HttpError(400, 'Attachment not found');
  return rows;
}

const toolCallParams = (calls: ToolCall[]) =>
  calls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.args }, ...(c.extra ? { extra_content: c.extra } : {}) }));

// A past tool-using reply is replayed as real tool messages when tools are on; otherwise (other model, tools off)
// it is flattened to text, since many providers reject tool messages in a request without tools.
function assistantHistory(m: MessageRow, nativeTools: boolean): ChatCompletionMessageParam[] {
  const rounds: Round[] | null = m.steps_json ? JSON.parse(m.steps_json) : null;
  if (!rounds) return [{ role: 'assistant', content: m.content }];
  if (!nativeTools) {
    const text = rounds
      .flatMap((r) => [r.content, ...r.calls.map((c) => `[Đã gọi tool ${c.name}(${c.args}) → ${(c.result ?? '').slice(0, 2000)}]`)])
      .filter(Boolean)
      .join('\n\n');
    return [{ role: 'assistant', content: text }];
  }
  return rounds.flatMap((r): ChatCompletionMessageParam[] =>
    r.calls.length
      ? [
          { role: 'assistant', content: r.content || null, tool_calls: toolCallParams(r.calls) },
          ...r.calls.map((c) => ({ role: 'tool' as const, tool_call_id: c.id, content: c.result ?? '' })),
        ]
      : r.content
        ? [{ role: 'assistant', content: r.content }]
        : [],
  );
}

function toApiMessages(history: MessageRow[], systemPrompt: string, nativeTools: boolean): ChatCompletionMessageParam[] {
  const out: ChatCompletionMessageParam[] = systemPrompt.trim() ? [{ role: 'system', content: systemPrompt }] : [];
  const skills = history.some((m) => m.role === 'user' && m.content.includes('/')) ? scanSkills() : [];
  for (const m of history) {
    if (m.role === 'assistant') {
      out.push(...assistantHistory(m, nativeTools));
      continue;
    }
    const content = expandSkillCommand(m.content, skills);
    const files = loadAttachments(attachmentsOf(m).map((a) => a.id));
    if (!files.length) {
      out.push({ role: 'user', content });
      continue;
    }
    const parts: ChatCompletionContentPart[] = [];
    let text = content;
    for (const f of files) {
      if (f.mime.startsWith('image/')) {
        const b64 = readFileSync(path.join(UPLOAD_DIR, f.id)).toString('base64');
        parts.push({ type: 'image_url', image_url: { url: `data:${f.mime};base64,${b64}` } });
      } else {
        text += `\n\n--- File: ${f.name} ---\n${f.text ?? ''}`;
      }
    }
    out.push({ role: 'user', content: [{ type: 'text', text }, ...parts] });
  }
  return out;
}

function insertUser(conv: ConversationRow, parentId: string | null, content: string, attachmentIds: string[]) {
  const files = loadAttachments(attachmentIds).map(({ id, name, mime }) => ({ id, name, mime }));
  if (!content.trim() && !files.length) throw new HttpError(400, 'Empty message');
  const id = randomUUID();
  run(
    'INSERT INTO messages (id, conversation_id, parent_id, role, content, attachments_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, conv.id, parentId, 'user', content, JSON.stringify(files), Date.now(),
  );
  if (!parentId) run('UPDATE conversations SET title = ? WHERE id = ?', (content.trim().split('\n')[0] || files[0].name).slice(0, 50), conv.id);
  return id;
}

const MAX_TOOL_ROUNDS = 50; // back-to-back tool rounds before the model must answer with what it has
const IDLE_MS = 90_000; // silence mid-answer treated as a dropped stream (before the first chunk the model may be thinking)

const sumTokens = (items: { tokens: number }[]) => items.reduce((n, i) => n + i.tokens, 0);

// Tool definitions are re-sent with every request. MCP tools count one by one; skills count as their line in the
// tool prompt, plus one shared item for skill_read/skill_run and the instructions around the list.
function toolParts(t: Toolset | null): Pick<ContextParts, 'mcp' | 'skills'> {
  if (!t) return { mcp: [], skills: [] };
  const defs = t.defs.map((d) => ({ name: 'function' in d ? d.function.name : '', tokens: estTokens(JSON.stringify(d)) }));
  const mcp = defs.filter((d) => d.name.startsWith('mcp__'));
  const lines = t.skillLines.map((l) => ({ name: l.name, tokens: estTokens(l.line) }));
  const shared = sumTokens(defs.filter((d) => !d.name.startsWith('mcp__'))) + estTokens(t.prompt) - sumTokens(lines);
  return { mcp, skills: shared > 0 ? [{ name: 'skill_read + skill_run + instructions', tokens: shared }, ...lines] : lines };
}

// Model-facing: what /compact asks for. The reply becomes a 'summary' message that replaces everything before it.
const COMPACT_PROMPT =
  'Summarize our whole conversation so far (including any earlier summary in the system prompt) so that it can replace the full history. ' +
  'Keep: my goals and requests, decisions made, important facts, code, file paths, names and numbers, tool results that matter, and open tasks or next steps. ' +
  'Be concise but complete; use short headings and bullet points. Write in the language of the conversation. Output only the summary.';

// Streams one assistant reply under `parentId` as SSE:
// start(view) -> (delta* -> [tool* -> round])* -> [error] -> done(view). Tool calls wait for the user's approval.
// With `compact`, the reply is a /compact summary instead (no tools), stored with role 'summary'.
async function generate(res: Response, conv: ConversationRow, parentId: string, s: Settings, compact?: { instructions: string }) {
  const provider = getProvider(s.providerId);
  const history = pathTo(allMessages(conv.id), parentId);

  // The settings a reply with model `m` uses (for "auto", until a model is picked: the defaults for every model).
  const cfgFor = (m: string) => {
    const saved = settingsFor(provider.id, m);
    return { systemPrompt: (s.systemPrompt ?? saved.systemPrompt).trim(), params: Params.parse({ ...saved.params, ...s.params }) };
  };
  const saveCfg = (c: ReturnType<typeof cfgFor>) =>
    run('UPDATE conversations SET system_prompt = ?, params_json = ? WHERE id = ?', c.systemPrompt, JSON.stringify(c.params), conv.id);

  const assistantId = randomUUID();
  const auto = s.model === AUTO;
  run(
    'INSERT INTO messages (id, conversation_id, parent_id, role, model, auto, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    assistantId, conv.id, parentId, compact ? 'summary' : 'assistant', s.model, auto ? 1 : 0, Date.now(),
  );
  run(
    'UPDATE conversations SET provider_id = ?, model = ?, leaf_id = ?, updated_at = ? WHERE id = ?',
    provider.id, s.model, assistantId, Date.now(), conv.id,
  );
  let cfg = cfgFor(s.model);
  saveCfg(cfg); // what this chat was answered with, kept for reference

  // The reply runs as a job: this request is just its first viewer, leaving the page does not stop it.
  const job = startJob(assistantId, conv.id);
  watch(job, res);
  const send = (event: string, data: unknown) => emit(job, event, data);
  send('start', view(conv.id));
  const { ac } = job;
  try {
    await reply();
  } catch (err) {
    // Unexpected failure outside the model call: never leave a job hanging as "active".
    run("DELETE FROM messages WHERE id = ? AND content = ''", assistantId);
    setLeaf(conv.id, parentId);
    send('error', { message: friendlyError(err, provider.name) });
  }
  endJob(job, () => (get('SELECT 1 FROM conversations WHERE id = ?', conv.id) ? view(conv.id) : null)); // null: chat was deleted meanwhile

  async function reply() {
    // After `start`, so the UI shows the reply box while slow MCP servers start up.
    const withTools = s.tools && !compact;
    if (withTools) send('phase', { label: 'Starting tools (MCP, skills)…' });
    const toolset = withTools ? await buildToolset() : null;
    const useTools = !!toolset?.defs.length;
    // Only messages after the latest /compact summary are sent; the summary goes into the system message.
    const { summary, rest } = afterSummary(history);
    const earlier = summary && `Earlier conversation (summary, it replaces the messages before it):\n${summary}`;
    // The system message is built per request: with Auto, the picked model's own prompt applies.
    const messages = toApiMessages(rest, '', useTools);
    if (compact) messages.push({ role: 'user', content: [COMPACT_PROMPT, compact.instructions && `Also: ${compact.instructions}`].filter(Boolean).join('\n\n') });
    const about = aboutUser(s.user);
    const systemMessages = (): ChatCompletionMessageParam[] => {
      const text = [cfg.systemPrompt, about, earlier, useTools ? toolset!.prompt : ''].filter(Boolean).join('\n\n');
      return text ? [{ role: 'system', content: text }] : [];
    };
    const parts: ContextParts = {
      system: estTokens(cfg.systemPrompt) + estTokens(about),
      ...toolParts(useTools ? toolset : null),
      chat: 0,
      summary: estTokens(earlier),
      files: 0,
      images: 0,
    };
    for (const m of rest) {
      parts.chat += estTokens(m.content) + estTokens(m.steps_json ?? '');
      for (const f of loadAttachments(attachmentsOf(m).map((a) => a.id)))
        if (f.mime.startsWith('image/')) parts.images++;
        else parts.files += estTokens(f.text ?? '');
    }

    for (const e of toolset?.errors ?? []) send('error', { message: e });

    const splitter = new ThinkSplitter();
    const t0 = Date.now();
    const rounds: Round[] = [{ content: '', calls: [] }];
    let reasoning = '';
    let ttft: number | undefined;
    let usage: { prompt_tokens: number; completion_tokens: number } | undefined; // of the latest round
    let completionTokens = 0;
    let genMs = 0; // time spent streaming, excluding time waiting on tools/approvals
    let finish: string | null = null;
    let error: string | undefined;
    let thinkStart: number | undefined; // first thinking token of the current round
    const endThinking = () => {
      const round = rounds.at(-1)!;
      if (thinkStart !== undefined && round.thinkMs === undefined) round.thinkMs = Date.now() - thinkStart;
    };
    const add = (c: string, r: string) => {
      if (!c && !r) return;
      ttft ??= Date.now() - t0;
      const round = rounds.at(-1)!;
      if (r) {
        round.reasoning = (round.reasoning ?? '') + r;
        thinkStart ??= Date.now();
      }
      if (c) endThinking();
      round.content += c;
      reasoning += r;
      send('delta', { content: c, reasoning: r });
    };
    const apiMessages = [...messages];

    // Auto: the model is picked here (after `start`, so a failure lands in the normal error path) and announced
    // with a `model` event before any text. A model that fails before writing anything is swapped for the next one.
    let model = s.model;
    let candidates: string[] = [];
    let infos: ModelInfo[] | undefined; // the model list, needed to fit the picked reasoning to each model
    const useModel = (m: string) => {
      model = m;
      cfg = cfgFor(m);
      parts.system = estTokens(cfg.systemPrompt) + estTokens(about);
      saveCfg(cfg);
      run('UPDATE messages SET model = ? WHERE id = ?', m, assistantId);
      send('model', { id: assistantId, model: m });
    };

    // Says what the reply waits on before its first token. llama.cpp reports real load progress (followed until the
    // model is loaded). LM Studio lists a JIT-loading model as loaded long before it can answer, so "loading" stays up
    // until the first token there. Other providers stream nothing while the model works (hidden thinking included).
    let stopPhase = () => {};
    async function waitPhase(model: string): Promise<() => void> {
      if (provider.kind === 'openai') {
        send('phase', { label: `Waiting for ${provider.name} (the model may be thinking)…` });
        return () => {};
      }
      const loaded = (await listModels(provider).catch(() => [])).some((m) => m.id === model && m.loaded.length > 0);
      if (loaded) {
        send('phase', { label: 'Model is reading the prompt…' });
        return () => {};
      }
      if (provider.kind === 'lmstudio') {
        send('phase', { label: 'Loading the model into LM Studio (slower the first time)…' });
        return () => {};
      }
      send('phase', { label: 'Loading model (llama.cpp)…', key: 'load' }); // same key: the client keeps one timer
      return watchLoad(model, {
        progress: (pct) => send('phase', { label: `Loading model (llama.cpp)… ${pct}%`, key: 'load' }),
        loaded: () => send('phase', { label: 'Model loaded, reading the prompt…' }),
      });
    }

    for (let attempt = 1; ; attempt++) {
      try {
        if (model === AUTO) {
          send('phase', { label: 'Auto is picking a model…' });
          const lastUser = history.findLast((m) => m.role === 'user')?.content ?? '';
          const promptTokens = parts.system + sumTokens(parts.mcp) + sumTokens(parts.skills) + parts.chat + parts.files + parts.images * 1000;
          const need = needOf(lastUser, { images: parts.images > 0, promptTokens, maxTokens: cfg.params.max_tokens, reasoningEffort: cfg.params.reasoning_effort });
          const sticky = history.findLast((m) => m.role === 'assistant' && m.auto && m.content)?.model;
          infos = await listModelsWithState(provider);
          candidates = rankModels(infos, need, provider, sticky);
          if (!candidates.length)
            throw new HttpError(
              400,
              provider.kind !== 'openai'
                ? `Auto only picks models already loaded in ${provider.name} (with vision when sending images). Load a model on the Models page first.`
                : 'Auto found no suitable model (needs vision for images and enough context for the chat; models reporting errors are skipped — press Test on the Models page to retry them).',
            );
          useModel(candidates[0]);
        }
        if (s.effort && !infos) infos = await listModels(provider).catch(() => []);
        let wrapUp = false; // tool limit reached: one last round, tools off, to write the answer
        for (let step = 1; ; step++) {
          const body = {
            model,
            messages: [...systemMessages(), ...apiMessages],
            stream: true,
            stream_options: { include_usage: true },
            ...apiParams(cfg.params, provider.kind),
            ...effortParams(infos?.find((i) => i.id === model), s.effort, provider.kind),
            ...(useTools && { tools: toolset!.defs, ...(wrapUp && { tool_choice: 'none' }) }),
          } as ChatCompletionCreateParamsStreaming;
          const started = Date.now();
          const pending: { id: string; name: string; args: string; extra?: unknown }[] = [];
          usage = undefined;
          stopPhase = await waitPhase(model);
          if (wrapUp) send('phase', { label: `Tool limit reached (${MAX_TOOL_ROUNDS} rounds): writing the answer from what was found…` });
          // Watchdog: some upstreams keep the connection open after the answer ends, or go silent mid-answer.
          // Once a chunk has arrived, silence ends the read: briefly after finish_reason (only usage may follow), else as an error.
          const cut = new AbortController();
          const relay = () => cut.abort();
          ac.signal.addEventListener('abort', relay, { once: true });
          let ended = false;
          let silent: string | undefined;
          let timer: NodeJS.Timeout | undefined;
          try {
            const stream = await (await openaiClient(provider)).chat.completions.create(body, { signal: cut.signal });
            for await (const chunk of stream) {
              stopPhase(); // first chunk: the model is answering
              if (chunk.choices[0]?.finish_reason) ended = true;
              clearTimeout(timer);
              timer = setTimeout(() => {
                silent = ended ? '' : `${provider.name} stopped sending data for over ${IDLE_MS / 1000} seconds mid-answer`;
                cut.abort();
              }, ended ? 3000 : IDLE_MS);
              if (chunk.usage) usage = chunk.usage;
              const choice = chunk.choices[0];
              if (!choice) continue;
              finish = choice.finish_reason ?? finish;
              const d = choice.delta as {
                content?: string | null;
                reasoning_content?: string;
                reasoning?: string;
                tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string }; extra_content?: unknown }[];
              };
              // Tool calls arrive in pieces keyed by index; some providers send each call whole.
              for (const tc of d.tool_calls ?? []) {
                const p = (pending[tc.index ?? pending.length] ??= { id: '', name: '', args: '' });
                if (tc.id) p.id = tc.id;
                if (tc.function?.name) p.name += tc.function.name;
                if (tc.function?.arguments) p.args += tc.function.arguments;
                if (tc.extra_content) p.extra = tc.extra_content;
              }
              const split = splitter.push(d.content ?? '');
              add(split.content, (d.reasoning_content ?? d.reasoning ?? '') + split.reasoning);
            }
          } catch (err) {
            if (silent !== '' || ac.signal.aborted) throw silent ? new Error(silent) : err; // '' = answer done, just closed late
          } finally {
            clearTimeout(timer);
            ac.signal.removeEventListener('abort', relay);
          }
          stopPhase();
          const rest = splitter.flush();
          add(rest.content, rest.reasoning);
          endThinking(); // a turn may think and then only call tools
          thinkStart = undefined;
          genMs += Date.now() - started;
          completionTokens += usage?.completion_tokens ?? 0;

          const calls = pending.filter((p) => p?.name);
          if (!calls.length || !useTools) break;
          if (wrapUp) {
            error = `Stopped: the AI kept calling tools after the ${MAX_TOOL_ROUNDS}-round limit.`;
            break;
          }
          if (step > MAX_TOOL_ROUNDS) {
            // These last calls are not run; the model answers from the results it already has.
            wrapUp = true;
            apiMessages.push({ role: 'user', content: 'Tool call limit reached. Do not call any more tools: answer now from the results so far, in the language of my earlier messages.' });
            rounds.push({ content: '', calls: [] });
            send('round', {});
            continue;
          }

          const round = rounds.at(-1)!;
          round.calls = calls.map((c) => ({ id: c.id || randomUUID(), name: c.name, args: c.args || '{}', status: 'pending', extra: c.extra }));
          apiMessages.push({ role: 'assistant', content: round.content || null, tool_calls: toolCallParams(round.calls) });
          for (const c of round.calls) {
            const key = approvalKey(toolset!, c);
            if (key && !isAlwaysAllowed(key)) {
              send('tool', c); // pending: the client shows Allow / Deny
              const d = await waitDecision(`${assistantId}/${c.id}`, ac.signal);
              if (d === 'always') allowAlways(key);
              if (d === 'deny') Object.assign(c, { status: 'denied', result: 'Người dùng từ chối chạy tool này.' });
            }
            if (c.status !== 'denied') {
              c.status = 'running';
              c.startedAt = Date.now();
              send('tool', c);
              const r = await runTool(toolset!, c, ac.signal);
              Object.assign(c, { status: r.ok ? 'done' : 'error', result: r.text, ms: Date.now() - c.startedAt });
            }
            send('tool', c);
            apiMessages.push({ role: 'tool', tool_call_id: c.id, content: c.result ?? '' });
            if (ac.signal.aborted) break;
          }
          if (ac.signal.aborted) break;
          rounds.push({ content: '', calls: [] });
          send('round', {});
        }
        break;
      } catch (err) {
        stopPhase();
        const flagged = model !== AUTO ? noteModelError(provider.id, model, err) : null;
        const why = friendlyError(err, provider.name);
        const msg = flagged ? `Model ${model} ${flagged.label}: ${why}` : model !== AUTO ? `${model}: ${why}` : why;
        const next = candidates[candidates.indexOf(model) + 1];
        const nothingYet = ttft === undefined && rounds.length === 1 && !rounds[0].calls.length;
        if (auto && model !== AUTO && next && nothingYet && attempt < MAX_AUTO_TRIES && !ac.signal.aborted) {
          if (!flagged) coolDown(provider.id, model); // flagged models stay out of Auto until they work again
          send('error', { message: `${msg}. Switching to ${next}.` });
          useModel(next);
          continue;
        }
        if (!ac.signal.aborted) error = msg;
        break;
      }
    }

    if (!error && model !== AUTO) clearModelError(provider.id, model);

    // Always persist what was generated, including after Stop.
    const content = rounds
      .map((r) => r.content)
      .filter(Boolean)
      .join('\n\n');
    const steps = rounds.some((r) => r.calls.length) ? JSON.stringify(rounds.filter((r) => r.content || r.calls.length || r.reasoning)) : null;
    const totalMs = Date.now() - t0;
    const genSec = (genMs - (ttft ?? 0)) / 1000;
    if (!content && !reasoning && !steps && error) {
      run('DELETE FROM messages WHERE id = ?', assistantId);
      setLeaf(conv.id, parentId);
    } else {
      const stats = {
        context: splitContext(parts, usage?.prompt_tokens),
        promptTokens: usage?.prompt_tokens,
        completionTokens: completionTokens || undefined,
        tokensPerSec: completionTokens && genSec > 0 ? completionTokens / genSec : undefined,
        ttftMs: ttft,
        thinkMs: rounds.reduce((n, r) => n + (r.thinkMs ?? 0), 0) || undefined,
        totalMs,
        finishReason: ac.signal.aborted ? 'stopped' : (finish ?? undefined),
      };
      run(
        'UPDATE messages SET content = ?, reasoning = ?, stats_json = ?, steps_json = ? WHERE id = ?',
        content, reasoning, JSON.stringify(stats), steps, assistantId,
      );
    }
    if (error) send('error', { message: error });
  }
}

// A conversation stays on the provider it started with (mixing them re-sends the whole history to another backend).
// Only if that provider was deleted may the chat move on.
function checkProvider(conv: ConversationRow, providerId: string) {
  getProvider(providerId);
  if (!conv.provider_id || conv.provider_id === providerId) return;
  const old = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', conv.provider_id);
  if (old) throw new HttpError(400, `This chat uses provider "${old.name}". Start a new chat to use another provider.`);
}

chat.post('/conversations/:id/messages', async (req, res) => {
  const b = SendBody.parse(req.body);
  const conv = getConversation(req.params.id);
  checkProvider(conv, b.providerId);
  const userId = insertUser(conv, conv.leaf_id, b.content, b.attachmentIds);
  await generate(res, conv, userId, b);
});

// /compact: the model summarizes the chat up to its current end; later replies send the summary instead.
chat.post('/conversations/:id/compact', async (req, res) => {
  const b = Settings.extend({ instructions: z.string().max(10_000).default('') }).parse(req.body);
  const conv = getConversation(req.params.id);
  checkProvider(conv, b.providerId);
  const { rest } = afterSummary(pathTo(allMessages(conv.id), conv.leaf_id));
  if (!rest.length) throw new HttpError(400, 'Nothing new to compact yet');
  await generate(res, conv, conv.leaf_id!, b, { instructions: b.instructions.trim() });
});

// On an assistant message: new sibling answer. On a user message (e.g. after a failed reply): answer it.
// On a summary: write it again.
chat.post('/messages/:id/regenerate', async (req, res) => {
  const s = Settings.parse(req.body);
  const m = getMessage(req.params.id);
  const conv = getConversation(m.conversation_id);
  checkProvider(conv, s.providerId);
  await generate(res, conv, m.role === 'user' ? m.id : m.parent_id!, s, m.role === 'summary' ? { instructions: '' } : undefined);
});

// Editing a user message adds a sibling branch and answers it; the original stays reachable.
chat.post('/messages/:id/edit', async (req, res) => {
  const b = SendBody.parse(req.body);
  const m = getMessage(req.params.id);
  if (m.role !== 'user') throw new HttpError(400, 'Only your own messages can be edited and resent');
  const conv = getConversation(m.conversation_id);
  checkProvider(conv, b.providerId);
  const userId = insertUser(conv, m.parent_id, b.content, b.attachmentIds);
  await generate(res, conv, userId, b);
});

// Follow a reply that is still being generated (after a reload or coming back to the chat): replays it, then goes live.
chat.get('/messages/:id/stream', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) throw new HttpError(404, 'This reply has already finished');
  watch(job, res);
});

chat.post('/messages/:id/stop', (req, res) => {
  getJob(req.params.id)?.ac.abort();
  res.json({ ok: true });
});
