import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { ChatCompletionContentPart, ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { all, get, run, type ConversationRow, type ProviderRow } from '../core/db.ts';
import { HttpError, friendlyError, transient } from '../core/http.ts';
import { activeJob, emit, endJob, rekeyJob, startJob, watch } from '../core/jobs.ts';
import { AUTO, MAX_AUTO_TRIES, coolDown, needOf, rankModels } from '../models/auto.ts';
import { RISKY, SAFE_RISK, asksForSubagents, autoSafeCommands, commandRisk, decideAuto, passagesAnswer, riskyCommand, safeCommand } from '../models/decision.ts';
import { clearModelError, noteModelError } from '../models/model-errors.ts';
import { settingsFor } from '../models/model-settings.ts';
import { EFFORTS, effectiveEffort, effortParams, getProvider, oneLower, listModels, listModelsWithState, type Effort, type ModelInfo } from '../models/providers.ts';
import { ThinkSplitter, isMisroutedProgressNote } from '../models/reasoning.ts';
import { PLAN_KEY, allowAlways, approvalKey, buildToolset, deferTools, deniedText, isAlwaysAllowed, lazyTools, runTool, waitDecision, withEntries, type Entry, type Round, type ToolCall, type Toolset } from '../tools/index.ts';
import { SKILL_TOKEN } from '../tools/skills.ts';
import { AUTO_COMPACT_RATIO, aboutUser, autoCompactRatio, countMessageImages, estMessages, estTokens, shouldAutoCompact, splitContext, styleGuide, sum, toolParts, userPrompt, type ContextParts, type ContextSplit } from './context.ts';
import { createFileTool } from './files.ts';
import { boardPrompt, boardTools } from './boards.ts';
import { chatPictures, folderPictures, imageTool, saveUpload, trevPictures } from './images.ts';
import { videoTool } from './videos.ts';
import { NOT_RUN, midRun, thoughtOf, toApiMessages, toolCallParams } from './history.ts';
import { providerCapabilities } from '../models/vendors.ts';
import { checkCites, flagSuspectCites, getNotebook, notebookContext, notebookTools, withFound, type Cite, type NotebookPlan } from './notebooks.ts';
import { draftOf, fileBudget, fn, getProject, projectContext, projectTools, withProjectImages } from './projects.ts';
import { waitPhase } from './phase.ts';
import { checkPaidRequest, guardOf } from './paid-guard.ts';
import { Params, apiParams, type Settings } from './schema.ts';
import { allMessages, attachmentsOf, collectConversationCommands, collectConversationHelpers, getConversation, insertUser, keepOnlySummary, loadAttachments, setLeaf, updateAgentHidden, view } from './store.ts';
import { WAIT_LEAD, cancelWait, parkRun } from '../agent/waits.ts';
import { jobsIn, movedEnded, movedRunning, readBackground, runningIn } from '../agent/background.ts';
import { cutOff, streamRound, type StreamedRound } from './stream.ts';
import { afterSummary, pathTo } from './tree.ts';
import { studioTool } from './studio.ts';
import { nameChat } from './titles.ts';
import { searchQueries } from '../rag/queries.ts';
import { UI_NOTEBOOK, UI_PROJECT, UI_PROMPT, UI_PROMPT_LAZY, uiFormatTool } from './ui-blocks.ts';
import { screenshotTool } from '../agent/screenshot.ts';
import { browserTools } from '../agent/browser.ts';
import { BROWSER_COMMAND, PLAN_COMMAND } from '../agent/commands.ts';
import { FIRST_TEST_COMMAND, FIRST_TEST_KEY, testFirstFrom } from '../agent/test-first.ts';
import { AFTER_DROP, AGENT_SUMMARY, CLOUD_DROP_KEEP, ENDS_RUN, SUMMARY_LEAD, TODO_NUDGE, ULTRA_PROMPT, ULTRA_SPLIT, agentBudget, agentOptions, agentParts, agentTools, dropOldResults, isCheck, folderRuleItems, pruneOldImages, readOnlyGit, reminder, resolveCommandCwd, today, topLevelFiles, workspaceRoots, todoList, todoNudge, ultraOptions, type SelfCheck, type Todo } from '../agent/tools.ts';
import { mightBlockTool, runPostToolHooks, runPreToolHooks } from '../agent/hooks.ts';
import { NO_NOTEBOOKS, notebookAgentTools, notebooksPrompt } from '../agent/notebooks.ts';
import { findSourcesTool } from './web-research.ts';
import { appAgentTools, appPrompt, appHelpTool, appLine } from '../agent/app.ts';
import { callFromText, canonicalCall, normalizeToolResult } from '../agent/repair.ts';
import { gitDir, markEnd, READ_ONLY_TOOL, snapshot, stepTag } from '../agent/snapshot.ts';
import { existsSync } from 'node:fs';
import { savePlan } from '../agent/plans.ts';
import { SubJobs, subAgentCloseTool, subAgentTool, subAgentWaitTool, type SubRound } from '../agent/sub.ts';
import { WEB_PROMPT, webTools } from '../agent/web.ts';
import { browserChoice, matchModelInfo, planChoice, planEffortChoice, resolveAgentModel, resolveRequestedSubModel, subChoice, subMoreChoices } from '../agent/models.ts';
import { conversationDirs, projectDirs } from '../routes/agent-projects.ts';
import { branchSlug, createWorktrees, worktreeNote } from '../agent/worktree.ts';
import { assertMayUse, localOnlyMode } from './privacy.ts';

// run_command's command, '' when its arguments are not JSON (runTool then refuses it)
const commandOf = (c: ToolCall) => {
  try {
    return String(JSON.parse(c.args || '{}').command ?? '');
  } catch {
    return '';
  }
};
// the folder run_command runs in (its "folder" in a run over several), whose package.json its scripts come from
const commandCwd = (c: ToolCall, folders: string[] | null) => {
  try {
    return resolveCommandCwd(workspaceRoots(folders), JSON.parse(c.args || '{}').folder);
  } catch {
    return undefined; // no folder, or a bad one: runTool reports it
  }
};
const AUTO_COMPACT = 0.5; // an agent task compacts the runs before it once they fill this share of its context budget
const earlierText = (summary: string) => summary && `Earlier conversation (summary, it replaces the messages before it):\n${summary}`;

const convTopLevel = new Map<string, string[]>();
function stableTopLevel(key: string, folders: string[] | null): string[] {
  const hit = convTopLevel.get(key);
  if (hit) return hit;
  const files = topLevelFiles(folders);
  if (convTopLevel.size >= 200) convTopLevel.delete(convTopLevel.keys().next().value!);
  convTopLevel.set(key, files);
  return files;
}

// Drops vendor-specific thinking/signature fields when sending conversation history to a different provider.
function stripForeign(msgs: ChatCompletionMessageParam[]): ChatCompletionMessageParam[] {
  return msgs.map((m) => {
    if (m.role !== 'assistant') return m;
    const copy = { ...m } as ChatCompletionMessageParam & { reasoning_content?: unknown; tool_calls?: Array<{ extra_content?: unknown }> };
    if ('reasoning_content' in copy) delete copy.reasoning_content;
    if (Array.isArray(copy.tool_calls)) {
      copy.tool_calls = copy.tool_calls.map((tc) => {
        if (!('extra_content' in tc)) return tc;
        const { extra_content: _, ...rest } = tc;
        return rest;
      });
    }
    return copy;
  });
}

const MAX_TOOL_ROUNDS = 50; // back-to-back tool rounds before the model must answer with what it has
// A notebook chat: each round sends all the passages found so far again, so a model that keeps reading costs fast.
const NOTEBOOK_TOOL_ROUNDS = 8;
const BOARD_TOOL_ROUNDS = 20; // a generation's agent: look things up, make, look, put right
const MAX_NUDGES = 2; // agent rounds in a row with no tool call that get a reminder, before the run stops
// Model-facing: an agent round that called no tool (layer 3).
// DeepSeek V4.1 Flash wrote a 3.6k answer as text and, reminded, wrote it all again in finish: twice the time and tokens.
const NUDGE = 'You called no tool. If what you just wrote is your answer, call finish with a one-line summary: your text stays the answer, so do not write it again. Otherwise call the tool you need next, or ask_user if you need the user.';
// Text written since the last tool call that is at least this long, and twice the summary or more, is the answer itself
// (Gemini 4 wrote a lecture as text, then finished with "I explained chapter 2": the lecture folded into the steps).
const ANSWER_TEXT = 400;
const DRAFT_ANSWER_TEXT = 120;
// An agent run's answer citing what its nb_ tools read (agent/notebooks.ts): kept as a notebook chat's, so its [n] open
// the passage. None when it cites nothing, so an answer that did not use the notebooks gets no "cites none" warning.
function agentCites(content: string, cites: Cite[]) {
  const found = checkCites(content, cites);
  if (!Object.keys(found.cites).length) return undefined;
  const suspect = flagSuspectCites(content, found.cites, cites);
  // shortcut: tokens from the characters (about 4 each), for the Info panel's line; count them per passage if it matters
  return { tokens: Math.round(cites.reduce((n, c) => n + c.length, 0) / 4), passages: cites.length, ...found, ...(suspect && { suspect }) };
}
// An agent run that has done steps does not end on a provider's passing failure: the request is sent again, waiting
// RETRY_MS, then twice that, then four times (the SDK clients themselves never retry: maxRetries 0).
const API_RETRIES = 5; // waits 2, 4, 8, 16, 32 s: about a minute, what a "high demand" spike at Google usually takes
const RETRY_MS = Number(process.env.AGENT_RETRY_MS ?? 2000);
const REPEATS = 3; // the same call with the same result this many times: the model is told it goes in circles (DeepSeek Harness's repeat-tool-reminder)
const RESUMMARIZE = 5; // steps before a long run may be summarized again: a summary that did not make it short enough is not written on every step
// Model-facing: a tool call whose arguments stopped mid-JSON because the reply hit max_tokens.
const PLAN_EVERY = 12; // steps between the planning rounds of a long run (single-model local thinking fallback)
const MAX_REPLAN = 4; // max enter_plan_mode handbacks per reply before escalating to ask_user
const PLAN_MODE_TOOLS = new Set(['exit_plan_mode', 'enter_plan_mode']);
const PLAN_READ_ONLY_TOOLS = new Set([
  'exit_plan_mode',
  'enter_plan_mode',
  'todo_write',
  'finish',
  'ask_user',
  'ws_list',
  'ws_read',
  'ws_search',
  'project_list',
  'project_search',
  'project_read',
  'project_view_image',
  'source_search',
  'source_read',
  'source_view_page',
  'source_clip',
  'nb_overview',
  'nb_read',
  'nb_search',
  'nb_find_sources',
  'app_overview',
  'app_help',
  'skill_read',
  'ui_format',
  'tool_schema',
  'web_search',
  'web_fetch',
  'browser_open',
  'browser_snapshot',
  'browser_find',
  'browser_inspect',
  'screenshot',
  'command_output',
  'command_wait',
  'command_stop',
  'command_remove',
  'sub_agent_wait',
  'sub_agent_close',
]);

const DUAL_PHASE_PROMPT = `# Dual-phase workflow (Plan <-> Execute)
This run separates planning and execution between two models:
- Plan mode (read-only, planning model):
  - Pure questions, code reviews, or explanations needing no changes: answer directly with finish (do not call exit_plan_mode).
  - Small settled edits or follow-ups: call exit_plan_mode right away with a concise plan.
  - Complex tasks: investigate read-only (ws_list, ws_search, ws_read, read-only git commands, or sub_agent in mode "read"), resolve all design choices (ask_user only for real user forks), then call exit_plan_mode({ plan }) with:
    1. Ordered steps and exact file paths ([NEW] / [MODIFY] / [DELETE]) and symbols.
    2. Cross-file contracts (for multi-file edits): function/method signatures, parameter types and units (e.g. seconds vs progress, radians vs degrees, world vs local), execution/pipeline order, and state ownership.
    3. Verification commands/checks and expected results.
    4. Pitfalls and a short "Re-plan if:" list.
  - Mutating tools (writes, edits, non-read-only commands, write subagents) are refused in plan mode. For /plan tasks awaiting user approval, present the plan via ask_user instead of exit_plan_mode.
- Execution mode (execution model):
  - Carry out the plan in order without re-planning, and run all specified verification checks before finish.
  - Call enter_plan_mode({ reason }) only if the same step fails twice, a plan assumption turns out false, or a new design decision is needed.`;

function planModeBlockReason(c: ToolCall, toolset: Toolset, folders: string[] | null, mustPlan: boolean): string | null {
  if (PLAN_READ_ONLY_TOOLS.has(c.name)) return null;
  if (c.name === 'sub_agent') {
    let mode = 'read';
    try {
      const parsed = JSON.parse(c.args || '{}') as { mode?: unknown };
      if (parsed.mode === 'write') mode = 'write';
      else if (parsed.mode === 'browser') mode = 'browser';
    } catch {
      return null; // let sub_agent report malformed JSON
    }
    if (mode === 'write') {
      return 'Refused in plan mode: write subagents are disabled while planning. Use mode "read" to investigate, or call exit_plan_mode to hand off execution.';
    }
    return null;
  }
  if (c.name === 'run_command') {
    const cwd = commandCwd(c, folders) ?? folders?.[0] ?? '';
    if (readOnlyGit(commandOf(c), cwd)) return null;
    return 'Refused in plan mode: only read-only workspace tools and read-only git commands are allowed while planning. Put build, test, or shell commands in your plan and call exit_plan_mode to run them.';
  }
  if (c.name.startsWith('mcp__')) {
    if (toolset.entries.get(c.name)?.readOnly === true) return null;
    return `Refused in plan mode: mutating MCP tool "${c.name}" cannot run while planning. Finish your read-only investigation and call exit_plan_mode.`;
  }
  return `Refused in plan mode: "${c.name}" can change files or state. Finish your read-only investigation and call ${mustPlan ? 'ask_user (with the full plan in "plan") for user approval' : 'exit_plan_mode with the complete plan to hand off to the execution model'}.`;
}
const CUT_CALL = 'Your reply hit the output limit, so this call arrived cut off and was not run. Send less in one call: write the first part of a long file with ws_write, then add the rest with ws_write append: true.';
const parses = (json: string) => {
  try {
    JSON.parse(json || '{}');
    return true;
  } catch {
    return false;
  }
};
const MAX_RESUMES = 2; // times a reply whose stream the upstream closed early is asked to carry on, before it is left cut off
// Model-facing, first in the system message. Behind the ```ui format (JSON in a code block) and a persona with a fixed
// answer layout, Gemma 4 E4B wrote create_file's arguments as a ```json block 10 times in 10; with this first, 10 real calls.
const TOOL_RULE =
  'When a tool can do what the user asks, call it with a real tool call before you answer. Never write a tool call or its arguments as text or JSON in your answer, and never say something was done unless a tool result says so.';

// Model-facing: what /compact asks for. The reply becomes a 'summary' message that replaces everything before it.
const COMPACT_PROMPT =
  'Summarize our whole conversation so far (including any earlier summary in the system prompt) so that it can replace the full history. ' +
  'Keep: my goals and requests, decisions made, important facts, code, file paths, names and numbers, tool results that matter, and open tasks or next steps. ' +
  'Be concise but complete; use short headings and bullet points. Write in the language of the conversation. Output only the summary.';

// Model-facing: sent after a reply that was cut off by a dropped connection.
const RESUME_PROMPT = 'Your last reply was cut off. Continue exactly where you stopped, without repeating anything and without any preamble.';

// An answer read whole (a summary, a helper's report) without the <think>…</think> part llama.cpp models write in the
// text: `add` takes streamRound's pieces, `done` gives the words and the thinking apart.
const answerOnly = () => {
  const split = new ThinkSplitter();
  let text = '';
  let thought = '';
  const take = (x: { content: string; reasoning: string }) => ((text += x.content), (thought += x.reasoning));
  return {
    add: (c: string, r: string) => (take(split.push(c)), (thought += r)),
    done: () => (take(split.flush()), { text, thought }),
  };
};

const SEES = new Set(['board_look', 'project_view_image', 'source_view_page']);

// The user asking for subagents in a task ("use subagents", "dùng sub-agent"): only then does the agent get sub_agent
// (Ultracode always). A message naming them is put to the decision model, as "build a subagent feature" names them too;
// without one, the words: a verb of using right before them.
// shortcut: "make my harness use subagents" still reads as asked without a decision model; add words if runs miss it.
const SUBAGENT_NAMED = /sub[\s_-]?agents?/i;
// The Subagent model called by name ("cho DeepSeek code phần client"): its family, the first word of its id, asks for
// subagents with no decision model. Not when the run's own model is of that family: the name would mean either.
const familyOf = (model: string) => model.split('/').pop()!.split(/[^a-z]+/i).find((w) => w.length >= 3)?.toLowerCase();
export function namesModel(text: string, sub: string, main: string) {
  const fam = familyOf(sub);
  return !!fam && !main.toLowerCase().includes(fam) && new RegExp(`\\b${fam}\\b`, 'i').test(text);
}
export const SUBAGENT_ASKED =
  /(?:\b(?:use|using|spawn|launch|with|via|delegate(?: to)?|ask|tell|have|open|run|start|send|get)|dùng|xài|sử dụng|gọi|giao(?: việc)?(?: cho)?|chia(?: việc)?(?: cho)?|nhờ|bằng|kêu|mở|bật|bảo|cho|tạo|chạy|khởi chạy|kích hoạt)\s+(?:(?:các|những|nhiều|vài|mấy|\d+|a|some|several|multiple|parallel)\s+){0,2}sub[\s_-]?agents?/i;
// A task about the app itself (its Trevs, notebooks, MCP, skills, Help): only then, or with no folder, does a run get
// app_overview and app_help; a task about skills gets skill_create and skill_write. Their defs go with every round of a run.
// The message is about Trev LLM itself: it names the app, a Trev or MCP. Plain "app", "help" or "settings" are left out:
// while the user codes, "this app" is their own.
export const APP_ASKED = /trev[\s-]?llm|\btrevs?\b|\bmcp\b/i;
export const SKILL_ASKED = /\bskills?\b|skill\.md|kỹ năng/i;

// The files a reply made with create_file and the pictures of image_create: kept as its attachments, so they are deleted
// with it. A picture saved in a Trev is the Trev's file instead.
const created = (rounds: Round[]) =>
  loadAttachments(
    rounds.flatMap((r) => r.calls.flatMap((c) => ((c.name === 'create_file' || c.name === 'image_create' || c.name === 'video_create') && c.status === 'done' && c.file && !get('SELECT 1 FROM project_files WHERE attachment_id = ?', c.file.id) ? [c.file.id] : []))),
  ).map(({ id, name, mime }) => ({ id, name, mime }));

// Streams one assistant reply under `parentId` as SSE:
// start(view) -> (delta* -> [tool* -> round])* -> [error] -> done(view). Tool calls wait for the user's approval.
// With `compact`, the reply is a /compact summary instead (no tools), stored with role 'summary'.
// `res` null: a run going on by itself after a command_wait (agent/waits.ts), with no page asking; one follows it as any.
export async function generate(res: Response | null, conv: ConversationRow, parentId: string, s: Settings, compact?: { instructions: string }) {
  cancelWait(conv.id); // anything the chat does next replaces a run parked there
  const provider = getProvider(s.providerId);
  let history = pathTo(allMessages(conv.id), parentId); // an agent task may first compact the runs before it (compactBefore)
  const first = !compact && history.length === 1 ? history[0] : null; // the chat's first exchange: named after it (titles.ts)

  // The settings a reply with model `m` uses (for "auto", until a model is picked: the defaults for every model).
  const cfgFor = (m: string) => {
    const saved = settingsFor(provider.id, m);
    return { systemPrompt: (s.systemPrompt ?? saved.systemPrompt).trim(), params: Params.parse({ ...saved.params, ...s.params }) };
  };
  const saveCfg = (c: ReturnType<typeof cfgFor>) =>
    run('UPDATE conversations SET system_prompt = ?, params_json = ? WHERE id = ?', c.systemPrompt, JSON.stringify(c.params), conv.id);

  let assistantId = randomUUID();
  let currentParentId = parentId;
  const auto = s.model === AUTO;
  run(
    'INSERT INTO messages (id, conversation_id, parent_id, role, model, auto, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    assistantId, conv.id, currentParentId, compact ? 'summary' : 'assistant', s.model, auto ? 1 : 0, Date.now(),
  );
  const switchedProvider = !!conv.provider_id && conv.provider_id !== provider.id;
  run(
    'UPDATE conversations SET provider_id = ?, model = ?, leaf_id = ?, updated_at = ? WHERE id = ?',
    provider.id, s.model, assistantId, Date.now(), conv.id,
  );
  conv.provider_id = provider.id;
  let cfg = cfgFor(s.model);
  saveCfg(cfg); // what this chat was answered with, kept for reference

  // The reply runs as a job: this request is just its first viewer, leaving the page does not stop it.
  const job = startJob(assistantId, conv.id);
  if (res) watch(job, res);
  const send = (event: string, data: unknown) => emit(job, event, data);
  send('start', view(conv.id));
  const { ac } = job;
  let snapped = false; // an agent run whose folder was saved before it: saved again after, for Undo
  let parked: Record<string, unknown> | null = null; // command_wait's arguments: the run waits on a background command
  let cachedInfos: ModelInfo[] | undefined;
  try {
    await reply();
  } catch (err) {
    // Unexpected failure outside the model call: never leave a job hanging as "active".
    const saved = get<{ content: string; reasoning: string; steps_json: string | null }>(
      'SELECT content, reasoning, steps_json FROM messages WHERE id = ?',
      assistantId,
    );
    if (!saved || (!saved.content && !saved.reasoning && !saved.steps_json)) {
      run('DELETE FROM messages WHERE id = ?', assistantId);
      setLeaf(conv.id, currentParentId);
    }
    send('error', { message: friendlyError(err, provider.name) });
  }
  // before `done`, so the chat list it refreshes shows the new title; Stop, or 30 s, gives up on it
  if (first) await nameChat(conv, first, assistantId, AbortSignal.any([ac.signal, AbortSignal.timeout(30_000)]));
  // without it Undo treats later changes as the run's (snapshot.ts); a chat deleted while it ran has none to keep
  if (snapped && get('SELECT 1 FROM conversations WHERE id = ?', conv.id))
    await markEnd(conv.id, conversationDirs(conv), assistantId).catch((err: Error) => send('error', { message: `The end of this run could not be saved for Undo (${err.message}): Undo will keep the files changed since it started.` }));
  // said too late for any step (no await from here to endJob, after which /say answers 409): the page sends it next
  for (const text of job.inbox.splice(0)) send('unread', { text });
  if (parked && !ac.signal.aborted) park(parked); // before `done`, so the view it sends says the run waits
  endJob(job, () => (get('SELECT 1 FROM conversations WHERE id = ?', conv.id) ? view(conv.id) : null)); // null: chat was deleted meanwhile

  // command_wait: the run goes on by itself, the news as the next message, unless the chat moved on meanwhile
  function park(a: Record<string, unknown>) {
    const dirs = conversationDirs(conv);
    const resume = (text: string) => {
      try {
        const now = getConversation(conv.id);
        if (activeJob(conv.id) || now.leaf_id !== assistantId) return;
        assertMayUse(getProvider(s.providerId), now);
        void generate(null, now, insertUser(now, assistantId, text, []), s).catch(() => undefined);
      } catch {
        // the chat or provider was deleted, or local-only mode blocked it
      }
    };
    try {
      parkRun(conv.id, assistantId, dirs, a, resume);
    } catch {
      // it ended between the call and now: nothing to wait for
      void readBackground(dirs, a.id).then((out) => resume(`${WAIT_LEAD} ${String(a.id)} has ended.\n${out}`), () => undefined);
    }
  }

  // A long conversation: before the next turn (when context hits 90%, AUTO_COMPACT_RATIO), earlier messages are summarized non-destructively.
  // Nothing is deleted: the summary goes between them and the new message (pathTo still reaches them; afterSummary sends from it).
  // On any failure the turn just goes on with the whole history.
  async function compactBefore(path: typeof history, isAgent: boolean) {
    const task = path.at(-1);
    const { summary, rest } = afterSummary(path.slice(0, -1));
    const compactModel = s.model === AUTO ? rest.findLast((m) => m.role === 'assistant' && m.model && m.model !== AUTO)?.model : s.model;
    if (task?.role !== 'user' || rest.length < 2 || !compactModel) return path;
    const lastReply = rest.findLast((m) => m.role === 'assistant' && m.stats_json);
    const lastStats = lastReply?.stats_json
      ? (JSON.parse(lastReply.stats_json) as {
          promptTokens?: number;
          completionTokens?: number;
          lastCompletionTokens?: number;
          context?: {
            system: number;
            userInstructions?: number;
            memory?: number;
            mcp?: number;
            mcpInstructions?: number;
            tools?: number;
            skills?: number;
            chat: number;
            summary?: number;
            project?: number;
            files: number;
            images: number;
          };
        })
      : undefined;
    const ctxParts = lastStats?.context;
    const promptSum = ctxParts
      ? ctxParts.system +
        (ctxParts.userInstructions ?? 0) +
        (ctxParts.memory ?? 0) +
        (ctxParts.mcp ?? 0) +
        (ctxParts.mcpInstructions ?? 0) +
        (ctxParts.tools ?? 0) +
        (ctxParts.skills ?? 0) +
        ctxParts.chat +
        (ctxParts.summary ?? 0) +
        (ctxParts.project ?? 0) +
        ctxParts.files +
        ctxParts.images
      : 0;
    const lastOut = lastStats?.lastCompletionTokens ?? lastStats?.completionTokens ?? 0;
    const lastUsed = lastStats ? (lastStats.promptTokens ?? promptSum) + lastOut : undefined;
    const lastChat = ctxParts ? ctxParts.chat + lastOut : undefined;
    const old = toApiMessages(rest, '', false, !!conv.notebook_id); // earlier answers, without their steps
    const oldImages = old.reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter((p) => p.type === 'image_url').length : 0), 0);
    const estHistory = estMessages(old) + oldImages * 1000 + estTokens(summary);
    cachedInfos ??= await listModels(provider).catch(() => []);
    const i = cachedInfos.find((m) => m.id === compactModel);
    const ctx = i?.loaded[0]?.contextLength ?? i?.maxContext ?? undefined;
    const compactRatio = autoCompactRatio(cfgFor(compactModel).params.auto_compact_pct);
    const cloudCompact = provider.location === 'cloud' && provider.kind !== 'llamacpp';
    if (!shouldAutoCompact({ ctx, lastUsed, lastChat, estHistory, isAgent, agentFallback: agentBudget(undefined, cloudCompact) * AUTO_COMPACT, ratio: compactRatio })) return path;
    send('phase', { label: `Context reached ${Math.round(compactRatio * 100)}%: auto-compacting earlier messages…` });
    try {
      const said = answerOnly();
      const r = await streamRound(
        provider,
        {
          model: compactModel,
          messages: [...(summary ? [{ role: 'system' as const, content: earlierText(summary) }] : []), ...old, { role: 'user', content: COMPACT_PROMPT }],
          stream: true,
          stream_options: { include_usage: true },
          ...apiParams({ ...cfgFor(compactModel).params, json_schema: undefined }, provider),
        } as ChatCompletionCreateParamsStreaming,
        ac.signal,
        () => {},
        said.add,
        { kind: 'compact', conversationId: conv.id, notebookId: conv.notebook_id, explicit: false, bypassScope: assistantId },
      );
      const { text } = said.done();
      if (!text.trim()) return path;
      const id = randomUUID();
      const stats = { auto: true, promptTokens: r.usage?.prompt_tokens, completionTokens: r.usage?.completion_tokens };
      run(
        'INSERT INTO messages (id, conversation_id, parent_id, role, content, model, stats_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id,
        conv.id,
        task.parent_id,
        'summary',
        text.trim(),
        compactModel,
        JSON.stringify(stats),
        task.created_at - 1,
      );
      run('UPDATE messages SET parent_id = ? WHERE id = ?', id, task.id);
      return pathTo(allMessages(conv.id), task.id);
    } catch (err) {
      if (!ac.signal.aborted) send('error', { message: `Could not compact the conversation, so the turn gets all of it: ${friendlyError(err, provider.name)}` });
      return path;
    }
  }

  async function reply() {
    // Run settings → Worktree: the first task makes the run's worktrees, on a branch named after it; with none made
    // (no folder in a git repository) it works in the folders as before
    const wtOpts = conv.agent_dir && !compact && !conv.agent_worktrees ? agentOptions(conv.agent_json) : null;
    if (wtOpts?.worktree) {
      send('phase', { label: 'Making a git worktree for this run…' });
      const task = history.findLast((m) => m.role === 'user')?.content ?? '';
      const made = await createWorktrees(conv.id, projectDirs(conv), branchSlug(task, conv.id.slice(0, 8), wtOpts.worktreePrefix), wtOpts.worktreeBases);
      conv.agent_worktrees = JSON.stringify(made);
      run('UPDATE conversations SET agent_worktrees = ? WHERE id = ?', conv.agent_worktrees, conv.id);
      if (made.length) send('start', view(conv.id));
    }
    const dirs = conversationDirs(conv);
    const hasFolders = dirs.length > 0;
    const folders = hasFolders ? dirs : null;
    const paidWarn = checkPaidRequest(provider, { kind: compact ? 'compact' : 'chat', conversationId: conv.id, isAuto: s.model === AUTO, isExplicit: true, confirmLargePrompt: s.confirmLargePrompt, peekBypass: true }).warning;
    if (paidWarn) send('warning', { message: paidWarn });
    // An agent run: the folder(s) as they are now, so Undo can put back what this reply changes.
    if (hasFolders && !compact) {
      send('phase', { label: 'Saving a snapshot of the folder (for Undo)…' });
      snapped = await snapshot(conv.id, dirs, assistantId).then(
        () => true,
        (err: Error) => (send('error', { message: `No snapshot, so this run cannot be undone: ${err.message}` }), false),
      );
    }
    // After `start`, so the UI shows the reply box while slow MCP servers start up.
    const withTools = (s.tools || !!conv.board_id) && !compact; // a generation's agent is nothing without them
    if (withTools) send('phase', { label: 'Starting tools (MCP, skills)…' });
    // Project chats always get the project file tools ("Tools" in the chat box is for MCP and skills), notebook chats
    // their sources, Studio and notes (no files: what they write stays in the notebook), ordinary chats create_file.
    let info: ModelInfo | undefined; // the answering model, once known: its context size and vision shape the project part
    const cites: Cite[] = []; // a notebook chat: the passages this reply may cite as [n]
    // an agent run's approval mode and limits; agent_dir '' is a run with no folder, in the app only
    // the chat box keeps one level for chats (up to high) and one for agent runs (up to ultra: ultraOptions)
    // Auto: the decision model (models/decision.ts), if one is picked, says what the message needs and how hard it is
    if (s.model === AUTO && !compact) send('phase', { label: 'Auto is picking a model…' });
    const isAgentRun = conv.agent_dir !== null && !compact;
    const decided = s.model === AUTO && !compact ? await decideAuto(history.findLast((m) => m.role === 'user')?.content ?? '', conv, ac.signal) : null;
    // a chat with Auto and no level picked (the chat box's Auto effort): the decision model's, Medium without one
    const level = s.effort ?? (conv.agent_dir === null && s.model === AUTO && !compact ? (decided?.effort ?? 'medium') : undefined);
    const chatLevel = level && EFFORTS.indexOf(level) > EFFORTS.indexOf('high') ? 'high' : level;
    const effort = isAgentRun ? s.agentEffort : chatLevel;
    const planEffort: Effort | undefined = isAgentRun ? (s.planEffort ?? planEffortChoice() ?? undefined) : undefined;
    const opts = isAgentRun ? agentOptions(conv.agent_json) : null;
    const agent = opts && effort === 'ultra' ? ultraOptions(opts) : opts;
    // reads the latest approval mode so switching it in the chat box applies to the next tool call in the active run
    const liveApproval = () => {
      const row = get<{ agent_json: string | null }>('SELECT agent_json FROM conversations WHERE id = ?', conv.id);
      return agentOptions(row ? row.agent_json : conv.agent_json).approval;
    };
    const nbChat = (!!conv.notebook_id || !!conv.board_id) && !agent;
    if (!compact) history = await compactBefore(history, !!agent);
    // /plan: a task the user began with /plan; until a reply of it showed the plan (ask_user's "plan"), every change,
    // command and page action asks the user whatever the approval mode (PLAN_KEY), so the plan is seen before anything
    // changes even when the model does not wait. A reply that finished ends the task.
    // With it, the task's checklist as its last todo_write left them: a call of this reply with only "advance" moves on
    // from it, and finish checks the steps not done (agent/tools.ts).
    let planTask = false;
    let planApproved = false;
    let planPending: { proceedOption?: string; rejectOption?: string } | null = null;
    let todo: Todo[] = [];
    // /browser and /first-test hold for their task too: until a reply that finished it
    let browserTask = false;
    let testTask: Round[] | null = null;
    // every tool call id this chat used: a gateway (DeepSeek through 9Router) sends the same id again in later rounds and
    // replies, and an approval or a saved plan keyed by it then belongs to two calls
    const usedIds = new Set<string>();
    for (const m of history) {
      if (m.role === 'user') {
        if (BROWSER_COMMAND.test(m.content)) browserTask = true;
        if (FIRST_TEST_COMMAND.test(m.content)) testTask = [];
        if (PLAN_COMMAND.test(m.content)) (planTask = true), (planApproved = false), (planPending = null);
        else if (planTask && planPending) {
          const trimmed = m.content.trim();
          const lower = trimmed.toLowerCase();
          const rejected =
            (!!planPending.rejectOption && lower.startsWith(planPending.rejectOption.toLowerCase())) ||
            /\b(change\s+the\s+plan|revise|modify\s+the\s+plan|sửa\s+(lại\s+)?(plan|kế\s+hoạch)|đổi\s+(plan|kế\s+hoạch)|chưa\s+duyệt|không\s+đồng\s+ý)\b/i.test(trimmed);
          const approved =
            !rejected &&
            ((!!planPending.proceedOption && lower.includes(planPending.proceedOption.toLowerCase())) ||
              /^(proceed|yes|ok|okay|go ahead|approved?|lgtm|tiến hành|đồng ý|triển khai|chạy đi|làm đi)\b/i.test(trimmed));
          planApproved = approved;
          planPending = null;
        }
      }
      if (m.role !== 'assistant') continue;
      const done = m.steps_json ? (JSON.parse(m.steps_json) as Round[]) : [];
      testTask?.push(...done);
      for (const c of done.flatMap((r) => r.calls)) {
        usedIds.add(c.id);
        if (c.name === 'todo_write' && c.status === 'done' && parses(c.args)) todo = todoList(JSON.parse(c.args || '{}'), todo) ?? todo;
        if (c.name === 'ask_user' && c.status === 'done' && parses(c.args)) {
          const parsed = JSON.parse(c.args || '{}') as { plan?: unknown; questions?: { options?: unknown[] }[]; options?: unknown[] };
          if (String(parsed.plan ?? '').trim()) {
            const qs = Array.isArray(parsed.questions) ? parsed.questions : [parsed];
            const opts = Array.isArray(qs[0]?.options) ? qs[0].options.map((x) => String(x ?? '').trim()).filter(Boolean) : [];
            planPending = { proceedOption: opts[0], rejectOption: opts[1] };
            planApproved = false;
          }
        }
      }
      const end = m.stats_json ? JSON.parse(m.stats_json).finishReason : undefined;
      if (end === 'stop') {
        browserTask = false;
        testTask = null;
        planTask = planApproved = false;
        planPending = null;
        todo = [];
      }
    }
    const mustPlan = !!agent && planTask && !planApproved;
    const localOnly = localOnlyMode() || !!(conv.project_id && getProject(conv.project_id).local_only);
    // a notebook's or Trev's tools; an agent run may have one of them to read from, besides its folder (write/cost calls
    // follow the run's approval mode, /plan guard, and My notebooks toggle)
    const ATTACHED_WRITES = new Set(['project_create_file', 'project_edit_file', 'project_replace', 'notebook_create_note']);
    const wrapAttached = ([name, entry]: [string, Entry]): [string, Entry] => {
      if (!agent) return [name, entry];
      if (name === 'studio_create') return [name, { ...entry, approvalKey: () => (mustPlan ? `${PLAN_KEY}${name}` : liveApproval() === 'all' ? null : name) }];
      if (ATTACHED_WRITES.has(name)) return [name, { ...entry, approvalKey: () => (mustPlan ? `${PLAN_KEY}${name}` : liveApproval() === 'ask' ? name : null) }];
      return [name, entry];
    };
    const attachedTools = () =>
      (conv.project_id
        ? [...projectTools(conv.project_id, () => info?.vision !== false, assistantId), ...(agent ? [] : [...imageTool(trevPictures(conv.project_id), conv), ...videoTool(trevPictures(conv.project_id), conv)])]
        : conv.notebook_id
          ? [
              ...notebookTools(conv.notebook_id, cites, () => info?.vision !== false, conv),
              ...(agent && !agent.notebooks ? [] : [studioTool(conv.notebook_id, conv.id, () => ({ provider, model }), s.ui, conv)]),
              ...(localOnly ? [] : [findSourcesTool(conv.notebook_id, () => ({ provider, model }))]),
            ]
          : []
      )
        .filter(([name]) => !agent || agent.notebooks || name !== 'notebook_create_note')
        .map(wrapAttached);
    // an agent reads the web, unless nothing may leave this computer (local-only mode, or a local-only Trev attached)
    const web = !!agent && !localOnly;
    // the nb_ tools and their lines are a fifth of a run's prompt: load them only when "My notebooks" is enabled,
    // a notebook is attached, or the run has no folder (app-only run). Avoid keyword-triggered injection mid-chat,
    // which wastes tokens on coding prompts mentioning "quiz"/"studio" and breaks prefix caching.
    const lastUserText = history.findLast((m) => m.role === 'user')?.content ?? '';
    const hasAnyNb = !!get('SELECT 1 FROM notebooks LIMIT 1');
    const nbTools = !!agent && (agent.notebooks || !!conv.notebook_id || (!hasFolders && hasAnyNb));
    // like the browser's: on when the task asks, or once a run of this chat used them
    const usedBefore = (re: RegExp) => history.some((m) => !!m.steps_json && re.test(m.steps_json));
    const appUse = { app: !hasFolders || APP_ASKED.test(lastUserText) || usedBefore(/"app_(overview|help)"/), skill: SKILL_ASKED.test(lastUserText) || usedBefore(/"skill_(create|write)"/) };
    const check: SelfCheck = { note: '', todo, todoLeft: todo.filter((i) => i.status !== 'completed' && i.status !== 'cancelled').length, rejects: 0, maxRejects: 2, ...(agent && testTask && { testFirst: testFirstFrom(testTask, isCheck) }) }; // a note the agent wrote, not yet checked against the sources (agent/tools.ts SelfCheck)
    let trackNbUsage: ((usage: { prompt_tokens: number; completion_tokens: number; cached?: number } | undefined, providerId: string, model: string) => void) | undefined;
    let subRound!: SubRound; // a helper's model request (agent/sub.ts): set below, once the model and its price are known
    const subJobs = new SubJobs(); // this run's subagents working in the background
    let waitingForSubs = false;
    let pendingWaitNote = '';
    const inboxWake = {
      has: () => job.inbox.length > 0,
      listen: (fn: () => void) => (job.inboxListeners.add(fn), () => void job.inboxListeners.delete(fn)),
    };
    const runningTaskCount = () => subJobs.running().length + (hasFolders ? runningIn(dirs).length : 0);
    const waitForSubagents = async (sig: AbortSignal = ac.signal) => {
      if (agent) run('UPDATE messages SET content = ?, steps_json = ? WHERE id = ?', contentOf(), stepsOf(), assistantId);
      waitingForSubs = true;
      if (subJobs.running().length) send('phase', { key: 'sub_wait', label: subJobs.waitLabel(), waiting: 'sub', tasks: runningTaskCount() });
      try {
        await subJobs.wait(sig, inboxWake);
      } finally {
        waitingForSubs = false;
      }
    };
    const planTarget = agent ? (agent.planModel ? { provider, model: agent.planModel } : resolveAgentModel(planChoice(), conv)) : null;
    let dualPhase = false;
    let phase: 'plan' | 'execute' = 'execute';
    let replanCount = 0;
    // Subagents run on the per-run subModel or Roles → Agent's subagent model (a cheaper one can do the work the run
    // hands out, edits too), else on the run's own model.
    const subTarget = agent ? (agent.subModel ? { provider, model: agent.subModel } : resolveAgentModel(subChoice(), conv)) : null;
    // the other subagent models set there: the agent picks one of them all for each job (sub_agent's `model`)
    const moreSubs = agent && !agent.subModel ? subMoreChoices().flatMap((c) => resolveAgentModel(c, conv) ?? []).filter((t) => t.provider.id !== subTarget?.provider.id || t.model !== subTarget?.model) : [];
    const configuredSubs = [...(subTarget ? [subTarget] : []), ...moreSubs];
    const modelCounts = new Map<string, number>();
    for (const t of configuredSubs) modelCounts.set(t.model, (modelCounts.get(t.model) ?? 0) + 1);
    const subChoices = configuredSubs.map((t) => ({
      target: t,
      label: (modelCounts.get(t.model) ?? 0) > 1 ? `${t.provider.name}:${t.model}` : t.model,
    }));
    const subNames = subChoices.map((c) => c.label);
    const explicitSubagentsAsked =
      !!agent &&
      hasFolders &&
      (usedBefore(/"sub_agent"/) ||
        [subTarget, ...moreSubs].some((t) => !!t && namesModel(lastUserText, t.model, s.model)) ||
        (SUBAGENT_NAMED.test(lastUserText) && ((await asksForSubagents(lastUserText, conv, ac.signal)) ?? SUBAGENT_ASKED.test(lastUserText))));
    const implicitSubagents = !!agent && hasFolders && effort === 'ultra';
    const explicitBrowserTarget = agent ? resolveAgentModel(browserChoice(), conv) : null;
    const paidGuard = guardOf(provider);
    const allowImplicitSubagents = !paidGuard || paidGuard.unrestricted || !paidGuard.manualOnly || !!subTarget || !!explicitBrowserTarget;
    const applyPaidAgentDefaults = !!agent && !!paidGuard && !paidGuard.unrestricted && !agent.unlimited;
    const paidStepCap = applyPaidAgentDefaults && paidGuard.agentDefaultMaxSteps > 0 ? paidGuard.agentDefaultMaxSteps : 0;
    const paidTokenCap = applyPaidAgentDefaults && paidGuard.agentDefaultMaxTokens > 0 ? paidGuard.agentDefaultMaxTokens : 0;
    const effectiveMaxSteps = agent ? (agent.maxSteps || paidStepCap || Infinity) : conv.notebook_id ? NOTEBOOK_TOOL_ROUNDS : conv.board_id ? BOARD_TOOL_ROUNDS : MAX_TOOL_ROUNDS;
    const effectiveMaxTokens = agent ? (agent.maxTokens || paidTokenCap) : 0;
    let planInfos: ModelInfo[] | undefined;
    let subInfos: ModelInfo[] | undefined;
    let browserInfos: ModelInfo[] | undefined;
    let subInfo: ModelInfo | undefined;
    const invokedSkills = new Set(history.flatMap((m) => (m.role === 'user' ? [...m.content.matchAll(SKILL_TOKEN)].map((x) => x[1]) : [])));
    // A model on this computer gets the ```ui shapes from ui_format when it draws: its context is small and nothing is
    // billed for the extra round; a cloud model keeps them in its cached prompt, which costs it little.
    const caps = providerCapabilities(provider);
    const uiLazy = !!s.ui && !compact && !agent && conv.agent_dir === null && !conv.board_id && caps.isLocal;
    const isCloud = caps.isCloud;
    let getCurrentRounds: () => Round[] = () => [];
    const priorMessages: { id: string; rounds: Round[] }[] = [];
    const liveCalls = () => getCurrentRounds().flatMap((r) => r.calls);
    const planModeTools = (): [string, Entry][] =>
      agent && planTarget
        ? [
            [
              'exit_plan_mode',
              {
                def: fn(
                  'exit_plan_mode',
                  'Finish read-only planning and hand off execution to the chat model. Pass the complete, ordered implementation plan.',
                  {
                    plan: {
                      type: 'string',
                      description:
                        'Ordered implementation plan with exact file paths ([NEW]/[MODIFY]/[DELETE]), Cross-file contracts (function signatures, parameter types/units, pipeline order, state ownership) for multi-file edits, verification commands with expected outputs, pitfalls, and a short "Re-plan if:" list.',
                    },
                  },
                  ['plan'],
                ),
                approvalKey: () => null,
                run: async (a) => {
                  if (!dualPhase || phase !== 'plan') {
                    return { ok: false, text: 'Already in execution mode. Carry out the plan, or call enter_plan_mode if you need the planner to re-plan.' };
                  }
                  if (mustPlan) {
                    return { ok: false, text: 'This /plan task requires user approval first. Call ask_user with the complete plan in "plan" and Proceed / Change the plan options instead of exit_plan_mode.' };
                  }
                  const plan = String(a.plan ?? '').trim();
                  if (!plan) return { ok: false, text: 'plan is required: provide the complete ordered implementation plan before exiting plan mode.' };
                  phase = 'execute';
                  send('phase', { key: 'execute', label: `Plan ready — executing with ${model}…` });
                  return {
                    ok: true,
                    text: `Plan mode is off. Handing off to the execution model (${model}) now. Carry out the plan step by step in order, run all verification checks before finish, and call enter_plan_mode only if a step fails twice, an assumption turns out wrong, or a new design decision is needed.`,
                  };
                },
              },
            ],
            [
              'enter_plan_mode',
              {
                def: fn(
                  'enter_plan_mode',
                  'Hand control back to the planning model when execution is blocked, a step failed twice, a plan assumption was wrong, or a new design decision is required.',
                  {
                    reason: {
                      type: 'string',
                      description: 'What has been completed and verified, what failed or changed, and what needs a planning decision.',
                    },
                  },
                  ['reason'],
                ),
                approvalKey: () => null,
                run: async (a) => {
                  if (!dualPhase || phase !== 'execute') {
                    return { ok: false, text: 'Already in plan mode. Finish investigating read-only, then call exit_plan_mode (or finish/ask_user).' };
                  }
                  const reason = String(a.reason ?? '').trim();
                  if (!reason) return { ok: false, text: 'reason is required: explain what you completed, what failed or changed, and what needs re-planning.' };
                  if (replanCount >= MAX_REPLAN) {
                    return { ok: false, text: `Re-plan limit (${MAX_REPLAN}) reached for this run. Call ask_user to report the blocker to the user instead.` };
                  }
                  replanCount++;
                  phase = 'plan';
                  send('phase', { key: 'plan', label: `Re-planning with ${planTarget.model}…` });
                  return {
                    ok: true,
                    text: `[plan review] Returned to plan mode (${planTarget.model}). Review the execution report above, inspect any needed files read-only, and call exit_plan_mode with the remaining or corrected plan (or finish if already complete and verified).`,
                  };
                },
              },
            ],
          ]
        : [];
    const toolset = withEntries(
      // a notebook chat answers from its sources, a generation's agent makes pictures: no MCP, and a skill only once the user names it with /name
      withTools ? await (nbChat ? buildToolset(false, invokedSkills, false, undefined, false, localOnly) : buildToolset(agent ? { approval: liveApproval, mustPlan: mustPlan, workspaceDirs: dirs } : false, undefined, true, invokedSkills, web, localOnly)) : null,
      compact ? []
      : agent
        ? [
            ...agentTools(folders, liveApproval, mustPlan, check, {
              listCommands: () => collectConversationCommands(conv.id, { bgJobs: hasFolders ? jobsIn(dirs) : [], excludeReplyId: assistantId, extraCalls: liveCalls() }),
              hideCommands: (ids) => void updateAgentHidden(conv.id, 'hiddenCommands', ids),
              cloud: isCloud,
              chat: conv.id,
              wake: inboxWake,
              onCommandWait: (waiting, info) => {
                if (!waiting) return;
                if (agent) run('UPDATE messages SET content = ?, steps_json = ? WHERE id = ?', contentOf(), stepsOf(), assistantId);
                const cmd = info.command.length > 60 ? `${info.command.slice(0, 57)}…` : info.command;
                send('phase', {
                  key: 'sub_wait',
                  label: `Waiting for ${info.id} (${cmd})${info.until ? ` · until "${info.until}"` : ''}…`,
                  waiting: 'bg',
                  bgId: info.id,
                  tasks: Math.max(1, runningTaskCount()),
                });
              },
            }),
            ...planModeTools(),
            screenshotTool(folders, () => info?.vision !== false, web, liveApproval, false), // the folder's pictures; pages too with /browser
            // every run reads the notebooks; the My notebooks switch lets it change them
            ...(nbTools ? notebookAgentTools({ dir: folders, approval: liveApproval, mustPlan: mustPlan, conversationId: conv.id, conv, who: () => ({ provider, model }), ui: false, check, write: agent.notebooks, web, cites, onUsage: (u, pid, m) => trackNbUsage?.(u, pid, m) }) : []),
            ...appAgentTools({ approval: liveApproval, mustPlan: mustPlan, ...appUse }),
            ...(web ? webTools(liveApproval) : []),
            ...attachedTools(),
            // pictures go to its folder, else they are kept with the reply; asked for like a change to the folder
            ...imageTool(hasFolders ? folderPictures(dirs) : chatPictures(conv.id), conv, {
              approval: () => (mustPlan ? `${PLAN_KEY}image_create` : liveApproval() === 'ask' ? 'image_create' : null),
            }),
            ...videoTool(hasFolders ? folderPictures(dirs) : chatPictures(conv.id), conv, {
              approval: () => (mustPlan ? `${PLAN_KEY}video_create` : liveApproval() === 'ask' ? 'video_create' : null),
            }),
          ]
      : [
          ...(conv.project_id || conv.notebook_id ? attachedTools() : conv.board_id ? [...boardTools(conv.board_id, () => info?.vision !== false), ...(localOnly ? [] : webTools('ask'))] : [createFileTool(), ...imageTool(chatPictures(conv.id), conv), ...videoTool(chatPictures(conv.id), conv)]),
          ...(uiLazy ? [uiFormatTool()] : []),
          ...(APP_ASKED.test(lastUserText) ? [appHelpTool()] : []), // a question about the app: its Help, not a guess
        ],
    );
    if (toolset && lazyTools() && !conv.board_id) deferTools(toolset); // a board's agent lives on them
    // Adds or updates tool entries on `toolset` without duplicating function definitions in `toolset.defs`.
    const upsertEntries = (ts: Toolset, extra: [string, Entry][]) => {
      for (const [name, e] of extra) {
        ts.entries.set(name, e);
        const idx = ts.defs.findIndex((d) => 'function' in d && d.function.name === name);
        if (idx >= 0) ts.defs[idx] = e.def;
        else ts.defs.push(e.def);
      }
    };
    const buildSubAgentEntries = (allowBrowser: boolean): [string, Entry][] => [
      subAgentTool({
        dir: dirs,
        modelName: subTarget?.model,
        choices: subNames.length ? subNames : undefined,
        toolset: () => toolset!,
        round: (m, t, target, sig) => subRound(m, t, target, sig),
        model: () => subTarget?.model ?? model,
        mainModel: () => model,
        context: () => subInfo?.loaded[0]?.contextLength ?? subInfo?.maxContext ?? info?.loaded[0]?.contextLength ?? info?.maxContext ?? undefined,
        note: (label) => {
          if (waitingForSubs) send('phase', { key: 'sub_wait', label: subJobs.waitLabel(label), waiting: 'sub', tasks: runningTaskCount() });
        },
        allowWrite: hasFolders,
        allowBrowser,
        browserTools: (visionFn) => [...browserTools(folders, liveApproval, mustPlan, visionFn, conv.id, web), screenshotTool(folders, visionFn, web, liveApproval)],
        browserModelName: explicitBrowserTarget?.model,
        onBrowserChecked: () => {
          check.tried = (check.tried ?? 0) + 1;
        },
        usedIds,
        chatId: conv.id,
        jobs: subJobs,
        cloud: isCloud,
        defaultReadSame: isCloud && (!effort || EFFORTS.indexOf(effort) <= EFFORTS.indexOf('high')),
        resolveTarget: async (req) => {
          const infoFor = async (p: ProviderRow, modelId: string) => {
            const list =
              p.id === provider.id
                ? infos
                : p.id === explicitBrowserTarget?.provider.id && browserInfos
                  ? browserInfos
                  : await listModels(p).catch(() => [] as ModelInfo[]);
            return list?.find((i) => i.id === modelId);
          };
          if (!req.model) {
            if (req.mode === 'browser') {
              if (explicitBrowserTarget) {
                const bInfo = await infoFor(explicitBrowserTarget.provider, explicitBrowserTarget.model);
                return {
                  provider: explicitBrowserTarget.provider,
                  model: explicitBrowserTarget.model,
                  info: bInfo,
                  vision: bInfo?.vision !== false,
                  context: bInfo?.loaded[0]?.contextLength ?? bInfo?.maxContext ?? undefined,
                  effort: req.effort === 'lower' ? oneLower(bInfo?.reasoning, effort) : effort,
                };
              }
              return {
                provider,
                model,
                info,
                vision: info?.vision !== false,
                context: info?.loaded[0]?.contextLength ?? info?.maxContext ?? undefined,
                effort: req.effort === 'lower' ? oneLower(info?.reasoning, effort) : effort,
              };
            }
            const baseProvider = subTarget?.provider ?? provider;
            const baseModel = subTarget?.model ?? model;
            const baseInfo = subTarget ? subInfo : info;
            const subEffort = req.effort === 'lower' ? oneLower(baseInfo?.reasoning, effort) : effort;
            return {
              provider: baseProvider,
              model: baseModel,
              info: baseInfo,
              vision: baseInfo?.vision !== false,
              context: baseInfo?.loaded[0]?.contextLength ?? baseInfo?.maxContext ?? info?.loaded[0]?.contextLength ?? info?.maxContext ?? undefined,
              effort: subEffort,
            };
          }
          if (subChoices.length > 0) {
            const q = req.model.trim().toLowerCase();
            const exact = subChoices.find((c) => c.label.toLowerCase() === q || c.target.model.toLowerCase() === q);
            let chosen = exact?.target;
            if (!chosen) {
              const candidateInfos: ModelInfo[] = subChoices.map((c) => ({ id: c.label, name: c.target.model, loaded: [] }));
              const hit = matchModelInfo(req.model, candidateInfos, subTarget ? [subTarget.model] : []);
              chosen = hit ? subChoices.find((c) => c.label === hit.id)?.target : undefined;
            }
            if (chosen) {
              const tInfo = await infoFor(chosen.provider, chosen.model);
              return {
                provider: chosen.provider,
                model: chosen.model,
                info: tInfo,
                vision: tInfo?.vision !== false,
                context: tInfo?.loaded[0]?.contextLength ?? tInfo?.maxContext ?? undefined,
                effort: req.effort === 'lower' ? oneLower(tInfo?.reasoning, effort) : effort,
              };
            }
            if (!subTarget && matchModelInfo(req.model, [{ id: model, name: info?.name, loaded: [] }])) {
              const subEffort = req.effort === 'lower' ? oneLower(info?.reasoning, effort) : effort;
              return {
                provider,
                model,
                info,
                vision: info?.vision !== false,
                context: info?.loaded[0]?.contextLength ?? info?.maxContext ?? undefined,
                effort: subEffort,
              };
            }
            const allowedLabels = subChoices.map((c) => c.label);
            if (!subTarget && !allowedLabels.includes(model)) allowedLabels.unshift(model);
            return {
              error: `Model "${req.model}" is not in the configured subagent models (${allowedLabels.join(', ')}). Pick one of those exact models or omit "model" to use the default.`,
            };
          }
          if (matchModelInfo(req.model, [{ id: model, name: info?.name, loaded: [] }])) {
            const subEffort = req.effort === 'lower' ? oneLower(info?.reasoning, effort) : effort;
            return {
              provider,
              model,
              info,
              vision: info?.vision !== false,
              context: info?.loaded[0]?.contextLength ?? info?.maxContext ?? undefined,
              effort: subEffort,
            };
          }
          const r = await resolveRequestedSubModel(req.model, provider, infos, conv, { currentModel: model, subTarget });
          if ('error' in r) return r;
          const subEffort = req.effort === 'lower' ? oneLower(r.info?.reasoning, effort) : effort;
          return {
            provider: r.provider,
            model: r.model,
            info: r.info,
            vision: r.info?.vision !== false,
            context: r.info?.loaded[0]?.contextLength ?? r.info?.maxContext ?? undefined,
            effort: subEffort,
          };
        },
        approve: async (subCall, key, subSignal) => {
          const sig = subSignal ? AbortSignal.any([ac.signal, subSignal]) : ac.signal;
          const d = await waitDecision(`${assistantId}/${subCall.id}`, sig);
          if (d === 'always') allowAlways(key);
          if (d === 'deny') subCall.result = deniedText(`${assistantId}/${subCall.id}`); // sub.ts keeps it
          return d;
        },
        risky: (command, cwd) => riskyCommand(command, conv, ac.signal, cwd),
        safe: (command, cwd) => (liveApproval() === 'edits' && autoSafeCommands() ? safeCommand(command, conv, ac.signal, cwd) : Promise.resolve(false)),
      }),
      subAgentCloseTool(conv.id, {
        listHelpers: () => collectConversationHelpers(conv.id, { excludeReplyId: assistantId, extraCalls: liveCalls() }),
        hideHelpers: (ids) => void updateAgentHidden(conv.id, 'hiddenHelpers', ids),
      }),
      subAgentWaitTool(subJobs, (sig) => waitForSubagents(sig)),
    ];
    let browserEnabled = false;
    let subAgentEnabled = false;
    let subAgentHasBrowser = false;
    let parts!: ContextParts;
    const ensureSubAgentTools = (withBrowser = browserEnabled) => {
      if (!agent || !toolset) return;
      if (subAgentEnabled && (!withBrowser || subAgentHasBrowser)) return;
      subAgentEnabled = true;
      subAgentHasBrowser = subAgentHasBrowser || withBrowser;
      upsertEntries(toolset, buildSubAgentEntries(subAgentHasBrowser));
      if (parts) parts.tools = toolParts(toolset).tools;
    };
    const ensureBrowserTools = () => {
      if (!agent || !toolset) return;
      if (!browserEnabled) {
        browserEnabled = true;
        const sees = () => info?.vision !== false;
        upsertEntries(toolset, [...browserTools(folders, liveApproval, mustPlan, sees, conv.id, web), screenshotTool(folders, sees, web, liveApproval)]);
        if (parts) parts.tools = toolParts(toolset).tools;
      }
      ensureSubAgentTools(true);
    };
    if (browserTask) ensureBrowserTools();
    else if (explicitSubagentsAsked || (allowImplicitSubagents && implicitSubagents)) ensureSubAgentTools(false);
    const useTools = !!toolset?.defs.length;
    // tools that only show a picture, left out for a model that cannot see one: known only once the model is (Auto picks
    // it after the tools are built). Dual-phase handoff tools are omitted when planTarget matches the chat model.
    const defs = () =>
      toolset!.defs.filter(
        (d) =>
          !('function' in d) ||
          ((info?.vision !== false || !SEES.has(d.function.name)) && (dualPhase || !PLAN_MODE_TOOLS.has(d.function.name))),
      );
    // Only messages after the latest /compact summary are sent; the summary goes into the system message.
    const { summary, rest } = afterSummary(history);
    const earlier = earlierText(summary);
    // The system message is built per request: with Auto, the picked model's own prompt applies.
    // thinking goes back only where tools are on (DeepSeek ignores it otherwise) and the provider accepts it
    // (OpenAI/strict gateways like Groq, Mistral, xAI, NIM refuse it, and Claude/Gemini send their own parts in `extra`)
    const thoughts = useTools && caps.sendAssistantThoughts;
    const picked = cachedInfos?.find((m) => m.id === s.model); // not with Auto, whose model is picked later: nothing is cut then
    const messages = toApiMessages(rest, '', useTools, !!conv.notebook_id, thoughts, !!agent, { currentId: provider.id, switched: switchedProvider, keepFullTools: isCloud && !!agent, window: picked?.loaded[0]?.contextLength ?? picked?.maxContext ?? undefined });
    if (compact) messages.push({ role: 'user', content: [COMPACT_PROMPT, compact.instructions && `Also: ${compact.instructions}`].filter(Boolean).join('\n\n') });
    // An agent's results are files, not drawn answers: the ```ui format would only teach a small model to write JSON as text.
    const ui = s.ui && !compact && conv.agent_dir === null && !conv.board_id; // a generation's agent shows pictures, not blocks
    // Model-facing: what an agent run may read besides its folder.
    const trevObj = agent && conv.project_id ? getProject(conv.project_id) : null;
    const trevInstructions = trevObj?.instructions.trim() ?? '';
    const attached = () => {
      if (conv.notebook_id) return `The user's notebook "${getNotebook(conv.notebook_id).name}" is attached: find what the task needs in its sources with source_search and source_read, and say which source and page you used.`;
      if (!trevObj) return '';
      return `The user's Trev (project) "${trevObj.name}" is attached: read its files with project_list, project_search and project_read.${trevInstructions ? `\nIts instructions:\n${trevInstructions}` : ''}`;
    };
    // the run's notes to the user (AgentOptions.notes): cloud models only, never one on this computer (Ollama, llama.cpp)
    const notes = !!agent?.notes && caps.supportsAgentNotes;
    const nbNote = nbTools ? notebooksPrompt(agent.notebooks) : hasAnyNb ? 'Turn on "My notebooks" on the Agent page if a task needs your notebooks.' : NO_NOTEBOOKS;
    const topKey = `${conv.id}:${dirs.join('|')}`;
    const { core: agentText, context: agentContext } = agent
      ? agentParts(folders, [attached(), worktreeNote(conv.agent_worktrees), appPrompt(appUse), web && WEB_PROMPT, nbNote, effort === 'ultra' && ULTRA_PROMPT + (hasFolders ? ULTRA_SPLIT : '')].filter(Boolean).join('\n'), notes, hasFolders && isCloud ? stableTopLevel(topKey, folders) : undefined)
      : { core: '', context: '' };
    const uiGuideText = [ui ? (uiLazy ? UI_PROMPT_LAZY : UI_PROMPT) : '', ui ? (conv.notebook_id ? UI_NOTEBOOK : conv.project_id ? UI_PROJECT : '') : ''].filter(Boolean).join('\n\n');
    const userProfileText = aboutUser(s.user);
    const responseStyleText = styleGuide(s.style);
    const about = [uiGuideText, userProfileText, responseStyleText].filter(Boolean).join('\n\n');
    // A project's or notebook's part of the prompt: its files or sources, as many whole as `budget` allows (a notebook
    // may send only the passages matching the latest two questions instead).
    const questions = history.filter((m) => m.role === 'user').slice(-2).reverse().map((m) => m.content);
    // A notebook question is also searched as the answering model rewrites it (rag/queries.ts), asked once that model is known.
    let rewrites: Promise<string[]> | undefined;
    // Search first: nothing is searched for the question (no rewrites either); the first round must call a source tool.
    const searchFirst = !!conv.notebook_id && !agent && !compact && s.searchFirst;
    // An agent run reads its notebook or Trev with tools, when its task needs it, instead of getting it all up front.
    // the decision model's check that the passages answer the message, asked once (the context is built again once the model is known)
    let coverCheck: Promise<boolean | null> | undefined;
    const covers = compact ? undefined : (q: string, passages: string) => (coverCheck ??= passagesAnswer(q, passages, conv, ac.signal));
    const contextFor = async (budget: number, vision: boolean, model?: string): Promise<NotebookPlan> =>
      compact || agent ? projectContext(null, budget, vision)
      : conv.notebook_id
        ? searchFirst
          ? notebookContext(conv.notebook_id, budget, [], cites, s.overview, [], undefined, conv)
          : notebookContext(conv.notebook_id, budget, questions, cites, s.overview, model && !compact ? await (rewrites ??= searchQueries(provider, model, info, history, ac.signal, { kind: 'search', conversationId: conv.id, notebookId: conv.notebook_id, explicit: false, bypassScope: assistantId })) : [], covers, conv)
        : projectContext(conv.project_id, budget, vision, provider.location === 'cloud');
    let project = await contextFor(fileBudget(), true); // until the model is known
    const asked = messages.findLastIndex((m) => m.role === 'user'); // the message being answered: what a notebook found for it goes with it
    // once per reply, so it stays cached: what the reply makes is in its tool results
    const boardNow = () => (conv.board_id && !compact ? boardPrompt(conv.board_id, info?.vision !== false, !localOnly) : { guide: '', board: '' });
    let board = boardNow();
    const systemMessages = (): ChatCompletionMessageParam[] => {
      if (compact) return earlier ? [{ role: 'system', content: earlier }] : [];
      // The app's guidance first, then the user's own (which wins where they disagree), then what changes with the files,
      // sources or summary, so the start stays the same and providers can cache it.
      // the date (an agent's context has it, with its rules files and top level): after what stays the same, so a new
      // day, an edited AGENTS.md or a new file keeps that cached
      const date = agent ? agentContext : `Today is ${today()}.`;
      // where it runs first (an agent's appPrompt in agentText says it): the same words each time, so cached
      const here = agent ? '' : appLine(conv.board_id ? 'generation' : conv.notebook_id ? 'notebook' : conv.project_id ? 'trev' : 'chat');
      const text = [here, useTools ? TOOL_RULE : '', agentText, board.guide, dualPhase ? DUAL_PHASE_PROMPT : '', useTools ? toolset!.prompt : '', about, userPrompt(cfg.systemPrompt), date, board.board, project.lead ?? project.text, earlier].filter(Boolean).join('\n\n');
      return text ? [{ role: 'system', content: text }] : [];
    };
    const tp = toolParts(useTools ? toolset : null);
    const memoryItems = agent ? folderRuleItems(folders).map((r) => ({ name: r.name, tokens: estTokens(r.text) })) : [];
    const agentCoreTokens = agent
      ? Math.max(0, estTokens(agentText) + estTokens(agentContext) - sum(memoryItems) - (trevInstructions ? estTokens(`\nIts instructions:\n${trevInstructions}`) : 0))
      : 0;
    const systemItems = [
      { name: 'Agent system prompt', tokens: agentCoreTokens },
      { name: 'Tool usage rules', tokens: useTools ? estTokens(TOOL_RULE) : 0 },
      { name: 'Generation: agent and board', tokens: board.guide ? estTokens(board.guide + board.board) : 0 },
      { name: 'Interactive UI guide', tokens: estTokens(uiGuideText) },
      { name: 'Skills system guide', tokens: tp.skillGuide },
    ].filter((i) => i.tokens > 0);
    const buildUserInstructionItems = (sysPrompt: string) =>
      [
        { name: 'Model system prompt', tokens: estTokens(userPrompt(sysPrompt)) },
        { name: 'User profile', tokens: estTokens(userProfileText) },
        { name: 'Response style', tokens: estTokens(responseStyleText) },
        { name: 'Trev instructions', tokens: trevInstructions ? estTokens(trevInstructions) : 0 },
      ].filter((i) => i.tokens > 0);
    const userInstructionItems = buildUserInstructionItems(cfg.systemPrompt);
    parts = {
      system: sum(systemItems),
      systemItems,
      userInstructions: sum(userInstructionItems),
      userInstructionItems,
      memory: memoryItems,
      mcp: tp.mcp,
      mcpInstructions: tp.mcpInstructions,
      tools: tp.tools,
      skills: tp.skills,
      chat: 0,
      summary: estTokens(earlier),
      project: estTokens(project.text),
      files: 0,
      images: 0,
    };
    for (const m of rest) {
      parts.chat += estTokens(m.content) + estTokens(m.steps_json ?? '');
      for (const f of m.role === 'user' ? loadAttachments(attachmentsOf(m).map((a) => a.id)) : []) // a reply's files (create_file) are not sent
        if (f.mime.startsWith('image/')) parts.images++;
        else parts.files += estTokens(f.text ?? '');
    }
    const chatImages = parts.images;
    parts.images += project.images.length;

    for (const e of toolset?.errors ?? []) send('error', { message: e });

    const splitter = new ThinkSplitter();
    let t0 = Date.now();
    let rounds: Round[] = [{ content: '', calls: [] }];
    getCurrentRounds = () => rounds;
    let reasoning = '';
    let ttft: number | undefined;
    let usage: { prompt_tokens: number; completion_tokens: number; cached?: number } | undefined; // of the latest round
    let completionTokens = 0;
    let lastStepCompletion = 0;
    let billed = { prompt: 0, cached: 0 }; // over all rounds: each one sends the prompt again
    let usd = 0; // over all rounds, each at its own model's price
    let savedUsd = 0; // USD saved by prompt caching across all rounds
    let priorRunTokens = 0;
    let priorRunUsd = 0;
    let latestUserText = lastUserText;
    let lastMain: { prompt: number; cached: number; at: number } | undefined; // main provider's latest completed round (excludes subagents)
    let prevMainHit = 0; // previous main-round cache hit ratio (for sharp-drop detection)
    let cacheDropped = false;
    type RoleCost = { steps: number; prompt: number; cached: number; out: number; usd: number; models?: string[] };
    let breakdown: { plan?: RoleCost; execute?: RoleCost; subagent?: RoleCost } = {};
    const addRoleUsage = (role: 'plan' | 'execute' | 'subagent', u: typeof usage, reqUsd: number, reqModel: string) => {
      const b = (breakdown[role] ??= { steps: 0, prompt: 0, cached: 0, out: 0, usd: 0 });
      b.steps += 1;
      b.prompt += u?.prompt_tokens ?? 0;
      b.cached += u?.cached ?? 0;
      b.out += u?.completion_tokens ?? 0;
      b.usd += reqUsd;
      if (reqModel && !(b.models ??= []).includes(reqModel)) b.models.push(reqModel);
    };
    const cloneBreakdown = () => {
      const out: { plan?: RoleCost; execute?: RoleCost; subagent?: RoleCost } = {};
      for (const k of ['plan', 'execute', 'subagent'] as const) {
        const b = breakdown[k];
        if (b) out[k] = { ...b, ...(b.models && { models: [...b.models] }) };
      }
      return out;
    };
    // the run's tokens and cost so far, for the run panel while it works
    const spent = () =>
      send('spent', {
        prompt: billed.prompt,
        cached: billed.cached,
        out: completionTokens,
        usd,
        ...(savedUsd > 0 && { savedUsd }),
        ...(Object.keys(breakdown).length > 0 && { breakdown: cloneBreakdown() }),
        ...(lastMain && { lastPrompt: lastMain.prompt, lastCached: lastMain.cached, at: lastMain.at }),
        ...(cacheDropped && { cacheDropped: true }),
      });
    let genMs = 0; // time spent streaming, excluding time waiting on tools/approvals
    let finish: string | null = null;
    // The agent is done. A command that outran its call and has not been heard of since: the run waits for it as after
    // command_wait, and goes on to tell the user how it went.
    const ended = () => {
      const id = hasFolders ? (movedEnded(conv.id)[0] ?? movedRunning(conv.id)[0]) : undefined;
      if (!id) return 'stop';
      parked = { id, minutes: 24 * 60 };
      return 'wait';
    };
    let cut: ReturnType<typeof cutOff>; // how the last round ended, when not normally
    let resumes = 0;
    let resumeAt: number | undefined; // apiMessages length before the first "carry on" request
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
    // A tool call being written (a whole file's content can take minutes): what it writes and how far it got. Writing
    // the call ends the thinking, so "Thought for" does not count the writing. Artifact calls stream faster (~160 ms)
    // so live typing feels smooth, throttling back slightly for very large files.
    let callShown = 0;
    const writing = (name: string, args: string) => {
      endThinking();
      const draft = draftOf(name, args);
      const every = draft ? (args.length > 40_000 ? 350 : 160) : 500;
      if (Date.now() - callShown < every) return;
      callShown = Date.now();
      const what = /"(?:path|file_path|filename|name)"\s*:\s*"([^"\\]{1,160})"/.exec(args)?.[1] ?? name;
      // a Trev artifact being written/edited goes along, so its panel shows it growing (TrevPanel.tsx)
      send('phase', { label: `Writing ${what}… ${args.length.toLocaleString('en')} characters`, key: `call:${name}`, draft: draft ?? undefined });
    };
    const apiMessages = [...messages];
    // The context window as it is now, for the Info panel while the reply is written (client state/chat.ts 'context').
    let known: { prompt: number; len: number } | undefined; // the latest request's real prompt_tokens and how many apiMessages it sent
    let reshaped = false; // old results dropped or the run summarized: apiMessages no longer grows from `messages`
    const chatNow = () => (reshaped ? estMessages(apiMessages) : parts.chat + estMessages(apiMessages.slice(messages.length)));
    const imagesNow = () => project.images.length + countMessageImages(apiMessages);
    const liveContext = (promptTokens?: number, completionTokens?: number, estimated = !promptTokens) =>
      send('context', { context: { ...splitContext({ ...parts, chat: chatNow(), images: imagesNow() }, promptTokens), estimated }, promptTokens: estimated ? undefined : promptTokens, completionTokens });
    const contentOf = () =>
      rounds
        .map((r) => r.content)
        .filter(Boolean)
        .join('\n\n');
    const stepsOf = () => (rounds.some((r) => r.calls.length) ? JSON.stringify(rounds.filter((r) => r.content || r.calls.length || r.reasoning || r.said?.length)) : null);

    // Auto: the model is picked here (after `start`, so a failure lands in the normal error path) and announced
    // with a `model` event before any text. A model that fails before writing anything is swapped for the next one.
    let model = s.model;
    let candidates: string[] = [];
    let infos: ModelInfo[] | undefined = cachedInfos; // the model list, needed to fit the picked reasoning to each model
    const buildStats = (finishReason?: string, after?: ContextSplit) => {
      const c = contentOf();
      const genSec = (genMs - (ttft ?? 0)) / 1000;
      return {
        providerId: provider.id,
        context: splitContext({ ...parts, chat: chatNow(), images: imagesNow() }, usage?.prompt_tokens),
        promptTokens: usage?.prompt_tokens,
        completionTokens: completionTokens || undefined,
        lastCompletionTokens: lastStepCompletion || undefined,
        billed: billed.prompt ? { ...billed, provider: provider.id } : undefined, // for its cost (model prices, on the client)
        usd: usd || undefined, // each request at its own model's price: a subagent's at the subagent's, not the run model's
        savedUsd: savedUsd || undefined,
        ...(Object.keys(breakdown).length > 0 && { costBreakdown: cloneBreakdown() }),
        ...(lastMain && { lastCache: { prompt: lastMain.prompt, cached: lastMain.cached, at: lastMain.at, ...(cacheDropped && { dropped: true }) } }),
        tokensPerSec: completionTokens && genSec > 0 ? completionTokens / genSec : undefined,
        ttftMs: ttft,
        thinkMs: rounds.reduce((n, r) => n + (r.thinkMs ?? 0), 0) || undefined,
        totalMs: Date.now() - t0,
        // the level it answered at, as the model takes it (none: the model has no reasoning control), shown by its name
        effort: effectiveEffort(info, effort, provider.kind),
        sources: (() => {
          if (!project.sources) return agentCites(c, cites);
          const checked = checkCites(c, cites);
          const suspect = Object.keys(checked.cites).length ? flagSuspectCites(c, checked.cites, cites) : undefined;
          return { ...project.sources, ...checked, ...(suspect && { suspect }) };
        })(),
        finishReason,
        after, // a /compact summary: the context the chat now sends
      };
    };
    const useModel = (m: string) => {
      model = failing = m;
      cfg = cfgFor(m);
      parts.userInstructionItems = buildUserInstructionItems(cfg.systemPrompt);
      parts.userInstructions = sum(parts.userInstructionItems);
      saveCfg(cfg);
      run('UPDATE messages SET model = ? WHERE id = ?', m, assistantId);
      // with the level it answers at, as that model takes it: the reply shows it while it streams (Auto effort included)
      send('model', { id: assistantId, model: m, effort: effectiveEffort(infos?.find((i) => i.id === m), effort, provider.kind) });
    };

    let stopPhase = () => {};
    let failing = s.model; // the model the latest request went to (an agent's planModel, else `model`): an error is its
    let failingProvider = provider;
    let draftAnswerIdx = -1;
    const preserveDraft = (finalText: string, mode: 'replace-last' | 'finish-add' | 'save-fallback') => {
      const idx = draftAnswerIdx;
      draftAnswerIdx = -1;
      if (idx < 0 || idx >= rounds.length) return false;
      const draft = rounds[idx]?.content.trim() ?? '';
      if (draft.length < DRAFT_ANSWER_TEXT) return false;
      if (mode === 'replace-last') {
        if (idx === rounds.length - 1) return false;
        rounds[idx].content = '';
        if (finalText.length * 2 <= draft.length) {
          rounds.at(-1)!.content = finalText ? `${draft}\n\n${finalText}` : draft;
        }
        return true;
      }
      if (mode === 'finish-add') {
        if (idx >= rounds.length - 1) return false;
        rounds[idx].content = '';
        const trimmed = finalText.trim();
        if (trimmed.length * 2 <= draft.length) {
          add(trimmed ? `${draft}\n\n${trimmed}` : draft, '');
          return true;
        }
        return false;
      }
      const last = rounds.at(-1)!;
      if (last.calls.length > 0) {
        rounds[idx].content = '';
        rounds.push({ content: draft, calls: [] });
      } else if (idx !== rounds.length - 1) {
        rounds[idx].content = '';
        const tailText = last.content.trim();
        if (!tailText || tailText.length * 2 <= draft.length) {
          last.content = tailText ? `${draft}\n\n${tailText}` : draft;
        }
      }
      return true;
    };

    for (let attempt = 1; ; attempt++) {
      try {
        if (compact && model === AUTO) {
          const sessionModel = rest.findLast((m) => m.role === 'assistant' && m.model && m.model !== AUTO)?.model;
          if (sessionModel) {
            infos = await listModels(provider).catch(() => []);
            if (!infos.length || infos.some((i) => i.id === sessionModel)) useModel(sessionModel);
          }
        }
        if (model === AUTO) {
          const lastUser = history.findLast((m) => m.role === 'user')?.content ?? '';
          const promptTokens =
            parts.system +
            (parts.userInstructions ?? 0) +
            sum(parts.memory ?? []) +
            sum(parts.mcp) +
            sum(parts.mcpInstructions ?? []) +
            sum(parts.tools ?? []) +
            sum(parts.skills) +
            parts.chat +
            (parts.project ?? 0) +
            parts.files +
            parts.images * 1000;
          const label = decided?.need ?? null; // null: no decision model, or it failed (the regexes guess)
          const need = needOf(lastUser, { images: parts.images > 0, promptTokens, maxTokens: cfg.params.max_tokens, reasoningEffort: cfg.params.reasoning_effort, label });
          const sticky = history.findLast((m) => m.role === 'assistant' && m.auto && m.content)?.model;
          infos = await listModelsWithState(provider);
          // prices typed on the Models tab of the provider win over the ones the provider lists
          const typed = new Map(all<{ model: string } & NonNullable<ModelInfo['price']>>('SELECT model, input, cached, output FROM model_prices WHERE provider_id = ?', provider.id).map((p) => [p.model, p]));
          candidates = rankModels(infos.map((m) => (typed.has(m.id) ? { ...m, price: typed.get(m.id) } : m)), need, provider, sticky);
          if (!candidates.length)
            throw new HttpError(
              400,
              provider.kind === 'llamacpp'
                ? `Auto only picks models already loaded in ${provider.name} (with vision when sending images). Load a model on the Models tab of the provider first.`
                : 'Auto found no suitable model (needs vision for images and enough context for the chat; models reporting errors are skipped — press Test on the Models tab of the provider to retry them).',
            );
          useModel(candidates[0]);
        }
        if ((effort || conv.project_id || conv.notebook_id || conv.board_id || conv.agent_dir !== null) && !infos) infos = await listModels(provider).catch(() => []);
        if (planTarget && planTarget.provider.id !== provider.id && !planInfos) planInfos = await listModels(planTarget.provider).catch(() => []);
        if (subTarget && subTarget.provider.id !== provider.id && !subInfos) subInfos = await listModels(subTarget.provider).catch(() => []);
        if (explicitBrowserTarget && explicitBrowserTarget.provider.id !== provider.id && !browserInfos) browserInfos = await listModels(explicitBrowserTarget.provider).catch(() => []);
        info = infos?.find((i) => i.id === model);
        if (info?.vision === false) board = boardNow(); // it is not told to look at pictures
        subInfo = subTarget ? (subTarget.provider.id === provider.id ? infos : subInfos)?.find((i) => i.id === subTarget.model) : info;
        if ((conv.project_id || conv.notebook_id) && !agent) {
          project = await contextFor(fileBudget(info), info?.vision !== false, model);
          parts.project = estTokens(project.text);
          parts.images = chatImages + project.images.length;
        }
        let wrapUp = false; // tool limit reached: one last round, tools off, to write the answer
        let limit = ''; // which limit, for the label and the model
        dualPhase = !!agent && !!planTarget && (planTarget.provider.id !== provider.id || planTarget.model.trim() !== model.trim());
        phase = dualPhase && !planApproved ? 'plan' : 'execute';
        replanCount = 0;
        let lastStepKey = '';
        let nudges = 0; // agent rounds in a row without a tool call
        draftAnswerIdx = -1;
        lastStepCompletion = 0;
        check.rejects = 0;
        let summarizedAt = -Infinity; // the step at which a long agent run was last replaced by its summary
        let todoNudgedAt = 0; // rounds when the agent was last reminded of its checklist
        let warnedEffort = false;
        const repeats = new Map<string, { text: string; n: number }>(); // each canonical call: its normalized result, and how often in a row it came
        const failStreaks = new Map<string, number>(); // consecutive failures per tool name
        const recentWindow: { sig: string; norm: string }[] = []; // sliding window to catch A -> B -> A -> B cycles
        const maxRounds = effectiveMaxSteps;
        // an agent run's money limit, at each model's price typed on the Models tab of the provider, else the one the provider lists
        const priceOf = (pid: string, m: string, fallbackInfo?: ModelInfo) =>
          get<NonNullable<ModelInfo['price']>>('SELECT input, cached, output FROM model_prices WHERE provider_id = ? AND model = ?', pid, m) ??
          (pid === provider.id ? infos : pid === planTarget?.provider.id ? planInfos : pid === subTarget?.provider.id ? subInfos : pid === explicitBrowserTarget?.provider.id ? browserInfos : undefined)?.find((i) => i.id === m)?.price ??
          fallbackInfo?.price;
        const costOf = (u: typeof usage, pid: string, m: string, fallbackInfo?: ModelInfo) => {
          const p = priceOf(pid, m, fallbackInfo);
          return p && u ? ((u.prompt_tokens - (u.cached ?? 0)) * p.input + (u.cached ?? 0) * (p.cached ?? p.input) + u.completion_tokens * p.output) / 1e6 : 0;
        };
        const savedOf = (u: typeof usage, pid: string, m: string, fallbackInfo?: ModelInfo) => {
          const p = priceOf(pid, m, fallbackInfo);
          if (!p || !u?.cached || p.cached == null || p.cached >= p.input) return 0;
          const cached = Math.min(u.cached, u.prompt_tokens);
          return (cached * (p.input - p.cached)) / 1e6;
        };
        trackNbUsage = (u, pid, m) => {
          const nbCost = costOf(u, pid, m);
          usd += nbCost;
          savedUsd += savedOf(u, pid, m);
          billed.prompt += u?.prompt_tokens ?? 0;
          billed.cached += u?.cached ?? 0;
          completionTokens += u?.completion_tokens ?? 0;
          addRoleUsage('execute', u, nbCost, m);
          spent();
        };
        // a helper's request: no thinking shown and nothing streamed to the page, but paid for like the run's own
        subRound = async (messages, tools, target, own) => {
          const said = answerOnly();
          const subProvider = (target?.provider as ProviderRow | undefined) ?? subTarget?.provider ?? provider;
          const subModel = target?.model ?? subTarget?.model ?? model; // a cheaper or faster one may do the reading
          const subTargetInfo = (target?.info as ModelInfo | undefined) ?? (subTarget ? subInfo : info);
          const subEffort = (target?.effort as Effort | undefined) ?? effort;
          const subThoughts = providerCapabilities(subProvider).sendAssistantThoughts;
          const subParams = subProvider.id === provider.id && subModel === model ? cfg.params : settingsFor(subProvider.id, subModel).params;
          const r = await streamRound(
            subProvider,
            { model: subModel, messages, stream: true, stream_options: { include_usage: true }, ...apiParams(subParams, subProvider), ...effortParams(subTargetInfo, subEffort, subProvider.kind), tools, tool_choice: 'required' } as ChatCompletionCreateParamsStreaming,
            own ? AbortSignal.any([ac.signal, own]) : ac.signal,
            () => {},
            said.add,
            { kind: 'chat', conversationId: conv.id, notebookId: conv.notebook_id, explicit: true, confirmLargePrompt: true, bypassScope: assistantId },
          ).catch((err) => {
            if (own?.aborted && !ac.signal.aborted) return null; // its own Stop: sub.ts ends it, the run goes on
            throw err;
          });
          const { text, thought } = said.done();
          if (!r) return { calls: [], text: '' };
          const cost = costOf(r.usage, subProvider.id, subModel, subTargetInfo);
          const saved = savedOf(r.usage, subProvider.id, subModel, subTargetInfo);
          usd += cost;
          savedUsd += saved;
          billed.prompt += r.usage?.prompt_tokens ?? 0;
          billed.cached += r.usage?.cached ?? 0;
          completionTokens += r.usage?.completion_tokens ?? 0;
          addRoleUsage('subagent', r.usage, cost, subModel);
          spent();
          const u = r.usage && {
            prompt: r.usage.prompt_tokens,
            cached: r.usage.cached ?? 0,
            out: r.usage.completion_tokens,
            usd: cost,
            ...(saved > 0 && { savedUsd: saved }),
          };
          return { calls: r.calls, text, thought: thoughtOf({ reasoning: thought }, subThoughts), usage: u, providerKind: subProvider.kind };
        };
        if (agent?.maxUsd) {
          const checked = new Set<string>();
          for (const [pid, m] of [
            [provider.id, model],
            ...(planTarget ? [[planTarget.provider.id, planTarget.model] as const] : []),
            ...(subTarget ? [[subTarget.provider.id, subTarget.model] as const] : []),
          ]) {
            const k = `${pid}:${m}`;
            if (checked.has(k)) continue;
            checked.add(k);
            if (!priceOf(pid, m)) send('error', { message: `No price is known for ${m}, so the $${agent.maxUsd} limit does not count it: set its price on the Models tab of the provider.` });
          }
        }
        const splitOnMidRun = async (said: string[]) => {
          const userText = said.join('\n\n');
          latestUserText = userText;
          const hasOutput = rounds.some((r) => r.content || r.reasoning || r.calls.length);
          if (hasOutput) {
            preserveDraft('', 'save-fallback');
            if (rounds.some((r) => r.calls.length)) {
              const tail = rounds.at(-1)!;
              if (!tail.calls.length && !tail.content.trim()) {
                const lastNoteIdx = rounds.findLastIndex((r, idx) => idx < rounds.length - 1 && r.content.trim().length > 0);
                const lastCallIdx = rounds.findLastIndex((r) => r.calls.length > 0);
                if (lastNoteIdx >= 0 && lastNoteIdx >= lastCallIdx) {
                  tail.content = rounds[lastNoteIdx].content.trim();
                  rounds[lastNoteIdx].content = '';
                }
              }
            }
            const part1Stats = buildStats();
            run(
              'UPDATE messages SET content = ?, reasoning = ?, stats_json = ?, steps_json = ?, attachments_json = ? WHERE id = ?',
              contentOf(), reasoning, JSON.stringify(part1Stats), stepsOf(), JSON.stringify(created(rounds)), assistantId,
            );
            priorMessages.push({ id: assistantId, rounds });
            if (snapped && get('SELECT 1 FROM conversations WHERE id = ?', conv.id)) {
              await markEnd(conv.id, dirs, assistantId).catch(() => undefined);
            }
            priorRunTokens += billed.prompt - billed.cached + completionTokens;
            priorRunUsd += usd;
            currentParentId = insertUser(conv, assistantId, userText, []);
          } else {
            run('DELETE FROM messages WHERE id = ?', assistantId);
            currentParentId = insertUser(conv, currentParentId, userText, []);
          }
          const newAssistantId = randomUUID();
          run(
            'INSERT INTO messages (id, conversation_id, parent_id, role, model, auto, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            newAssistantId, conv.id, currentParentId, 'assistant', model, auto ? 1 : 0, Date.now(),
          );
          run('UPDATE conversations SET leaf_id = ?, updated_at = ? WHERE id = ?', newAssistantId, Date.now(), conv.id);
          assistantId = newAssistantId;
          if (snapped && get('SELECT 1 FROM conversations WHERE id = ?', conv.id)) {
            await snapshot(conv.id, dirs, assistantId).catch(() => undefined);
          }
          rounds = [{ content: '', calls: [] }];
          draftAnswerIdx = -1;
          check.rejects = 0;
          reasoning = '';
          ttft = undefined;
          t0 = Date.now();
          genMs = 0;
          completionTokens = 0;
          lastStepCompletion = 0;
          billed = { prompt: 0, cached: 0 };
          usd = 0;
          savedUsd = 0;
          breakdown = {};
          const nextView = view(conv.id);
          const splitEffort = effectiveEffort(info, effort, provider.kind);
          rekeyJob(job, assistantId, [
            { event: 'start', data: nextView },
            ...(model !== AUTO ? [{ event: 'model', data: { id: assistantId, model, effort: splitEffort } }] : []),
          ]);
          send('split', { view: nextView, said, model: model !== AUTO ? model : undefined, effort: splitEffort });
          apiMessages.push(...midRun(said));
          if (BROWSER_COMMAND.test(userText)) ensureBrowserTools();
          else if (
            hasFolders &&
            ([subTarget, ...moreSubs].some((t) => !!t && namesModel(userText, t.model, model)) ||
              (SUBAGENT_NAMED.test(userText) && ((await asksForSubagents(userText, conv, ac.signal)) ?? SUBAGENT_ASKED.test(userText))))
          ) {
            ensureSubAgentTools();
          }
          if (dualPhase && phase === 'execute') {
            phase = 'plan';
            send('phase', { key: 'plan', label: `Reviewing your message with ${planTarget!.model}…` });
          }
        };

        for (let step = 1; ; step++) {
          // what the user said while the run works: split the reply into a normal user turn + fresh continuation reply
          const heard = !!agent && job.inbox.length > 0;
          if (heard) await splitOnMidRun(job.inbox.splice(0));
          // reports of subagents that worked in the background while it went on
          const { texts: reports, images: reportImages } = subJobs.takeReports();
          const subParts = [...reports, ...(agent ? ((await check.moved?.()) ?? []) : []), ...(pendingWaitNote ? [pendingWaitNote] : [])];
          pendingWaitNote = '';
          if (subParts.length) apiMessages.push({ role: 'user', content: subParts.join('\n\n') });
          if (reportImages.length && info?.vision !== false) {
            apiMessages.push({
              role: 'user',
              content: [{ type: 'text', text: `browser_subagent result (${reportImages.length} screenshot${reportImages.length > 1 ? 's' : ''}):` }, ...reportImages],
            });
            if (agent) pruneOldImages(apiMessages, 2, isCloud ? 4 : 2);
          }
          if (agent && rounds.length - todoNudgedAt > TODO_NUDGE && toolset?.defs.some((d) => 'function' in d && d.function.name === 'todo_write')) {
            const nudge = todoNudge(rounds, check.todo);
            if (nudge) {
              apiMessages.push({ role: 'user', content: reminder(nudge) });
              todoNudgedAt = rounds.length;
            }
          }
          if (agentText) {
            // a long run: old tool results go first; when that is not enough (nothing left to drop), the run so far is summarized, once
            const context = info?.loaded[0]?.contextLength ?? info?.maxContext ?? undefined;
            const dropKeep = isCloud || (context !== undefined && context >= 128_000) ? CLOUD_DROP_KEEP : 3;
            if (dropOldResults(apiMessages, context, dropKeep, usage?.prompt_tokens, isCloud)) {
              apiMessages.push({ role: 'user', content: reminder(AFTER_DROP) });
              check.known?.clear(); // a file read before may have gone with them: it is read again before being replaced whole
              reshaped = true;
              known = undefined;
            }
            else if (step - summarizedAt > RESUMMARIZE && (usage?.prompt_tokens ?? 0) > agentBudget(context, isCloud)) {
              summarizedAt = step;
              send('phase', { label: 'The run got too long: summarizing the work so far…' });
              const said = answerOnly();
              failingProvider = provider;
              failing = model;
              let summary: StreamedRound | null = null;
              try {
                summary = await streamRound(
                  provider,
                  { model, messages: [...systemMessages(), ...apiMessages, { role: 'user', content: AGENT_SUMMARY }], stream: true, stream_options: { include_usage: true }, ...apiParams({ ...cfg.params, json_schema: undefined }, provider), tools: defs(), tool_choice: 'none' } as ChatCompletionCreateParamsStreaming,
                  ac.signal,
                  () => {},
                  said.add,
                  { kind: 'compact', conversationId: conv.id, notebookId: conv.notebook_id, explicit: false, confirmLargePrompt: true, bypassScope: assistantId },
                );
              } catch (err) {
                if (!(err instanceof HttpError && err.extra?.code === 'PAID_MANUAL_ONLY')) throw err;
              }
              if (summary) {
                const { text } = said.done();
                const sumCost = costOf(summary.usage, provider.id, model);
                usd += sumCost;
                billed.prompt += summary.usage?.prompt_tokens ?? 0; // it counts towards the run's cost and limits
                billed.cached += summary.usage?.cached ?? 0;
                completionTokens += summary.usage?.completion_tokens ?? 0;
                addRoleUsage('execute', summary.usage, sumCost, model);
                spent();
                const task = latestUserText;
                // the plan goes along as it was last written, so the steps it ticks stay the same ones
                const plan = rounds.flatMap((r) => r.calls).findLast((c) => c.name === 'todo_write' && c.status === 'done')?.result;
                // a summary that came back empty (only thinking, or cut) keeps the run's messages as they are
                if (text.trim()) {
                  check.known?.clear(); // the files read are in the summary only in short, so read again before replaced whole
                  apiMessages.splice(0, apiMessages.length, { role: 'user', content: `${task}\n\n${SUMMARY_LEAD}\n${text.trim()}${plan ? `\n\nYour plan, as you last wrote it with todo_write:\n${plan}` : ''}` });
                  reshaped = true;
                  known = undefined;
                }
              }
            }
          }
          // An agent's planning rounds may use another model (planModel: a stronger one plans, a cheaper or local one does the
          // steps): the first; after a tool failed; after finish was sent back, to look the work over before trying again;
          // when the user said something meanwhile; and every PLAN_EVERY steps of a long run, to see it still heads the right
          // way. Layer 5: a run without thinking still thinks on them; Gemma 4 E4B thinking on every round is several times slower.
          const before = rounds.at(-2)?.calls ?? [];
          const legacyPlanRound =
            !!agent &&
            !wrapUp &&
            (step === 1 ||
              heard ||
              (step - 1) % PLAN_EVERY === 0 ||
              before.some((c) => c.status === 'error' && (!ENDS_RUN.includes(c.name) || c.name === 'finish')));
          const inPlanPhase = dualPhase && phase === 'plan' && !wrapUp;
          const planRound = dualPhase ? inPlanPhase : legacyPlanRound;
          const phaseEffort = inPlanPhase ? (planEffort ?? effort) : effort;
          const planning = planRound && phaseEffort === 'none';
          const stepProvider = inPlanPhase ? planTarget!.provider : provider;
          const stepModel = inPlanPhase ? planTarget!.model : model;
          const stepKey = `${stepProvider.id}:${stepModel}`;
          if (lastStepKey && stepKey !== lastStepKey) prevMainHit = 0;
          lastStepKey = stepKey;
          const stepInfo = stepProvider.id === provider.id && stepModel === model ? info : (stepProvider.id === provider.id ? infos : planInfos)?.find((i) => i.id === stepModel);
          // Layer 6: on local models, intermediate steps think one level less than the picked effort to save latency;
          // cloud models keep the full picked effort on every step.
          const stepIsLocal = stepProvider.location === 'local' || stepProvider.kind === 'llamacpp';
          const stepEffort = agent && !planRound && !wrapUp && stepIsLocal ? oneLower(stepInfo?.reasoning, phaseEffort) : phaseEffort;
          failingProvider = stepProvider;
          failing = stepModel;
          liveContext(known ? Math.round(known.prompt + estMessages(apiMessages.slice(known.len))) : undefined, undefined, true);
          const rawMessages = [...systemMessages(), ...withFound(withProjectImages(apiMessages, project.images), asked, project.found)];
          const stepMessages = stepProvider.id === provider.id ? rawMessages : stripForeign(rawMessages);
          const stepParams = stepProvider.id === provider.id && stepModel === model ? cfg.params : settingsFor(stepProvider.id, stepModel).params;
          const body = {
            model: stepModel,
            messages: stepMessages,
            stream: true,
            stream_options: { include_usage: true },
            ...apiParams(compact ? { ...stepParams, json_schema: undefined } : stepParams, stepProvider), // the plan model's own settings (the Models tab of the provider)
            ...(planning && stepProvider.kind === 'llamacpp' ? { chat_template_kwargs: { enable_thinking: true } } : effortParams(stepInfo, planning ? 'low' : stepEffort, stepProvider.kind)),
            // an agent must answer with a tool call (its answer is finish's summary): llama.cpp then cannot write the call as text
            // (not with notes: Claude and Gemini forced to call write no words before it; a reply without one is nudged)
            ...(useTools && { tools: defs(), ...(wrapUp ? { tool_choice: 'none' } : (agentText && !notes) || (searchFirst && step === 1) ? { tool_choice: 'required' } : {}) }),
          } as ChatCompletionCreateParamsStreaming;
          const started = Date.now();
          usage = undefined;
          stopPhase = resumeAt !== undefined ? () => {} : await waitPhase(stepProvider, stepModel, send); // a carry-on request has its own label
          if (wrapUp) send('phase', { label: `${limit} reached: writing the answer from what was found…` });
          let streamed: StreamedRound;
          for (let tries = 1; ; tries++) {
            let got = false; // this request's first chunk came: what follows is the model's, and is not asked for twice
            try {
              streamed = await streamRound(
                stepProvider,
                body,
                ac.signal,
                () => {
                  got = true;
                  stopPhase(); // first chunk: the model is answering
                },
                (c, r) => {
                  const split = splitter.push(c);
                  add(split.content, r + split.reasoning);
                },
                { kind: compact ? 'compact' : 'chat', conversationId: conv.id, notebookId: conv.notebook_id, explicit: true, confirmLargePrompt: s.confirmLargePrompt || step > 1, bypassScope: assistantId },
                writing,
              );
              break;
            } catch (err) {
              // the first step has nothing to lose, and with Auto another model takes over (the catch below)
              if (!agent || step === 1 || got || tries > API_RETRIES || ac.signal.aborted || !transient(err)) throw err;
              stopPhase();
              const wait = RETRY_MS * 2 ** (tries - 1);
              send('phase', { label: `${friendlyError(err, stepProvider.name)}: trying again in ${Math.ceil(wait / 1000)} s (${tries}/${API_RETRIES})…` });
              await new Promise<void>((done) => {
                const stop = () => (clearTimeout(timer), done());
                const timer = setTimeout(() => (ac.signal.removeEventListener('abort', stop), done()), wait);
                ac.signal.addEventListener('abort', stop, { once: true });
              });
              if (ac.signal.aborted) throw err; // Stop during the wait: no other try
            }
          }
          usage = streamed.usage;
          if (streamed.loweredEffort && !warnedEffort) {
            warnedEffort = true;
            const { requested, applied } = streamed.loweredEffort;
            send('warning', {
              message: `${stepProvider.name} rejected reasoning effort "${requested}" for ${stepModel}; using ${applied ? `"${applied}"` : 'provider default'} instead.`,
            });
          }
          if (usage?.prompt_tokens) {
            known = { prompt: usage.prompt_tokens, len: apiMessages.length };
            liveContext(usage.prompt_tokens, usage.completion_tokens);
          }
          finish = streamed.finish ?? finish;
          cut = cutOff(streamed);
          stopPhase();
          const tail = splitter.flush();
          add(tail.content, tail.reasoning);
          endThinking(); // a turn may think and then only call tools
          thinkStart = undefined;
          genMs += Date.now() - started;
          completionTokens += usage?.completion_tokens ?? 0;
          if (usage?.completion_tokens) lastStepCompletion = usage.completion_tokens;
          billed.prompt += usage?.prompt_tokens ?? 0;
          billed.cached += usage?.cached ?? 0;
          const stepCost = costOf(usage, stepProvider.id, stepModel);
          usd += stepCost;
          savedUsd += savedOf(usage, stepProvider.id, stepModel);
          addRoleUsage(inPlanPhase ? 'plan' : 'execute', usage, stepCost, stepModel);
          if (stepProvider.id === provider.id) {
            const pTokens = usage?.prompt_tokens ?? 0;
            const cTokens = usage?.cached ?? 0;
            lastMain = { prompt: pTokens, cached: cTokens, at: Date.now() };
            if (pTokens >= 1000) {
              const curHit = Math.min(1, cTokens / pTokens);
              cacheDropped = prevMainHit >= 0.5 && curHit < 0.1;
              prevMainHit = curHit;
            }
          }
          spent();

          // The upstream (a gateway, or the model's own server) sometimes closes a stream early without an error. Ask the
          // model to carry on from what it wrote; its words go on in the same round, so the answer reads as one.
          if (cut === 'dropped' && resumes < MAX_RESUMES && !ac.signal.aborted) {
            resumes++;
            const written = rounds.at(-1)!.content;
            resumeAt ??= apiMessages.length;
            apiMessages.length = resumeAt; // a second try replaces the first one's request, not stacks on it
            if (written) apiMessages.push({ role: 'assistant', content: written }, { role: 'user', content: RESUME_PROMPT });
            send('phase', { label: `${stepProvider.name} closed the connection early: asking the model to carry on (${resumes}/${MAX_RESUMES})…` });
            step--; // the same step goes on: step 1's planning model and rules, and the step limit, stay as they were
            continue;
          }
          // the turn is whole now: the half written and the "carry on" request go, its full text follows with its calls
          if (resumeAt !== undefined) apiMessages.length = resumeAt;
          resumeAt = undefined;

          let calls = streamed.calls;
          if (agent && useTools && !calls.length && !wrapUp && !ac.signal.aborted) {
            // Layer 2: a call written out as JSON text becomes the real call. Layer 3: anything else gets a reminder.
            const said = rounds.at(-1)!.content;
            const fixed = callFromText(said, defs());
            if (fixed) {
              calls = [{ id: '', ...fixed }];
              rounds.at(-1)!.content = '';
            } else if (subJobs.pending()) {
              if (said) apiMessages.push({ role: 'assistant' as const, content: said, ...thoughtOf(rounds.at(-1)!, thoughts && stepProvider.id === provider.id) });
              rounds.push({ content: '', calls: [] });
              send('round', {});
              await waitForSubagents();
              if (ac.signal.aborted) break;
              continue;
            } else if (isCloud && notes && said.trim()) {
              const finishEntry = toolset?.entries.get('finish');
              const gate = finishEntry ? await finishEntry.run({ summary: said }, ac.signal) : { ok: true, text: said };
              if (!gate.ok) {
                const trimmedSaid = said.trim();
                const prevDraftLen = draftAnswerIdx >= 0 ? (rounds[draftAnswerIdx]?.content.trim().length ?? 0) : 0;
                if (trimmedSaid.length >= DRAFT_ANSWER_TEXT && (draftAnswerIdx < 0 || trimmedSaid.length >= prevDraftLen / 2)) {
                  draftAnswerIdx = rounds.length - 1;
                }
                apiMessages.push(
                  { role: 'assistant' as const, content: said, ...thoughtOf(rounds.at(-1)!, thoughts && stepProvider.id === provider.id) },
                  { role: 'user', content: reminder(gate.text) },
                );
                rounds.push({ content: '', calls: [] });
                send('round', {});
                continue;
              }
              const extra = gate.text.startsWith(said) ? gate.text.slice(said.length) : '';
              if (extra) add(extra, '');
              preserveDraft(rounds.at(-1)!.content.trim(), 'replace-last');
              finish = ended();
              break;
            } else if (nudges < MAX_NUDGES) {
              nudges++;
              apiMessages.push(...(said ? [{ role: 'assistant' as const, content: said, ...thoughtOf(rounds.at(-1)!, thoughts && stepProvider.id === provider.id) }] : []), { role: 'user', content: reminder(NUDGE) });
              rounds.push({ content: '', calls: [] });
              send('round', {});
              continue;
            } else {
              error = 'Stopped: the model kept answering without calling a tool (finish, ask_user or another one).';
              break;
            }
          }
          if (calls.length) nudges = 0;
          if (ac.signal.aborted || !calls.length || !useTools) break;
          if (wrapUp) {
            error = `Stopped: the AI kept calling tools after the ${limit.toLowerCase()}.`;
            break;
          }
          // an agent run's own token limit (or Paid API default cap): what it sent and wrote, minus what the provider read from its cache
          const overBudget = !!effectiveMaxTokens && priorRunTokens + billed.prompt - billed.cached + completionTokens > effectiveMaxTokens;
          const overMoney = !!agent?.maxUsd && priorRunUsd + usd > agent.maxUsd;
          if (step > maxRounds || overBudget || overMoney) {
            // These last calls are not run; the model answers from the results it already has.
            wrapUp = true;
            limit = overMoney ? `Money limit ($${agent!.maxUsd})` : overBudget ? `Token limit (${effectiveMaxTokens.toLocaleString('en')})` : `Tool limit (${maxRounds} rounds)`;
            apiMessages.push({ role: 'user', content: reminder(`${limit} reached. Do not call any more tools: answer now from the results so far (what is done, what is left), in the language of the user's earlier messages.`) });
            rounds.push({ content: '', calls: [] });
            send('round', {});
            continue;
          }

          const round = rounds.at(-1)!;
          if (agent && notes && !round.content.trim() && isMisroutedProgressNote(stepModel, round.reasoning)) {
            round.content = round.reasoning!.trim();
            round.reasoning = '';
            round.thinkMs = undefined;
            reasoning = rounds.map((x) => x.reasoning ?? '').filter(Boolean).join('\n\n');
            send('note', { content: round.content });
          }
          // "Drawing it now, wait…" written before image_create: the picture shows it, the words only clutter the reply
          // (a generation's agent says what it is doing as it goes: DIRECTOR)
          if (!conv.board_id && calls.every((c) => c.name === 'image_create' || c.name === 'video_create')) round.content = '';
          // a model (or gateway) may give two calls the same id: each gets its own, or the second would take the first's result
          round.calls = calls.map((c) => {
            const id = c.id && !usedIds.has(c.id) ? c.id : randomUUID();
            usedIds.add(id);
            return { id, name: c.name, args: c.args || '{}', status: 'pending' as const, extra: stepProvider.id === provider.id ? c.extra : undefined };
          });
          apiMessages.push({ role: 'assistant', content: round.content || null, tool_calls: toolCallParams(round.calls), ...thoughtOf(round, thoughts && stepProvider.id === provider.id) });
          const shown: ChatCompletionContentPart[] = []; // images tools opened, for a message after the results
          // a read that asks nothing: one that needs an OK is never started early with the reads before it
          const roundPhase = phase;
          const isRead = (x: ToolCall) => {
            if (dualPhase && roundPhase === 'plan' && planModeBlockReason(x, toolset!, folders, mustPlan)) return false;
            if (agent && hasFolders && mightBlockTool(dirs, x.name)) return false;
            const k = toolset!.entries.get(x.name)?.parallel ? approvalKey(toolset!, x) : 'no';
            return !k || isAlwaysAllowed(k);
          };
          const early = new Map<string, ReturnType<typeof runTool>>(); // calls already started, by id
          for (const [i, c] of round.calls.entries()) {
            if (ac.signal.aborted) break;
            const blocked = dualPhase && roundPhase === 'plan' ? planModeBlockReason(c, toolset!, folders, mustPlan) : null;
            if (blocked) {
              Object.assign(c, { status: 'error' as const, result: blocked, ms: 0 });
              send('tool', c);
              apiMessages.push({ role: 'tool', tool_call_id: c.id, content: blocked });
              continue;
            }
            if (agent && hasFolders) {
              const pre = await runPreToolHooks(dirs, c, ac.signal);
              if (pre.blocked) {
                Object.assign(c, { status: 'error' as const, result: pre.reason!, ms: 0 });
                send('tool', c);
                apiMessages.push({ role: 'tool', tool_call_id: c.id, content: pre.reason! });
                continue;
              }
            }
            let toModel: string | undefined; // a background subagent's "started": its call stays running for its report
            let key = approvalKey(toolset!, c);
            const isCmd = !!agent && (c.name === 'run_command' || c.name === 'app_smoke_run') && !!commandOf(c).trim();
            const passes = !key || isAlwaysAllowed(key);
            // Auto edits: a command the decision model rates low risk runs without the card (never a /plan or outward-git key)
            const mayAuto = isCmd && !passes && !key!.startsWith(PLAN_KEY) && liveApproval() === 'edits' && autoSafeCommands();
            if (isCmd && (passes || mayAuto)) {
              const r = await commandRisk(commandOf(c), conv, ac.signal, commandCwd(c, folders));
              if (passes && r !== null && r > RISKY) {
                key = `${PLAN_KEY}risky:${c.args}`;
                c.risky = true;
              } else if (mayAuto && r !== null && r < SAFE_RISK) {
                key = null;
                c.autoApproved = true;
              }
            }
            if (ac.signal.aborted) break;
            if (key && !isAlwaysAllowed(key)) {
              if (key.startsWith(PLAN_KEY)) c.once = true;
              if (key.startsWith(PLAN_KEY + FIRST_TEST_KEY)) c.firstTest = key.endsWith('locked') ? 'locked' : 'early';
              send('tool', c); // pending: the client shows Allow / Deny
              const d = await waitDecision(`${assistantId}/${c.id}`, ac.signal);
              if (ac.signal.aborted) break; // Stop, not a No: the call stays as it was, unrun
              if (d === 'always') allowAlways(key);
              if (d === 'deny') Object.assign(c, { status: 'denied', result: deniedText(`${assistantId}/${c.id}`) });
            }
            if (c.status !== 'denied') {
              if (!early.has(c.id)) {
                // reads next to each other start together; a change between two reads still comes between them
                const end = isRead(c) ? round.calls.findIndex((x, j) => j > i && !isRead(x)) : i + 1;
                for (const x of round.calls.slice(i, end < 0 ? undefined : end)) {
                  x.status = 'running';
                  x.startedAt = Date.now();
                  send('tool', x);
                  const callOwnerId = assistantId;
                  const callOwnerRounds = rounds;
                  early.set(
                    x.id,
                    // a helper's steps show on the page as it makes them
                    runTool(toolset!, x, ac.signal, (patch) => {
                      if (ac.signal.aborted) return; // a read started with others goes on after Stop: the saved reply stays as it was
                      Object.assign(x, patch);
                      if (callOwnerId !== assistantId) {
                        const updatedSteps = callOwnerRounds.some((r) => r.calls.length)
                          ? JSON.stringify(callOwnerRounds.filter((r) => r.content || r.calls.length || r.reasoning || r.said?.length))
                          : null;
                        run('UPDATE messages SET steps_json = ? WHERE id = ?', updatedSteps, callOwnerId);
                        send('tool', { ...x, _messageId: callOwnerId });
                      } else {
                        send('tool', x);
                      }
                    }),
                  );
                }
              }
              const r = await early.get(c.id)!;
              let text = !r.ok && streamed.finish === 'length' && !parses(c.args) ? CUT_CALL : r.text;
              const sig = canonicalCall(c.name, c.args);
              const norm = normalizeToolResult(c.name, text);
              const n = repeats.get(sig)?.text === norm ? repeats.get(sig)!.n + 1 : 1;
              repeats.set(sig, { text: norm, n });
              const streak = r.ok || ENDS_RUN.includes(c.name) ? 0 : (failStreaks.get(c.name) ?? 0) + 1;
              if (!ENDS_RUN.includes(c.name)) failStreaks.set(c.name, streak);
              recentWindow.push({ sig, norm });
              if (recentWindow.length > 6) recentWindow.shift();
              const wLen = recentWindow.length;
              const oscillating =
                wLen >= 4 &&
                recentWindow[wLen - 4].sig === recentWindow[wLen - 2].sig &&
                recentWindow[wLen - 4].norm === recentWindow[wLen - 2].norm &&
                recentWindow[wLen - 3].sig === recentWindow[wLen - 1].sig &&
                recentWindow[wLen - 3].norm === recentWindow[wLen - 1].norm &&
                recentWindow[wLen - 4].sig !== recentWindow[wLen - 3].sig;
              const fallbackAsk = dualPhase && roundPhase === 'execute' ? 'call enter_plan_mode to hand back to the planner, or call ask_user' : 'or call ask_user';
              if (agent && n >= REPEATS) {
                text += `\n\n[You made this exact call ${n} times and got the same result each time. Do not make it again: take another approach, ${fallbackAsk}.]`;
              } else if (agent && streak >= REPEATS) {
                text += `\n\n[${c.name} has failed ${streak} times in a row. Stop repeating variations: inspect the exact error, check inputs/environment, switch approach, ${fallbackAsk}.]`;
              } else if (agent && oscillating) {
                text += `\n\n[You are alternating between the same two calls with the same results. Break the loop: try a different approach, ${fallbackAsk}.]`;
              }
              if (agent && hasFolders && r.ok && !r.running) {
                const hookNote = await runPostToolHooks(dirs, c, ac.signal);
                if (hookNote) text = `${text}\n\n${hookNote}`;
              }
              if (r.args) c.args = r.args; // todo_write's whole list in place of its move: the saved and shown call (the model's own goes on in apiMessages)
              if (r.running) toModel = text; // sub.ts patches the call with the report when it comes
              else Object.assign(c, { status: r.ok ? 'done' : 'error', result: text, ms: Date.now() - c.startedAt! });
              if (!r.ok && !ENDS_RUN.includes(c.name)) check.fails = (check.fails ?? 0) + 1; // finish asks what they taught (agent/tools.ts)
              if (r.ok && /^(browser_\w+|screenshot)$/.test(c.name)) check.tried = (check.tried ?? 0) + 1; // a page looked at: finish takes it as a check of the code before it
              // what a browser call left on the page, for the user to watch: not sent to the model
              if (r.shot) c.shot = r.shot;
              if (r.picture && !r.image && !c.shot) c.shot = saveUpload(`${c.name}.jpeg`, { bytes: Buffer.from(r.picture), mime: 'image/jpeg' });
              if (r.pointer) c.pointer = r.pointer;
              if (r.image) {
                shown.push({ type: 'text', text: `${c.name} result:` }, r.image);
                if (!c.shot) {
                  const pic = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(r.image.image_url.url); // kept for the page too
                  if (pic) c.shot = saveUpload(`${c.name}.${pic[1].slice(6)}`, { bytes: Buffer.from(pic[2], 'base64'), mime: pic[1] });
                }
              }
              if (r.images?.length && info?.vision !== false) {
                shown.push({ type: 'text', text: `${c.name} result (${r.images.length} screenshot${r.images.length > 1 ? 's' : ''}):` }, ...r.images);
              }
              if (r.file) c.file = r.file;
              const stepGuard = guardOf(stepProvider);
              if (agent && stepGuard && !stepGuard.unrestricted && stepGuard.consecutiveToolErrors > 0 && streak >= stepGuard.consecutiveToolErrors) {
                error = `Stopped by Paid API loop guard: tool "${c.name}" failed ${streak} times in a row on ${stepProvider.name}. Inspect the error or adjust guardrails in Settings → Providers.`;
              }
            }
            send('tool', c);
            apiMessages.push({ role: 'tool', tool_call_id: c.id, content: toModel ?? c.result ?? '' });
            if (ac.signal.aborted) {
              for (const x of round.calls) if (x.status === 'running') x.status = 'pending'; // reads started with this one, never waited for
              break;
            }
            if (error) break;
          }
          if (shown.length) apiMessages.push({ role: 'user', content: shown });
          if (agent) pruneOldImages(apiMessages, 2, isCloud ? 4 : 2);
          if (ac.signal.aborted || error) break;
          // the folder as this step left it, for Go back to it (a step that only read has nothing to go back to)
          if (snapped && round.calls.some((c) => !READ_ONLY_TOOL.test(c.name)))
            await snapshot(conv.id, dirs, stepTag(assistantId, rounds.filter((r) => r.calls.length).length)).catch(() => undefined);
          rounds.push({ content: '', calls: [] });
          send('round', {});
          // An agent's finish or ask_user: its text is the answer, and the run ends here ('ask': it waits for the user).
          const done = agent ? round.calls.find((c) => ENDS_RUN.includes(c.name) && c.status === 'done') : undefined;
          // it would end while subagents still work: what it said shows, and it waits for their reports and goes on with them
          if (done && subJobs.pending()) {
            const said = (done.result ?? '').trim();
            if (said) {
              rounds.at(-1)!.content = said;
              send('note', { content: said });
              rounds.push({ content: '', calls: [] });
              send('round', {});
            }
            await waitForSubagents();
            if (ac.signal.aborted) break;
            pendingWaitNote = reminder(`You called ${done.name} while subagents still worked, so the run did not end: it waited for them. Work from what came in, then call ${done.name} again (or sub_agent_wait for the ones still working).`);
            continue;
          }
          if (done) {
            if (done.name === 'ask_user') savePlan(conv.id, done);
            const summary = done.result ?? '';
            const from = rounds.findLastIndex((r) => r !== round && r.calls.some((c) => !ENDS_RUN.includes(c.name))) + 1;
            const wrote = rounds.slice(from, -1).map((r) => r.content.trim()).filter(Boolean).join('\n\n');
            if (done.name === 'finish' && wrote.length >= ANSWER_TEXT && summary.length * 2 <= wrote.length) {
              if (draftAnswerIdx >= 0 && draftAnswerIdx < from) rounds[draftAnswerIdx].content = '';
              draftAnswerIdx = -1;
              for (const r of rounds.slice(from, -1)) r.content = ''; // said once, as the answer
              add(`${wrote}\n\n${summary}`, '');
            } else if (done.name === 'finish') {
              if (!preserveDraft(summary, 'finish-add')) add(summary, '');
            } else {
              draftAnswerIdx = -1;
              add(summary, '');
            }
            finish = done.name === 'ask_user' ? 'ask' : done.name === 'command_wait' ? 'wait' : ended();
            if (done.name === 'command_wait') parked = JSON.parse(done.args || '{}');
            break;
          }
          // a run's steps are kept as it goes, so a server restart loses none of them (markInterruptedRuns)
          if (agent) run('UPDATE messages SET content = ?, steps_json = ? WHERE id = ?', contentOf(), stepsOf(), assistantId);
        }
        break;
      } catch (err) {
        stopPhase();
        const flagged = failing !== AUTO ? noteModelError(failingProvider.id, failing, err) : null;
        const why = friendlyError(err, failingProvider.name);
        const msg = flagged ? `Model ${failing} ${flagged.label}: ${why}` : failing !== AUTO ? `${failing}: ${why}` : why;
        const next = candidates[candidates.indexOf(model) + 1];
        const nothingYet = ttft === undefined && rounds.length === 1 && !rounds[0].calls.length;
        if (auto && model !== AUTO && failingProvider.id === provider.id && failing === model && next && nothingYet && attempt < MAX_AUTO_TRIES && !ac.signal.aborted) {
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

    await subJobs.stopAll(); // the run ended (an error, a limit, Stop) with subagents still working: they end with it
    // Always persist what was generated, including after Stop. A call Stop caught waiting for approval or running is
    // saved as not run: the page stops showing it as busy, and the next message does not tell the model it ran.
    for (const pm of priorMessages) {
      let dirty = false;
      for (const c of pm.rounds.flatMap((r) => r.calls)) {
        if (c.status === 'pending' || c.status === 'running') {
          Object.assign(c, { status: 'error', result: NOT_RUN });
          dirty = true;
        }
        for (const s of c.sub?.steps ?? []) {
          if (s.status === 'pending' || s.status === 'running') {
            Object.assign(s, { status: 'error', result: NOT_RUN });
            dirty = true;
          }
        }
      }
      if (dirty) {
        const pmSteps = pm.rounds.some((r) => r.calls.length)
          ? JSON.stringify(pm.rounds.filter((r) => r.content || r.calls.length || r.reasoning || r.said?.length))
          : null;
        run('UPDATE messages SET steps_json = ? WHERE id = ?', pmSteps, pm.id);
      }
    }
    for (const c of rounds.flatMap((r) => r.calls)) {
      if (c.status === 'pending' || c.status === 'running') Object.assign(c, { status: 'error', result: NOT_RUN });
      for (const s of c.sub?.steps ?? []) if (s.status === 'pending' || s.status === 'running') Object.assign(s, { status: 'error', result: NOT_RUN });
    }
    preserveDraft('', 'save-fallback');
    const content = contentOf();
    const steps = stepsOf();
    if (!error && !ac.signal.aborted && cut === 'dropped' && !content && !reasoning && !steps) error = `${provider.name} closed the connection before sending an answer.`;
    const compacted = !!compact && !!content && !error && !ac.signal.aborted;
    // What the next message sends once the summary replaces the chat: the last reply's parts minus its messages and
    // attachments, plus the summary (estimated; the next reply reports the real total).
    const prev = history.findLast((m) => m.role === 'assistant' && m.stats_json)?.stats_json;
    const before = prev ? (JSON.parse(prev) as { context?: ContextSplit }).context : undefined;
    const after = compacted
      ? { ...(before ?? splitContext(parts)), chat: 0, files: 0, images: 0, imageCount: 0, summary: estTokens(earlierText(content)), estimated: true }
      : undefined;
    if (!content && !reasoning && !steps && (error || ac.signal.aborted)) {
      run('DELETE FROM messages WHERE id = ?', assistantId);
      setLeaf(conv.id, currentParentId);
    } else {
      const stats = buildStats(ac.signal.aborted ? 'stopped' : (cut ?? finish ?? undefined), after);
      run(
        'UPDATE messages SET content = ?, reasoning = ?, stats_json = ?, steps_json = ?, attachments_json = ? WHERE id = ?',
        content, reasoning, JSON.stringify(stats), steps, JSON.stringify(created(rounds)), assistantId,
      );
      if (compacted) {
        keepOnlySummary(conv.id, assistantId); // the summary replaces the chat: its messages are deleted
        for (const k of convTopLevel.keys()) if (k.startsWith(`${conv.id}:`)) convTopLevel.delete(k);
      }
    }
    if (error) send('error', { message: error });
  }
}

// A server restart ends every reply that was running. An agent run keeps its steps as it goes: it is marked
// 'interrupted', so its page offers to continue it.
export function markInterruptedRuns() {
  const cut = all<{ id: string; conversation_id: string; agent_dir: string | null; agent_project_id: string | null; agent_worktrees: string | null; steps_json: string }>(
    `SELECT m.id, m.conversation_id, c.agent_dir, c.agent_project_id, c.agent_worktrees, m.steps_json FROM messages m JOIN conversations c ON c.id = m.conversation_id
     WHERE c.agent_dir IS NOT NULL AND m.role = 'assistant' AND m.stats_json IS NULL AND m.steps_json IS NOT NULL`,
  );
  for (const m of cut) {
    // the calls it was waiting on or running never finished: shown as not run, not as busy forever
    const rounds = JSON.parse(m.steps_json) as Round[];
    for (const c of rounds.flatMap((r) => r.calls)) {
      if (c.status === 'pending' || c.status === 'running') Object.assign(c, { status: 'error', result: NOT_RUN });
      for (const s of c.sub?.steps ?? []) if (s.status === 'pending' || s.status === 'running') Object.assign(s, { status: 'error', result: NOT_RUN });
    }
    run(`UPDATE messages SET stats_json = '{"finishReason":"interrupted"}', steps_json = ? WHERE id = ?`, JSON.stringify(rounds), m.id);
  }
  // their end was never marked: the folder now is the nearest to how they left it, so Undo can still take them back
  // (a folder gone or grown too big gets no mark, and Undo keeps its files)
  for (const [cid, conv] of new Map(cut.map((m) => [m.conversation_id, m]))) if (existsSync(gitDir(cid))) void markEnd(cid, conversationDirs(conv)).catch(() => {});
}
