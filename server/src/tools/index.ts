import type { ChatCompletionContentPartImage, ChatCompletionTool } from 'openai/resources/chat/completions';
import { get, run } from '../core/db.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { connect, isLocalMcp, listServers, offTools, resultText } from './mcp.ts';
import { hiddenSearchTools } from './search.ts';
import { readSkillFile, runSkillScript, scanSkills, skillAllowedIn } from './skills.ts';
import { argsProblem } from '../agent/repair.ts';

export interface ToolCall {
  id: string;
  name: string;
  args: string; // raw JSON string from the model
  status: 'pending' | 'running' | 'done' | 'error' | 'denied';
  result?: string;
  extra?: unknown; // provider extras (e.g. Gemini thought signatures) that must be echoed back
  startedAt?: number; // when it started running (after approval)
  ms?: number; // how long it ran
  file?: { id: string; path: string }; // a project file the call created, for the chat to link to
  shot?: string; // the upload id of the picture the call showed the model (screenshot): a thumbnail on its step
  pointer?: [number, number]; // a browser step: where it clicked or typed on `shot`, as parts of its width and height (agent/browser.ts)
  once?: boolean; // its approval was asked before a /plan task's plan was OK'd (PLAN_KEY): no "Always" on its card
  risky?: boolean; // a command asked only because it may do damage (models/decision.ts commandRisk)
  firstTest?: 'early' | 'locked'; // asked because of /first-test: code before a failing test, or a change to a locked test (agent/test-first.ts)
  autoApproved?: boolean; // ran without asking: Auto edits and it is low risk
  note?: string; // a sentence a browser subagent wrote before this call: only in older chats
  // id: the helper's, kept for a follow-up (`continue`, then `continues`); usage: its tokens and cost; window: its context size
  sub?: {
    id?: string;
    model: string;
    providerKind?: 'openai' | 'anthropic' | 'gemini' | 'llamacpp' | 'sdcpp';
    mode?: 'read' | 'write' | 'browser';
    steps: ToolCall[];
    usage?: { prompt: number; cached: number; out: number; usd: number; savedUsd?: number; last?: number };
    cacheAt?: number;
    cacheDropped?: boolean;
    window?: number;
    continues?: boolean;
  }; // a sub_agent call: its helper's model, mode and steps so far, for the run panel's Helpers tab (agent/sub.ts)
}

// One model turn: the text it wrote, then the tools it called (empty for the final answer).
export interface Round {
  content: string;
  calls: ToolCall[];
  reasoning?: string; // this turn's thinking, so the UI can show it between tool calls
  thinkMs?: number; // how long that thinking took
  said?: string[]; // an agent run: what the user said while it worked, given to the model before this turn
}

type Args = Record<string, unknown>;
// image: shown to the model in a message after the tool results (a tool result itself can only be text).
// picture: a JPEG for the user only (the step's thumbnail and the run panel's Browser tab), never sent to the model.
export type ToolResult = { ok: boolean; text: string; image?: ChatCompletionContentPartImage; images?: ChatCompletionContentPartImage[]; shot?: string; picture?: Uint8Array; pointer?: ToolCall['pointer']; file?: ToolCall['file']; args?: string; running?: boolean }; // args: what the call is kept as (todo_write's resolved list); running: it goes on in the background (sub_agent)
export interface Entry {
  def: ChatCompletionTool;
  approvalKey: (args: Args) => string | null; // null = safe, runs without asking
  parallel?: boolean; // it only reads and never asks: calls next to each other in one turn run at the same time (generate.ts)
  readOnly?: boolean; // explicit read-only hint for plan-mode gating even when approval is 'all'
  // `update`: a long call says how far it is (fields of its ToolCall, sent to the page at once)
  run: (args: Args, signal: AbortSignal, update?: (patch: Partial<ToolCall>) => void) => Promise<ToolResult>;
}

export interface Toolset {
  defs: ChatCompletionTool[];
  prompt: string; // appended to the system prompt
  entries: Map<string, Entry>;
  errors: string[]; // MCP servers that failed to connect
  skillLines: { name: string; line: string }[]; // each enabled skill's line in `prompt`, for the context breakdown
  mcpInstructions?: { name: string; text: string }[]; // server-provided instructions from connected MCP servers
  slim?: Set<string>; // the tools sent as a name and a line (slimTools)
}

const MAX_RESULT = 50_000;
// Past this many characters of argument schemas, MCP tools go to the model as a name and a line, and tool_schema gives a
// tool's arguments when it is about to be used: their schemas otherwise ride along with every step of every run.
export const MCP_LAZY = { chars: 4000 }; // an object so a test can lower it

// The app's own tools that most requests never use and that take the most room: sent the same way while Settings → Tool
// permissions → "Load tools when needed" is on. What a reply lives on (files, commands, search, a notebook's sources,
// finish) is always sent whole. The list of tools stays the same during a reply, so providers keep it cached.
const DEFERRED = new Set([
  'app_smoke_run', 'command_remove', 'app_help', 'skill_create', 'skill_write',
  'nb_read', 'nb_search', 'nb_ask', 'nb_note', 'nb_note_edit', 'nb_find_sources', 'nb_add_source', 'nb_tick', 'nb_studio',
  'studio_create', 'notebook_create_note', 'notebook_find_sources',
  'create_file', 'project_create_file', 'project_edit_file', 'project_replace', 'image_create', 'video_create',
]);
const MIN_SAVED = 2000; // characters: under this the extra round costs more than it saves
export const lazyTools = () => getSetting('tools_lazy') !== '0';
export const setLazyTools = (on: boolean) => setSetting('tools_lazy', on ? null : '0');

// OpenAI function names: ^[a-zA-Z0-9_-]{1,64}$, and they must be unique.
function fnName(raw: string, taken: Map<string, Entry>) {
  const base = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}_${i}`;
  return name;
}

// `agent`: an agent run, the only place skill scripts run (skill_run), and where it may make skills of its own: skill
// tools are there even before the first skill, and a skill made during the run is found by name.
// `only`: the skills this chat may use (a notebook chat: the ones the user named with /name); others are left out.
// `mcp`: false leaves the MCP servers out (a notebook chat answers from its sources, not the web).
// `search`: the run has web_search (tools/search.ts), so the MCP tools in its engine lists marked hide are left out: the
// model searches through it, which moves on when one is out of credit.
// An agent run's `approval` and `mustPlan` (agent/tools.ts) hold MCP tools and skill scripts as they hold run_command:
// "Never ask" asks nothing, and until a /plan task's plan is OK'd every one not marked read-only asks (PLAN_KEY). An MCP
// tool its server marks read-only (readOnlyHint: searches, page reads) follows the approval mode even then: looking around
// is how the plan gets written.
type ApprovalSrc = 'ask' | 'edits' | 'all' | (() => 'ask' | 'edits' | 'all');
const approvalOf = (a: ApprovalSrc) => (typeof a === 'function' ? a() : a);

// Model-facing: a skill's description in a chat's list, cut after its last whole sentence within CHAT_LINE characters
// (the start says what it does; the rest is mostly when not to use it). Cut mid-sentence when no sentence ends early enough.
const CHAT_LINE = 220;
export function chatLine(description: string) {
  const d = description.replace(/\s+/g, ' ').trim();
  if (d.length <= CHAT_LINE) return d;
  const head = d.slice(0, CHAT_LINE);
  const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('; '), head.lastIndexOf('? '));
  return end >= 60 ? head.slice(0, end + 1) : `${head.replace(/\s+\S*$/, '')}…`;
}

export async function buildToolset(
  agent: false | { approval: ApprovalSrc; mustPlan: boolean; workspaceDirs?: string[] } = false,
  only?: Set<string>,
  mcp = true,
  invoked?: Set<string>,
  search = false,
  localOnly = false,
): Promise<Toolset> {
  const hidden = search || localOnly ? hiddenSearchTools() : new Set<string>();
  const asks = (key: string, readOnly = false) => (agent && agent.mustPlan && !readOnly ? PLAN_KEY + key : agent && approvalOf(agent.approval) === 'all' ? null : key);
  const entries = new Map<string, Entry>();
  const errors: string[] = [];
  const mcpInstructions: { name: string; text: string }[] = [];
  const mcpNames = new Set<string>();

  await Promise.all(
    listServers()
      .filter((s) => s.enabled && mcp && (!localOnly || isLocalMcp(s)))
      .map(async (s) => {
        try {
          const { client, tools, instructions } = await connect(s);
          if (instructions) mcpInstructions.push({ name: s.name, text: `- ${s.name}: ${instructions}` });
          const off = offTools(s);
          for (const t of tools.filter((x) => !off.has(x.name) && !hidden.has(`${s.id}:${x.name}`))) {
            const name = fnName(`mcp__${s.name}__${t.name}`, entries);
            mcpNames.add(name);
            entries.set(name, {
              def: { type: 'function', function: { name, description: `[MCP ${s.name}] ${t.description ?? ''}`.slice(0, 1024), parameters: t.inputSchema } },
              readOnly: t.annotations?.readOnlyHint === true,
              approvalKey: () => asks(name, t.annotations?.readOnlyHint === true),
              run: async (args, signal) => {
                const r = await client.callTool({ name: t.name, arguments: args }, undefined, { signal, timeout: 300_000 });
                return { ok: !r.isError, text: resultText(r.content) || JSON.stringify(r.structuredContent ?? '') };
              },
            });
          }
        } catch (err) {
          errors.push(`MCP "${s.name}" could not connect: ${(err as Error).message}`);
        }
      }),
  );

  const mode: 'agent' | 'chat' = agent ? 'agent' : 'chat';
  const allowed = scanSkills().filter((s) => skillAllowedIn(s, mode));
  const callable = only ? allowed.filter((s) => only.has(s.name)) : allowed.filter((s) => !s.manual || invoked?.has(s.name));
  const catalog = only ? callable : allowed.filter((s) => !s.manual);
  // a chat gets each description cut to its first sentences (it is sent with every message); an agent run, which picks
  // skills for long jobs and pays for a wrong pick in many steps, gets them whole
  const skillLines = catalog.map((s) => ({ name: s.name, line: `- ${s.name}: ${agent ? s.description : chatLine(s.description)}` }));
  let prompt = '';
  if (callable.length || agent) {
    const names = callable.map((s) => s.name);
    const pick = (a: Args) => {
      const s = callable.find((x) => x.name === a.skill) ?? (agent ? scanSkills().find((x) => skillAllowedIn(x, 'agent') && x.name === a.skill) : undefined);
      if (!s) throw new Error(`No skill named "${String(a.skill)}". Skills: ${names.join(', ')}`);
      return s;
    };
    // an agent may name a skill it made after this list was taken
    const skillProp = agent ? { type: 'string', description: `Skill name: ${names.join(', ') || 'one you made with skill_create'}` } : { type: 'string', enum: names, description: 'Skill name' };
    entries.set('skill_read', {
      def: {
        type: 'function',
        function: {
          name: 'skill_read',
          description: 'Read a skill. Without path: returns its file list and SKILL.md. With path: reads that file (or lists that folder) inside the skill.',
          parameters: { type: 'object', properties: { skill: skillProp, path: { type: 'string', description: 'Path relative to the skill folder, e.g. references/api.md' } }, required: ['skill'] },
        },
      },
      approvalKey: () => null, // read-only, confined to the skill folder
      run: async (a) => ({ ok: true, text: readSkillFile(pick(a), a.path ? String(a.path) : undefined) }),
    });
    if (agent) entries.set('skill_run', {
      def: {
        type: 'function',
        function: {
          name: 'skill_run',
          description: 'Run a script from a skill folder (python, node, powershell, bash, cmd by extension). Working directory is the skill folder by default (or the workspace folder when cwd="workspace"). SKILL_DIR and WORKSPACE_DIR env vars are set when applicable. Returns exit code, stdout, stderr.',
          parameters: {
            type: 'object',
            properties: {
              skill: skillProp,
              script: { type: 'string', description: 'Script path relative to the skill folder, e.g. scripts/convert.py' },
              args: { type: 'array', items: { type: 'string' }, description: 'Command-line arguments' },
              cwd: { type: 'string', enum: ['skill', 'workspace'], description: 'Working directory: "skill" (default, the skill folder) or "workspace" (the project folder). SKILL_DIR and WORKSPACE_DIR env vars are always set when applicable.' },
            },
            required: ['skill', 'script'],
          },
        },
      },
      approvalKey: (a) => {
        const script = String(a.script ?? '');
        const cwdSuffix = a.cwd === 'workspace' ? ':workspace' : '';
        if (/\.(bat|cmd)$/i.test(script)) {
          const argKey = JSON.stringify(Array.isArray(a.args) ? a.args.map(String) : []);
          return `${PLAN_KEY}skill_run:${String(a.skill)}/${script}${cwdSuffix}:${argKey}`;
        }
        return asks(`skill_run:${String(a.skill)}/${script}${cwdSuffix}`);
      },
      run: async (a, signal) =>
        runSkillScript(pick(a), String(a.script), Array.isArray(a.args) ? a.args.map(String) : [], signal, {
          workspaceDirs: agent.workspaceDirs,
          cwd: a.cwd === 'workspace' ? 'workspace' : 'skill',
        }),
    });
    // Model-facing. Small local models skip steps and guess arguments unless told plainly, so the rules are explicit; a
    // chat, which cannot run scripts, gets them in one paragraph (half the tokens) since it reads and follows only.
    if (catalog.length && !agent) {
      prompt = [
        '# Skills',
        "A skill is a folder of expert instructions (SKILL.md) for one kind of task; following one gives far better results than working from memory. If a skill below is for the kind of task asked (its description names it; a skill for answering or searching does not fit making or editing a file), call skill_read(skill) and read the whole SKILL.md before anything else, then do its steps in order: its rules override your habits. Open a file it points to with skill_read(skill, path) when it applies to this request. This chat cannot run a skill's scripts: do the rest, and tell the user to run the task in the Agent or give the exact command. If none fits, answer normally without mentioning skills; name a skill only if you read it with skill_read in this reply.",
        '',
        'Available skills (name: what it does and when to use it):',
        ...skillLines.map((s) => s.line),
      ].join('\n');
    } else if (catalog.length) {
      prompt = [
        '# Skills',
        'A skill is a folder of expert instructions (SKILL.md) for one kind of task, with optional scripts/, references/ and assets/. Following a skill gives far better results than working from memory.',
        '',
        'How to use skills:',
        '1. Pick: before answering, compare the request with the descriptions below. Use a skill when it is for the kind of task asked (a skill for answering or searching does not fit making or editing a file). If none fits, answer normally without mentioning skills.',
        '2. Read first: call skill_read(skill) and read the whole SKILL.md before doing anything else. Do not start the task from the description alone.',
        '3. Follow it: do the steps in the order SKILL.md gives them. Its rules ("always", "never", "must", formats, file names) override your own habits.',
        '4. Open what it points to: when SKILL.md says to read a file for your case (references/…, a template, a schema), read it with skill_read(skill, path). Skip files that are not relevant to this request.',
        '5. Scripts: run them with skill_run exactly as SKILL.md shows. If the arguments are unclear, read the script with skill_read or run it with --help first; never invent options.',
        '6. Check results: read the script output. If it failed, read the error, fix the cause (arguments, input file, missing step) and retry; do not report success you have not seen.',
        '7. When unsure what the skill wants, re-read the relevant part of SKILL.md instead of guessing.',
        '8. If you used a skill, say briefly which one and what you did; do not paste the whole SKILL.md, and do not name a skill you did not read.',
        '',
        'Available skills (name: what it does and when to use it):',
        ...skillLines.map((s) => s.line),
      ].join('\n');
    }
  }

  if (mcpInstructions.length) {
    const mcpBlock = ['# MCP server instructions', ...mcpInstructions.map((m) => m.text)].join('\n');
    prompt = [prompt, mcpBlock].filter(Boolean).join('\n\n');
  }

  const lazy = JSON.stringify([...mcpNames].map((n) => fnOf(entries.get(n)!)?.parameters)).length > MCP_LAZY.chars;
  const ts: Toolset = { defs: [...entries.values()].map((e) => e.def), prompt, entries, errors, skillLines, mcpInstructions };
  if (lazy) slimTools(ts, mcpNames);
  return ts;
}

const fnOf = (e: Entry) => ('function' in e.def ? e.def.function : null);
// additionalProperties: llama.cpp holds a call to the schema it was sent, and would allow only {} without it
const slimDef = (name: string, e: Entry): ChatCompletionTool => ({
  type: 'function',
  function: { name, description: `${chatLine(fnOf(e)?.description ?? '')} Arguments: call tool_schema first.`, parameters: { type: 'object', properties: {}, additionalProperties: true } },
});

// Sends these tools as a name and a line. The full schema stays on the entry: a call is checked against it.
function slimTools(ts: Toolset, names: Set<string>) {
  ts.slim = new Set([...(ts.slim ?? []), ...names]);
  ts.defs = ts.defs.map((d) => ('function' in d && names.has(d.function.name) ? slimDef(d.function.name, ts.entries.get(d.function.name)!) : d));
  if (!ts.entries.has('tool_schema')) withEntries(ts, [['tool_schema', schemaTool(ts.entries)]]);
}

export function deferTools(ts: Toolset) {
  const saved = (n: string) => JSON.stringify(ts.entries.get(n)!.def).length - JSON.stringify(slimDef(n, ts.entries.get(n)!)).length;
  const names = [...DEFERRED].filter((n) => ts.entries.has(n) && saved(n) > 0);
  if (names.reduce((t, n) => t + saved(n), 0) > MIN_SAVED) slimTools(ts, new Set(names));
}

const schemaText = (name: string, e: Entry) => `${name}: ${fnOf(e)?.description ?? ''}\nArguments (JSON schema): ${JSON.stringify(fnOf(e)?.parameters ?? {})}`;

function schemaTool(entries: Map<string, Entry>): Entry {
  return {
    def: {
      type: 'function',
      function: {
        name: 'tool_schema',
        description: 'The full description and arguments of tools that are listed without them ("call tool_schema first"). Call it once with every such tool you are about to use, then call them as it says.',
        parameters: { type: 'object', properties: { tools: { type: 'array', items: { type: 'string' }, description: 'Tool names, as listed' } }, required: ['tools'] },
      },
    },
    approvalKey: () => null,
    parallel: true,
    run: async (a) => {
      const asked = (Array.isArray(a.tools) ? a.tools : [a.tools]).map(String);
      const known = asked.filter((n) => entries.has(n));
      const unknown = asked.filter((n) => !entries.has(n));
      if (!known.length) return { ok: false, text: `No tool named ${unknown.join(', ') || '(none)'}. Tools: ${[...entries.keys()].join(', ')}` };
      const shown = known.map((n) => schemaText(n, entries.get(n)!));
      return { ok: true, text: `${shown.join('\n\n')}${unknown.length ? `\n\nNo tool named ${unknown.join(', ')}.` : ''}` };
    },
  };
}

// Adds tools that are not MCP or skills (e.g. the project's) to a toolset, or makes one from them.
export function withEntries(ts: Toolset | null, extra: [string, Entry][]): Toolset | null {
  if (!extra.length) return ts;
  const out: Toolset = ts ?? { defs: [], prompt: '', entries: new Map(), errors: [], skillLines: [], mcpInstructions: [] };
  for (const [name, e] of extra) {
    out.entries.set(name, e);
    out.defs.push(e.def);
  }
  return out;
}

function parseArgs(raw: string): Args | null {
  try {
    const v = raw.trim() ? JSON.parse(raw) : {};
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

// Key the user approves, or null when the call needs no approval (or can't run anyway).
export function approvalKey(ts: Toolset, c: ToolCall): string | null {
  const e = ts.entries.get(c.name);
  const args = parseArgs(c.args);
  if (!e || !args || argsProblem(e.def, args)) return null; // runTool refuses it and tells the model why
  try {
    return e.approvalKey(args);
  } catch {
    return `${c.name}:${c.args}`; // arguments its key cannot be made from: asked, never Always-allowed by another call
  }
}

export async function runTool(ts: Toolset, c: ToolCall, signal: AbortSignal, update?: (patch: Partial<ToolCall>) => void): Promise<ToolResult> {
  const e = ts.entries.get(c.name);
  if (!e) return { ok: false, text: `No tool named ${c.name}` };
  const args = parseArgs(c.args);
  if (!args) return { ok: false, text: `The arguments are not a valid JSON object: ${c.args}` };
  const problem = argsProblem(e.def, args);
  // called without reading its arguments first: they come with the refusal, so the next call is right
  if (problem) return { ok: false, text: ts.slim?.has(c.name) ? `${problem}\n\n${schemaText(c.name, e)}` : problem };
  try {
    const r = await e.run(args, signal, update);
    return { ...r, text: r.text.length > MAX_RESULT ? `${r.text.slice(0, MAX_RESULT)}\n…[cut]` : r.text };
  } catch (err) {
    return { ok: false, text: (err as Error).message };
  }
}

// --- approvals: the SSE stream waits here until the user clicks Allow/Deny (or disconnects) ---
export type Decision = 'allow' | 'always' | 'deny';
const waiting = new Map<string, (d: Decision) => void>();

export function waitDecision(key: string, signal: AbortSignal): Promise<Decision> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve('deny');
    const stop = () => done('deny');
    const done = (d: Decision) => {
      waiting.delete(key);
      signal.removeEventListener('abort', stop); // a run asks many times on one signal
      resolve(d);
    };
    waiting.set(key, done);
    signal.addEventListener('abort', stop, { once: true });
  });
}

// Whether a reply (its assistant message id) has a tool call waiting for Allow / Deny.
export const awaitsDecision = (replyId: string) => [...waiting.keys()].some((k) => k.startsWith(`${replyId}/`));

// `note`: what the user typed with a No. It goes to the model in the call's result (deniedText), not into the chat.
const denyNotes = new Map<string, string>();
export function decide(key: string, d: Decision, note = ''): boolean {
  const r = waiting.get(key);
  if (r && d === 'deny' && note.trim()) denyNotes.set(key, note.trim());
  r?.(d);
  return !!r;
}
export function deniedText(key: string) {
  const note = denyNotes.get(key);
  denyNotes.delete(key);
  return note ? `The user denied this tool call and said: ${note}` : 'The user denied this tool call.';
}

export const isAlwaysAllowed = (key: string) => !!get('SELECT 1 FROM tool_allow WHERE key = ?', key);
export const allowAlways = (key: string) => void (key.startsWith(PLAN_KEY) || run('INSERT OR IGNORE INTO tool_allow VALUES (?)', key));
// /plan (chat/generate.ts mustPlan): before the user OKs the plan, every change, command and page action asks, whatever the
// approval mode, and "Always" is only this once. A key with this start is never kept.
export const PLAN_KEY = 'plan-first:';
