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
const MAX_TASKS = 3; // per delegate call, run side by side
const MAX_PER_REPLY = 12; // helper tasks per reply of the main model
const MAX_ROUNDS = 8; // tool rounds per task before the helper must answer
const MAX_MS = 5 * 60_000; // per task
const MAX_OUT = 20_000; // characters of a helper's answer passed back
const MAX_LISTED = 300; // files named in the helper's prompt; project_list shows all

export const Helper = z.object({
  name: z.string().regex(/^[a-z0-9_-]{1,40}$/, 'A helper name uses a-z, 0-9, - and _ (up to 40 characters)'),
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
      if (!r.calls.length || last) return done(!!text, text.length > MAX_OUT ? `${text.slice(0, MAX_OUT)}\n…[cut]` : text || 'The helper gave no answer.');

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

// "/helper <name> <task>": the user picks the helper and the task instead of leaving it to the main model.
// Only project chats act on it; anywhere else it is plain text and the model knows nothing about helpers.
export function helperCommand(text: string): { name: string; task: string } | null {
  const m = /^\s*\/helper(?:\s+(\S+)(?:\s+([\s\S]*\S))?)?\s*$/i.exec(text);
  return m ? { name: (m[1] ?? '').toLowerCase(), task: m[2] ?? '' } : null;
}

// A /helper that cannot run is refused before anything is saved or sent, saying what would work.
export function checkHelperCommand(conv: Pick<ConversationRow, 'project_id'>, text: string) {
  const cmd = conv.project_id ? helperCommand(text) : null;
  if (!cmd) return;
  const names = usableHelpers(get<ProjectRow>('SELECT * FROM projects WHERE id = ?', conv.project_id!)).map((x) => x.h.name);
  if (!names.length) throw new HttpError(400, "This project has no helper chats can use: add one in the project's Helpers panel.");
  if (!names.includes(cmd.name) || !cmd.task) throw new HttpError(400, `Use /helper <name> <task>. Helpers here: ${names.join(', ')}.`);
}

// The delegate tool of a project chat and its part of the system prompt; nothing when no helper is usable.
// `parent` is the provider the main model runs on: a cloud helper under a local main model asks first, since project
// files would leave the computer.
export function helperTools(projectId: string, parent: ProviderRow): { entries: [string, Entry][]; prompt: string } {
  const project = get<ProjectRow>('SELECT * FROM projects WHERE id = ?', projectId);
  const helpers = usableHelpers(project);
  if (!project || !helpers.length) return { entries: [], prompt: '' };
  const names = helpers.map((x) => x.h.name);
  const pick = (name: string) => helpers.find((x) => x.h.name === name);
  let used = 0;

  const entry: Entry = {
    def: {
      type: 'function',
      function: {
        name: 'delegate',
        description: `Hand tasks to helper models. Each helper reads the project files itself (it cannot create or change them) and returns text to you. Up to ${MAX_TASKS} tasks per call, run at the same time.`,
        parameters: {
          type: 'object',
          properties: {
            tasks: {
              type: 'array',
              minItems: 1,
              maxItems: MAX_TASKS,
              items: {
                type: 'object',
                properties: {
                  helper: { type: 'string', enum: names },
                  task: { type: 'string', description: 'Everything the helper needs: it does not see this conversation. Name the files, the question and the form of answer you want.' },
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
      if (!tasks.length || tasks.length > MAX_TASKS) return { ok: false, text: `Give 1 to ${MAX_TASKS} tasks.` };
      const bad = tasks.find((t) => !pick(t.helper) || !t.task);
      if (bad) return { ok: false, text: pick(bad.helper) ? 'Each task needs its text.' : `No helper "${bad.helper}". Helpers: ${names.join(', ')}` };
      if (used + tasks.length > MAX_PER_REPLY) return { ok: false, text: `Helper limit reached (${MAX_PER_REPLY} tasks per reply): finish the work yourself.` };
      used += tasks.length;
      const live: NonNullable<ToolCall['helpers']> = tasks.map((t) => ({ helper: t.helper, model: pick(t.helper)!.h.model, ok: false, ms: 0, running: true, step: 'starting' }));
      const report = () => progress?.({ helpers: live.map((x) => ({ ...x })) });
      report();
      const runs = await Promise.all(
        tasks.map(async (t, i) => {
          const x = pick(t.helper)!;
          const r = await runHelper(x.h, x.provider, project, t.task, signal, (step, tokens) => {
            Object.assign(live[i], { step, tokens: tokens || undefined });
            report();
          });
          const { text: _, ...done } = r;
          live[i] = done;
          report();
          return r;
        }),
      );
      return {
        ok: runs.some((r) => r.ok),
        text: runs.map((r, i) => `## Task ${i + 1} · ${r.helper}${r.ok ? '' : ' (failed)'}\n${r.text}`).join('\n\n'),
        helpers: runs.map(({ text: _, ...r }) => r),
      };
    },
  };

  // Model-facing.
  const prompt = [
    '# Helpers',
    `You can hand work to these helper models with the delegate tool. A helper reads the project files itself (it cannot create or change them) and returns text to you, not to the user. Up to ${MAX_TASKS} tasks in one call run at the same time.`,
    ...helpers.map(({ h }) => `- ${h.name} (${h.model})${h.when ? `: ${h.when}` : ''}`),
    'The user can also run a helper themselves by starting a message with "/helper <name> <task>". That delegate call is then already made and its result is in the conversation: answer from it, and do not run the same task again.',
    'Use a helper when its description fits, for example to read many or long files. A helper does not see this conversation, so write each task to stand alone: the file paths, the question and the form of answer you want. Check what helpers return before relying on it, and write the final answer yourself.',
  ].join('\n');
  return { entries: [['delegate', entry]], prompt };
}
