import { randomUUID } from 'node:crypto';
import type { ChatCompletionContentPart, ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { z } from 'zod';
import { get, type ConversationRow, type ProjectRow, type ProviderRow } from '../core/db.ts';
import { HttpError, friendlyError } from '../core/http.ts';
import { settingsFor } from '../models/model-settings.ts';
import { effortParams, listModels } from '../models/providers.ts';
import { ThinkSplitter } from '../models/reasoning.ts';
import { runTool, withEntries, type Entry, type ToolCall } from '../tools/index.ts';
import { toolCallParams } from './history.ts';
import { assertMayUse } from './privacy.ts';
import { projectFiles, projectTools } from './projects.ts';
import { Params, apiParams } from './schema.ts';
import { streamRound } from './stream.ts';

// Helpers: models a project's chats may hand work to. Each is one fixed provider + model the user picked; the main
// model only picks a helper by name. A helper reads the project files and returns text: it cannot create or change
// files, call other helpers, or use MCP / skills.
export const MAX_HELPERS = 5;
const AUTO_TASKS = 3; // helper tasks the main model may start in one reply on its own (every one costs tokens)
export const MAX_USER_TASKS = 20; // the most the user can allow for one reply
const MAX_PARALLEL = 4; // helper tasks running at the same moment; the rest wait for a free place
const MAX_ROUNDS = 8; // tool rounds per task before the helper must answer
const MAX_MS = 5 * 60_000; // per task
const MAX_OUT = 20_000; // characters of a helper's answer passed back
const MAX_LISTED = 300; // files named in the helper's prompt; project_list shows all

export const Helper = z.object({
  name: z
    .string()
    .regex(/^[a-z0-9_-]{1,40}$/, 'A helper name uses a-z, 0-9, - and _ (up to 40 characters)')
    .refine((n) => n !== 'all', '"all" is how /helper names every helper'),
  providerId: z.string().min(1),
  model: z.string().trim().min(1).max(200),
  when: z.string().trim().max(300).default(''), // shown to the main model: when to use this helper
  instructions: z.string().trim().max(2000).default(''), // added to the helper's own system prompt
  effort: z.enum(['none', 'low', 'medium', 'high']).optional(), // how much it thinks; unset = the model's own settings
});
export type Helper = z.infer<typeof Helper>;
export const Helpers = z
  .array(Helper)
  .max(MAX_HELPERS, `Up to ${MAX_HELPERS} helpers per project`)
  .refine((hs) => new Set(hs.map((h) => h.name)).size === hs.length, 'Two helpers have the same name');

export const projectHelpers = (p: Pick<ProjectRow, 'helpers_json'>): Helper[] => JSON.parse(p.helpers_json);

type Run = NonNullable<ToolCall['helpers']>[number] & { text: string };

// What a helper is doing, for the chat: "read notes.md", "search budget".
function stepOf(c: ToolCall) {
  let a: Record<string, unknown> = {};
  try {
    a = JSON.parse(c.args) ?? {};
  } catch {}
  return `${c.name.replace(/^project_/, '').replace('_', ' ')} ${String(a.path ?? a.query ?? a.folder ?? '')}`.trim();
}

// provider/model of helpers whose model wrote its tool calls as text (since the server started): the main model is told.
const noTools = new Set<string>();

// A model without working tool calling may write its call as text, e.g. {"name": "project_search", "parameters": {...}},
// so nothing was read and that text is no answer.
export function wroteToolCall(text: string, names: string[]) {
  const body = text.trim().replace(/^(?:```(?:json)?|<tool_call>)\s*|\s*(?:```|<\/tool_call>)$/g, '');
  try {
    const v: unknown = JSON.parse(body);
    return (Array.isArray(v) ? v : [v]).some((c) => !!c && typeof c === 'object' && names.includes((c as { name?: string }).name ?? '') && ('parameters' in c || 'arguments' in c));
  } catch {
    return false;
  }
}

// Model-facing. One task, start to finish: the helper's own small tool loop over the read-only project tools.
// `onStep` reports each round of tool calls with the tokens used so far.
async function runHelper(h: Helper, provider: ProviderRow, project: ProjectRow, task: string, signal: AbortSignal, onStep: (step: string, tokens: number) => void): Promise<Run> {
  const t0 = Date.now();
  let tokens = 0;
  const done = (ok: boolean, text: string): Run => ({ helper: h.name, model: h.model, ok, ms: Date.now() - t0, tokens: tokens || undefined, text });
  const cut = AbortSignal.any([signal, AbortSignal.timeout(MAX_MS)]);
  try {
    assertMayUse(provider, { project_id: project.id }); // again: Local only may have been switched on since the reply began
    const info = (await listModels(provider).catch(() => [])).find((i) => i.id === h.model);
    const vision = info?.vision !== false;
    const tools = withEntries(null, projectTools(project.id, () => vision).filter(([name]) => name !== 'project_create_file'))!;
    const saved = settingsFor(provider.id, h.model);
    const files = projectFiles(project.id);
    const system = [
      saved.systemPrompt.trim(),
      `You are a helper working for another AI assistant on the user's project "${project.name}". Do the task you are given and reply with the result only: ` +
        'it goes back to that assistant, not to the user. Read the project files with project_list, project_search and project_read' +
        (files.some((f) => f.mime.startsWith('image/')) ? ' (images with project_view_image)' : '') +
        '. You cannot create or change files. Base your answer on the files and say plainly when something is not in them; never guess what a file says.',
      h.instructions && `Instructions for you:\n${h.instructions}`,
      files.length
        ? [`Project files (${files.length}):`, ...files.slice(0, MAX_LISTED).map((f) => `- ${f.path}`), files.length > MAX_LISTED ? '…call project_list to see the rest.' : '']
            .filter(Boolean)
            .join('\n')
        : 'The project has no files yet.',
    ]
      .filter(Boolean)
      .join('\n\n');
    const messages: ChatCompletionMessageParam[] = [
      { role: 'system', content: system },
      { role: 'user', content: task },
    ];
    const params = { ...apiParams(Params.parse(saved.params), provider), ...effortParams(info, h.effort, provider.kind) };
    for (let round = 1; ; round++) {
      const last = round > MAX_ROUNDS; // tools off: answer from what was found
      const splitter = new ThinkSplitter();
      let text = '';
      const body = { model: h.model, messages, stream: true, stream_options: { include_usage: true }, ...params, tools: tools.defs, ...(last && { tool_choice: 'none' }) };
      const r = await streamRound(provider, body as ChatCompletionCreateParamsStreaming, cut, () => {}, (c) => (text += splitter.push(c).content));
      text = (text + splitter.flush().content).trim();
      tokens += (r.usage?.prompt_tokens ?? 0) + (r.usage?.completion_tokens ?? 0);
      if (!r.calls.length || last) {
        if (wroteToolCall(text, tools.defs.flatMap((d) => ('function' in d ? [d.function.name] : [])))) {
          noTools.add(`${provider.id}/${h.model}`);
          return done(false, 'The model wrote a tool call as plain text instead of making it, so it read no files: it may not support tools.');
        }
        return done(!!text, text.length > MAX_OUT ? `${text.slice(0, MAX_OUT)}\n…[cut]` : text || 'The helper gave no answer.');
      }

      const calls: ToolCall[] = r.calls.map((c) => ({ id: c.id || randomUUID(), name: c.name, args: c.args || '{}', status: 'running', extra: c.extra }));
      messages.push({ role: 'assistant', content: text || null, tool_calls: toolCallParams(calls) });
      onStep(calls.map(stepOf).join(', '), tokens);
      const shown: ChatCompletionContentPart[] = [];
      for (const c of calls) {
        const res = await runTool(tools, c, cut);
        messages.push({ role: 'tool', tool_call_id: c.id, content: res.text });
        if (res.image) shown.push({ type: 'text', text: `${c.name} result:` }, res.image);
      }
      if (shown.length) messages.push({ role: 'user', content: shown });
      if (round === MAX_ROUNDS) messages.push({ role: 'user', content: 'Tool call limit reached. Answer now from what you found.' });
    }
  } catch (err) {
    const why =
      err instanceof HttpError ? err.message
      : signal.aborted ? 'Stopped.'
      : cut.aborted ? `Took longer than ${MAX_MS / 60_000} minutes.`
      : friendlyError(err, provider.name);
    return done(false, why);
  }
}

const tasksOf = (a: Record<string, unknown>) =>
  (Array.isArray(a.tasks) ? a.tasks : [])
    .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object')
    .map((t) => ({ helper: String(t.helper ?? ''), task: String(t.task ?? '').trim() }));

// A helper is left out while its provider is gone or not allowed here (Local only).
function usableHelpers(project?: ProjectRow) {
  return (project ? projectHelpers(project) : []).flatMap((h) => {
    const provider = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', h.providerId);
    try {
      if (!provider) return [];
      assertMayUse(provider, { project_id: project!.id });
      return [{ h, provider }];
    } catch {
      return [];
    }
  });
}

// "/helper <who> <task>": the user picks the helpers and the task instead of leaving it to the main model. <who> is a
// name, "name*3" (that helper three times at once), several of those joined with commas, or "all" (every helper once);
// each task gets the same text. Only project chats act on it; anywhere else it is plain text and the model knows
// nothing about helpers.
export function helperCommand(text: string): { spec: string; task: string } | null {
  const m = /^\s*\/helper(?:\s+(\S+)(?:\s+([\s\S]*\S))?)?\s*$/i.exec(text);
  return m ? { spec: (m[1] ?? '').toLowerCase(), task: m[2] ?? '' } : null;
}

// "/helpers <n> <request>": the main model may start up to n helper tasks for this request instead of AUTO_TASKS.
export function helpersCommand(text: string): { n: number; request: string } | null {
  const m = /^\s*\/helpers(?:\s+(\d+)(?:\s+([\s\S]*\S))?)?\s*$/i.exec(text);
  return m ? { n: Number(m[1] ?? 0), request: m[2] ?? '' } : null;
}

// The helper behind each task of a <who>, in order: "reader*2,writer" gives reader, reader, writer. Nothing when it
// names a helper that is not there, asks for a count under 1, or adds up to more than MAX_USER_TASKS.
export function helperTasks(spec: string, names: string[]): string[] | undefined {
  const out: string[] = [];
  for (const item of spec.split(',')) {
    const m = /^([a-z0-9_-]+)(?:\*(\d{1,2}))?$/.exec(item);
    const times = Number(m?.[2] ?? 1);
    const who = m?.[1] === 'all' ? names : m && names.includes(m[1]) ? [m[1]] : undefined;
    if (!who || times < 1) return;
    for (let i = 0; i < times; i++) out.push(...who);
  }
  return out.length <= MAX_USER_TASKS ? out : undefined;
}

// A /helper or /helpers that cannot run is refused before anything is saved or sent, saying what would work.
export function checkHelperCommand(conv: Pick<ConversationRow, 'project_id'>, text: string) {
  const one = conv.project_id ? helperCommand(text) : null;
  const many = conv.project_id ? helpersCommand(text) : null;
  if (!one && !many) return;
  const names = usableHelpers(get<ProjectRow>('SELECT * FROM projects WHERE id = ?', conv.project_id!)).map((x) => x.h.name);
  if (!names.length) throw new HttpError(400, "This project has no helper chats can use: add one in the project's Helpers panel.");
  if (one && (!one.task || !helperTasks(one.spec, names)))
    throw new HttpError(
      400,
      `Use /helper <name> <task>. Helpers here: ${names.join(', ')}. Several: /helper ${names.slice(0, 2).join(',')} <request> or /helper all <request>, and the AI writes each its own task (up to ${MAX_USER_TASKS} tasks in all).`,
    );
  if (many && (!many.request || many.n < 1 || many.n > MAX_USER_TASKS))
    throw new HttpError(400, `Use /helpers <1 to ${MAX_USER_TASKS}> <request>: the AI may start up to that many helper tasks for the request.`);
}

// "reader ×2, writer": who a list of helper names stands for, in the prompt and in messages to the model.
const describe = (list: string[]) =>
  [...new Set(list)]
    .map((n) => {
      const times = list.filter((x) => x === n).length;
      return times > 1 ? `${n} ×${times}` : n;
    })
    .join(', ');

// At most `size` of the items run at once; the others start as earlier ones finish.
async function pool<T>(items: T[], size: number, each: (item: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        await each(items[i], i);
      }
    }),
  );
}

// The delegate tool of a project chat and its part of the system prompt; nothing when no helper is usable.
// `parent` is the provider the main model runs on: a cloud helper under a local main model asks first, since project
// files would leave the computer. `userText` is the message this reply answers: a /helper or /helpers in it lifts the
// limit on helper tasks. "/helper <name> <task>" runs that task as written: `forced` is the first round's delegate call.
// With several names the user picks the helpers and the model writes each one its own task from the message.
export function helperTools(projectId: string, parent: ProviderRow, userText = ''): { entries: [string, Entry][]; prompt: string; forced?: { helper: string; task: string }[] } {
  const project = get<ProjectRow>('SELECT * FROM projects WHERE id = ?', projectId);
  const helpers = usableHelpers(project);
  if (!project || !helpers.length) return { entries: [], prompt: '' };
  const names = helpers.map((x) => x.h.name);
  const pick = (name: string) => helpers.find((x) => x.h.name === name);
  // Helper tasks this reply may start: only what the user asked for lifts AUTO_TASKS, so the model alone never runs up the bill.
  const one = helperCommand(userText);
  const asked = one?.task ? helperTasks(one.spec, names) : undefined;
  const many = helpersCommand(userText);
  const forced = asked?.length === 1 ? [{ helper: asked[0], task: one!.task }] : undefined;
  const left = asked && asked.length > 1 ? [...asked] : undefined; // picks the model has not handed a task to yet
  const picked = left && describe(left);
  const budget = left ? left.length : !forced && many?.n && many.request ? Math.min(many.n, MAX_USER_TASKS) : AUTO_TASKS;
  let used = 0;
  const failed = new Map<string, string>(); // helpers that failed in this reply, and why: not used again

  const entry: Entry = {
    def: {
      type: 'function',
      function: {
        name: 'delegate',
        description: `Hand tasks to helper models. Each helper reads the project files itself (it cannot create or change them) and returns text to you. Split the work: each task is one helper's own part, never the user's whole message copied to several helpers (tasks with the same text are refused). Up to ${budget} tasks per call, ${MAX_PARALLEL} run at the same time.`,
        parameters: {
          type: 'object',
          properties: {
            tasks: {
              type: 'array',
              minItems: 1,
              maxItems: budget,
              items: {
                type: 'object',
                properties: {
                  helper: { type: 'string', enum: names },
                  task: { type: 'string', description: "Only this helper's part of the work, written to stand alone: it does not see this conversation. Name the files, say exactly what to do and the form of answer you want." },
                },
                required: ['helper', 'task'],
              },
            },
          },
          required: ['tasks'],
        },
      },
    },
    approvalKey: (a) => {
      if (parent.location === 'cloud') return null; // the chat already goes to the cloud
      const cloud = tasksOf(a).flatMap((t) => {
        const x = pick(t.helper);
        return x?.provider.location === 'cloud' ? [`${x.provider.id}/${x.h.model}`] : [];
      });
      return cloud.length ? `delegate:${[...new Set(cloud)].sort().join(',')}` : null;
    },
    run: async (a, signal, progress) => {
      const tasks = tasksOf(a);
      if (!tasks.length || tasks.length > budget) return { ok: false, text: `Give 1 to ${budget} tasks.` };
      const bad = tasks.find((t) => !pick(t.helper) || !t.task);
      if (bad) return { ok: false, text: pick(bad.helper) ? 'Each task needs its text.' : `No helper "${bad.helper}". Helpers: ${names.join(', ')}` };
      // The model splits the user's request between helpers; one sentence pasted to all of them wastes every helper's tokens.
      if (new Set(tasks.map((t) => t.task.replace(/\s+/g, ' ').toLowerCase())).size < tasks.length)
        return { ok: false, text: "Two tasks have the same text. Give each helper only its own part of the work, written to stand alone (not the user's whole message), and call delegate again." };
      // When the user picked the helpers, only those run, each as many times as it was named.
      const rest = left && [...left];
      const extra =
        rest &&
        tasks.find((t) => {
          const i = rest.indexOf(t.helper);
          if (i >= 0) rest.splice(i, 1);
          return i < 0;
        });
      if (extra) return { ok: false, text: `The user picked ${picked} for this message, so "${extra.helper}" gets no ${left!.includes(extra.helper) ? 'more tasks' : 'task'}. Give each picked helper one task of its own.` };
      const down = tasks.find((t) => failed.has(t.helper));
      if (down) return { ok: false, text: `Helper "${down.helper}" failed earlier in this reply (${failed.get(down.helper)}): do not use it again, do that part yourself.` };
      if (used + tasks.length > budget)
        return { ok: false, text: `Helper limit reached (${budget} tasks in this reply): do the rest yourself. If more help is needed, tell the user they can allow more with "/helpers <number> <request>".` };
      used += tasks.length;
      if (rest) left!.splice(0, left!.length, ...rest);
      const live: NonNullable<ToolCall['helpers']> = tasks.map((t, i) => ({ helper: t.helper, model: pick(t.helper)!.h.model, ok: false, ms: 0, running: true, step: i < MAX_PARALLEL ? 'starting' : 'waiting' }));
      const report = () => progress?.({ helpers: live.map((x) => ({ ...x })) });
      report();
      const runs: Run[] = [];
      await pool(tasks, MAX_PARALLEL, async (t, i) => {
        const x = pick(t.helper)!;
        const r: Run = signal.aborted
          ? { helper: x.h.name, model: x.h.model, ok: false, ms: 0, text: 'Stopped.' }
          : await runHelper(x.h, x.provider, project, t.task, signal, (step, tokens) => {
              Object.assign(live[i], { step, tokens: tokens || undefined });
              report();
            });
        const { text: _, ...done } = r;
        live[i] = done;
        report();
        runs[i] = r;
      });
      // A helper that failed is not waited for or asked again: the main model carries on with the rest by itself.
      const lost = signal.aborted ? [] : runs.filter((r) => !r.ok); // Stop ends the whole reply, so it is no failure to carry on from
      for (const r of lost) failed.set(r.helper, r.text.split('\n')[0].slice(0, 160));
      const note = lost.length
        ? `\n\n${lost.length === runs.length ? 'No helper answered' : 'Some helpers failed'}: do not wait for them or retry them. Do the missing part yourself with the project tools (project_search, project_read), and say in your answer what a helper could not do.`
        : '';
      return {
        ok: runs.some((r) => r.ok),
        text: runs.map((r, i) => `## Task ${i + 1} · ${r.helper}${r.ok ? '' : ' (failed)'}\n${r.text}`).join('\n\n') + note,
        helpers: runs.map(({ text: _, ...r }) => r),
      };
    },
  };

  // Model-facing.
  const prompt = [
    '# Helpers',
    `You can hand work to these helper models with the delegate tool. A helper reads the project files itself (it cannot create or change them) and returns text to you, not to the user. Tasks in one call run at the same time.`,
    // What the model needs to write a task for each: what it runs on, what it is for, and what it was already told.
    ...helpers.map(({ h, provider }) =>
      [
        `- ${h.name}: model ${h.model} (${provider.location === 'local' ? 'on this computer' : 'cloud'})`,
        h.when && `use it for: ${h.when}`,
        h.instructions && `it already follows these instructions: "${h.instructions.length > 300 ? `${h.instructions.slice(0, 300)}…` : h.instructions}"`,
        noTools.has(`${provider.id}/${h.model}`) && 'last time its model wrote tool calls as text and read no files, so prefer another helper',
      ]
        .filter(Boolean)
        .join('; '),
    ),
    picked
      ? `For this message the user picked these helpers: ${picked}. Call delegate once with exactly one task for each of them. Split the user's message: write each task for that helper alone (it does not see this chat), with only its part, the files to read, what to do and the form of the answer. Do not do their parts yourself and do not use other helpers.`
      : budget === AUTO_TASKS
        ? `Start at most ${AUTO_TASKS} helper tasks in one reply on your own: every task costs the user tokens. If more would help, say so and let the user allow it with "/helpers <number> <request>".`
        : `The user allowed up to ${budget} helper tasks for this reply: use as many as the work needs and no more. One helper may take several tasks.`,
    'The user can also run a helper themselves by starting a message with "/helper <name> <task>". That delegate call is then already made and its result is in the conversation: answer from it, and do not run the same task again.',
    'When the user names several helpers or parts ("reader summarises chapter 1 and writer makes a quiz"), split it: every task holds only that helper\'s part and stands alone, e.g. reader gets "Summarise chapter 1 of notes.md in 5 bullet points" and writer gets "Write 5 multiple-choice questions on chapter 1 of notes.md, with the answers". Never send the user\'s whole sentence to two helpers.',
    'If a helper fails, do not wait for it or retry it: do that part yourself with the project tools and say what the helper could not do.',
    'Use a helper when its description fits, for example to read many or long files. A helper does not see this conversation, so write each task to stand alone: the file paths, the question and the form of answer you want. Check what helpers return before relying on it, and write the final answer yourself.',
    'In your answer give the user the result only: do not mention helpers or say which helper did which part. Name a helper only when something went wrong with it (it failed, or what it returned could not be used).',
  ].join('\n');
  return { entries: [['delegate', entry]], prompt, forced };
}
