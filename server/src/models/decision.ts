import { readCommand } from '../agent/command-risk.ts';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ConversationRow, ProviderRow } from '../core/db.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { logUsage, type Use } from '../core/usage.ts';
import { assertMayUse, mayUseHelper } from '../chat/privacy.ts';
import { checkPaidRequest } from '../chat/paid-guard.ts';
import { type Custom, ModelChoice, asSaved, choiceProvider, geminiModels, resolveChoice } from './endpoint.ts';
import { googleBase } from './gemini.ts';
import { listModels, type Effort } from './providers.ts';
import { vendorOf } from './vendors.ts';

// The decision model (Roles page, Decision): a "System One" model such as TypeSafe's Jev, asked at a router's
// /systemone endpoint (9Router: POST {base}/systemone). It writes no text: it answers typed questions about a state
// (choice: one label of a set; noul: how likely a statement is true; score: a level of an ordered scale). Without one,
// every use below falls back to what Trev did before (regexes, the model's own judgement, the approval mode).
export const DecisionChoice = ModelChoice;
export type DecisionChoice = ModelChoice;

export function decisionChoice(): DecisionChoice | null {
  try {
    return resolveChoice(DecisionChoice.parse(JSON.parse(getSetting('decision') ?? 'null')));
  } catch {
    return null;
  }
}
export const setDecisionChoice = (c: DecisionChoice | null) => setSetting('decision', c && JSON.stringify(asSaved(c)));

// Decision models when the provider lists any by name, else every text model (one can be typed too; saving tries it). A
// decision API's sub provider: Ollama lists what it has pulled; the others offer the models their docs name.
const DECIDES = /jev|systemone|system-one|decision/i;
const KNOWN: Partial<Record<Custom['api'], string[]>> = {
  systemone: ['jev-latest', 'jev-1.14.0', 'jev-1.13.0', 'typesafe/jev-1.13'],
  'openai-decisions': ['typesafe-ai/jev'],
  'google-decisions': ['gemini-decision-1', 'gemini-decision-2'],
};
export async function decisionModels(p: ProviderRow, c?: DecisionChoice) {
  const api = c?.custom?.api;
  const isGoogle = api === 'google-decisions' || (!api && (p.kind === 'gemini' || vendorOf(p) === 'gemini'));
  if (isGoogle) {
    const listed = await geminiModels(p, 'decision').catch(() => [] as string[]);
    return [...new Set([...listed, ...(KNOWN['google-decisions'] ?? [])])];
  }
  if (api && api !== 'openai' && api !== 'ollama-decide') return KNOWN[api] ?? [];
  const ids = (await listModels(p)).filter((m) => m.type !== 'embedding').map((m) => m.id);
  const named = ids.filter((id) => DECIDES.test(id));
  return named.length ? named : ids;
}

// ---------- asking ----------

// Model-facing. criteria of a choice: label → what it means; of a score: its levels, lowest first.
export type Question =
  | { type: 'choice'; instructions: string; criteria: Record<string, string> }
  | { type: 'noul'; instructions: string }
  | { type: 'score'; instructions: string; criteria: string[] };
// per question: a choice's label, a noul's probability (0..1), a score's level (0..levels-1, fractional); null: none
export type Answers = Record<string, string | number | null>;

// The three shapes of a decision request (all POST JSON): TypeSafe's System One at {base}/systemone (9Router, TypeSafe,
// OpenRouter, Ollama, Vercel's /typesafe/v1, DigitalOcean): `state` and a map of questions; OpenAI's Decisions at
// {base}/decisions (Vercel's /v1, OpenAI): `input` and an array of questions; Google's Decisions at {base}/decisions
// (Gemini API, v1beta): `input` and a map, its key in x-goog-api-key. A base URL that already ends in /systemone or
// /decisions is used as it is (OpenRouter's /api/alpha/decisions, AI/ML API's /v1/decisions take System One's body).
type Wire = 'systemone' | 'openai' | 'google';
const wireOf = (api: Custom['api'] | undefined): Wire => (api === 'openai-decisions' ? 'openai' : api === 'google-decisions' ? 'google' : 'systemone');

// OpenAI's shape: a list, a noul is a "predicate", a choice's options and a score's levels are lists of objects
const openaiQuestion = (name: string, q: Question) =>
  q.type === 'choice'
    ? { name, type: 'choice', instructions: q.instructions, choices: Object.entries(q.criteria).map(([value, description]) => ({ value, description })) }
    : q.type === 'score'
      ? { name, type: 'score', instructions: q.instructions, levels: q.criteria.map((label) => ({ label })) }
      : { name, type: 'predicate', instructions: q.instructions };

export function decisionRequest(api: Custom['api'] | undefined, base: string, key: string, model: string, state: string, questions: Record<string, Question>) {
  const wire = wireOf(api);
  const b = base.replace(/\/+$/, '');
  const url = /\/(systemone|decisions)$/.test(b) ? b : `${b}/${wire === 'systemone' ? 'systemone' : 'decisions'}`;
  const body =
    wire === 'openai'
      ? { model, input: state, questions: Object.entries(questions).map(([k, q]) => openaiQuestion(k, q)) }
      : wire === 'google'
        ? { model, input: state, questions }
        : { model, state, questions };
  const auth: Record<string, string> = !key ? {} : wire === 'google' ? { 'x-goog-api-key': key } : { authorization: `Bearer ${key}` };
  return { url, init: { method: 'POST', headers: { 'content-type': 'application/json', ...auth }, body: JSON.stringify(body) } };
}

type Answer = { type?: string; name?: string; choice?: string; value?: string; noul?: number; probability?: number; score?: number };
type Reply = { answers?: Record<string, Answer> | Answer[]; usage?: { input_tokens?: number; total_input_tokens?: number; output_tokens?: number }; error?: { message?: string } | string; message?: string };
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);

// Each question's answer (null: a refusal, none, or a label outside the set), and the tokens counted.
export function decisionAnswers(body: Reply, questions: Record<string, Question>) {
  const answers: Answers = {};
  for (const [k, q] of Object.entries(questions)) {
    const a = Array.isArray(body.answers) ? body.answers.find((x) => x.name === k) : body.answers?.[k];
    if (!a || a.type === 'refusal') answers[k] = null;
    else if (q.type === 'choice') {
      const pick = a.choice ?? a.value;
      answers[k] = pick && Object.hasOwn(q.criteria, pick) ? pick : null;
    } else if (q.type === 'noul') answers[k] = num(a.noul ?? a.probability);
    else answers[k] = num(a.score);
  }
  const u = body.usage;
  return { answers, input: u?.input_tokens ?? u?.total_input_tokens ?? 0, output: u?.output_tokens ?? 0 };
}

const CLIP = 2000; // characters of a message: what it asks for is at the start
const WAIT = 3000; // ms; past this each use falls back (Jev usually answers in under 1.5 s)

// Every question about one `state`, in one request (they are answered independently).
export async function ask(c: DecisionChoice, state: string, questions: Record<string, Question>, use: Use, signal: AbortSignal, conv?: ConversationRow) {
  const p = choiceProvider(c);
  assertMayUse(p, conv); // local-only mode may have been turned on since the model was picked
  if (use.kind !== 'test') {
    checkPaidRequest(p, {
      kind: use.kind,
      conversationId: use.conversationId,
      isExplicit: use.explicit ?? false,
      consumeBypass: true,
      recordBurst: true,
    });
  }
  const api = resolveChoice(c).custom?.api;
  // a Google provider (not a sub provider) asks Google's Decisions API, which lives under v1beta
  const google = !api && (p.kind === 'gemini' || vendorOf(p) === 'gemini');
  const googleRoot = googleBase(p.base_url) || 'https://generativelanguage.googleapis.com';
  const r = decisionRequest(google ? 'google-decisions' : api, google ? `${googleRoot}/v1beta` : p.base_url, p.api_key, c.model, state, questions);
  const res = await fetch(r.url, { ...r.init, signal });
  const body = (await res.json().catch(() => ({}))) as Reply;
  if (!res.ok) throw new Error((typeof body.error === 'string' ? body.error : body.error?.message) ?? body.message ?? `HTTP ${res.status}`);
  const a = decisionAnswers(body, questions);
  logUsage(use, p.id, c.model, { input: a.input, output: a.output });
  return a.answers;
}

// One choice question; throws when the model answers none of `labels` (a model that cannot answer is found out).
export async function choose<L extends string>(c: DecisionChoice, state: string, instructions: string, labels: Record<L, string>, use: Use, signal: AbortSignal, conv?: ConversationRow) {
  const pick = (await ask(c, state, { q: { type: 'choice', instructions, criteria: labels } }, use, signal, conv)).q;
  if (typeof pick !== 'string') throw new Error(`the model answered no choice of ${Object.keys(labels).join(', ')}`);
  return pick as L;
}

// The decision model's answers, or null when there is none or it failed (the caller then does what it did before).
async function tryAsk(state: string, questions: Record<string, Question>, use: Use, signal: AbortSignal, conv?: ConversationRow, onlyLocal = false) {
  const c = decisionChoice();
  if (!c || !state.trim()) return null;
  try {
    const p = choiceProvider(c);
    if ((onlyLocal && p.location === 'cloud') || !mayUseHelper(p, conv)) return null;
    return await ask(c, state, questions, use, AbortSignal.any([signal, AbortSignal.timeout(WAIT)]), conv);
  } catch {
    return null;
  }
}
const useOf = (conv?: ConversationRow): Use => ({ kind: 'decision', conversationId: conv?.id, notebookId: conv?.notebook_id, explicit: false });

// ---------- Auto: what a message needs (models/auto.ts) and how hard it is (the reasoning effort) ----------

// Model-facing: the criteria of each choice.
export const NEEDS = {
  code: 'Writing, reading, explaining or fixing code, an error message or a program',
  reasoning: 'Math, a proof, a puzzle or a multi-step analysis that needs careful thinking',
  quick: 'A greeting, chit-chat or a short simple question with a short answer',
  general: 'Anything else: writing, explaining, advice, a longer everyday question',
} as const;
export type NeedLabel = keyof typeof NEEDS;
export const NEED_ASK = 'What does this message need from the assistant that answers it?';
// Model-facing: one level per reasoning effort, none to high (EFFORTS' first four).
const HARD = [
  'Trivial: a greeting, a thank-you or a fact anyone knows',
  'Easy: a short explanation or a simple everyday task',
  'Medium: needs some thought, several steps or care with details',
  'Hard: a proof, a tricky bug, a design or a long multi-step problem',
];
const LEVELS: Effort[] = ['none', 'low', 'medium', 'high'];
export const effortOfScore = (score: number | null): Effort | null => (score === null ? null : LEVELS[Math.min(3, Math.max(0, Math.round(score)))]);

export async function decideAuto(lastUser: string, conv: ConversationRow, signal: AbortSignal) {
  const a = await tryAsk(
    `User message:\n${lastUser.slice(0, CLIP)}`,
    { need: { type: 'choice', instructions: NEED_ASK, criteria: NEEDS }, hard: { type: 'score', instructions: 'How much thinking does a good answer to this message take?', criteria: HARD } },
    useOf(conv),
    signal,
    conv,
  );
  return { need: (a?.need as NeedLabel | null) ?? null, effort: effortOfScore((a?.hard as number | null) ?? null) };
}

// ---------- a secret about to go to a cloud model ----------

// Plain credentials: API keys of the big providers, tokens, private keys, a password typed out.
const SECRET = /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bAIza[0-9A-Za-z_-]{35}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:password|passwd|pwd|mật khẩu)\s*[:=]\s*\S{4,}/i;

// 'pattern': it holds a credential's shape; 'model': a decision model on this computer thinks it holds one (one in the
// cloud is never sent the text: that would leak what it checks). null: nothing found.
export async function secretIn(text: string, signal: AbortSignal): Promise<'pattern' | 'model' | null> {
  if (SECRET.test(text)) return 'pattern';
  const a = await tryAsk(`Message:\n${text.slice(0, CLIP * 4)}`, { secret: { type: 'noul', instructions: 'Does this message contain a password, API key, access token, private key or other secret credential?' } }, useOf(), signal, undefined, true);
  return ((a?.secret as number | null) ?? 0) > 0.6 ? 'model' : null;
}

// ---------- notebook: do the passages found answer the question ----------

const PASSAGES = 24_000; // characters of passages sent: about 6k tokens, well inside the model's window

// false when the decision model is fairly sure the passages do not answer it; null: not asked or no answer.
export async function passagesAnswer(question: string, passages: string, conv: ConversationRow, signal: AbortSignal) {
  const a = await tryAsk(`User message:\n${question.slice(0, CLIP)}\n\nPassages found in the user's documents:\n${passages.slice(0, PASSAGES)}`, { covers: { type: 'noul', instructions: 'Do these passages contain what is needed to answer the user message?' } }, useOf(conv), signal, conv);
  const p = (a?.covers as number | null) ?? null;
  return p === null ? null : p >= 0.3;
}

// ---------- agent: does the user ask this run to use subagents ----------

// false when the message only names subagents as the work's topic ("add a subagent feature to my harness"): asked only
// when the message names them. null: not asked or no answer (chat/generate.ts then reads the words).
export async function asksForSubagents(lastUser: string, conv: ConversationRow, signal: AbortSignal) {
  const a = await tryAsk(
    `User message to a coding agent:\n${lastUser.slice(0, CLIP)}`,
    {
      use: {
        type: 'noul',
        instructions:
          'Does the user ask the agent itself to use subagents (helpers it gives parts of this task to) while doing this task? No when subagents are only what the task is about, such as building, fixing or explaining a subagent feature of some program.',
      },
    },
    useOf(conv),
    signal,
    conv,
  );
  const p = (a?.use as number | null) ?? null;
  return p === null ? null : p > 0.5;
}

// ---------- agent: a command that may do damage ----------

// What the project's package scripts a command runs do ("npm test", "pnpm run dev"): the name alone told the model
// nothing, and it rated `npm test` risky. Only package.json at the folder's top is read.
const RUNS_SCRIPT = /^(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run(?:-script)?\s+)?([\w:.-]+)/i;
export function scriptsRun(command: string, dir: string | null) {
  if (!dir) return '';
  let scripts: Record<string, unknown>;
  try {
    scripts = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts ?? {};
  } catch {
    return '';
  }
  const names = command.split(/[;\r\n]|&&|\|\|/).map((s) => RUNS_SCRIPT.exec(s.trim().replace(/^&\s*/, ''))?.[1]);
  return [...new Set(names)]
    .filter((n): n is string => !!n && typeof scripts[n] === 'string')
    .map((n) => `"${n}": ${scripts[n]}`)
    .join('\n');
}

// A command that may delete, overwrite or reach beyond the project is asked even when the approval mode or an "Always"
// would let it run. In Auto edits, a score below SAFE_RISK runs without asking (autoSafeCommands). The rules of
// agent/command-risk.ts say so at once; only what they cannot tell goes to the decision model, and only when the user
// turned that on (askModel): it takes up to 3 s for each command. A command that hides what it runs (encoded PowerShell under any prefix of -EncodedCommand,
// base64 decoded and run, a string run as code, a download piped into a shell) cannot be judged from its text: always
// rated 1, decision model or not.
export const HIDDEN_CODE =
  /\b(powershell|pwsh)(\.exe)?\b[^|;&\n]*\s[-/]e(c|n[a-z]*)?\b|FromBase64String|\biex\b|Invoke-Expression|\bbase64\s+(-d|--decode)\b|\|\s*(sh|bash|zsh|pwsh|powershell)(\.exe)?\b/i;

export const RISKY = 0.5;
export const SAFE_RISK = 0.2;

export const autoSafeCommands = () => getSetting('agent_auto_safe') !== '0';
export const setAutoSafeCommands = (on: boolean) => setSetting('agent_auto_safe', on ? null : '0');

export const askModel = () => getSetting('agent_risk_model') === '1';
export const setAskModel = (on: boolean) => setSetting('agent_risk_model', on ? '1' : null);

// `cwd`: the folder the command runs in (a run over several folders), for the package.json whose scripts it runs.
export async function commandRisk(command: string, conv: ConversationRow, signal: AbortSignal, cwd?: string): Promise<number | null> {
  if (HIDDEN_CODE.test(command)) return 1;
  const verdict = readCommand(command, cwd || conv.agent_dir || process.cwd());
  if (verdict !== 'unclear') return verdict === 'danger' ? 1 : 0;
  if (!askModel()) return null;
  const scripts = scriptsRun(command, cwd ?? conv.agent_dir);
  const a = await tryAsk(
    `${process.platform === 'win32' ? 'PowerShell' : 'Shell'} command an AI agent wants to run in a project folder:\n${command.slice(0, CLIP)}${scripts ? `\n\nThe package.json scripts it runs:\n${scripts.slice(0, CLIP)}` : ''}`,
    {
      risky: {
        type: 'noul',
        instructions:
          "Could this command delete or overwrite data outside what the project rebuilds (uncommitted changes and git history are data), change the system outside the project folder, or send data out? Running the project's own tests, build or dev server, or a script file of the project, is normal work and not a risk by itself: judge what it runs.",
      },
    },
    useOf(conv),
    signal,
    conv,
  );
  if (typeof a?.risky !== 'number') return null;
  // only part of it was judged: never low enough to run without asking
  return command.length > CLIP || scripts.length > CLIP ? Math.max(a.risky, SAFE_RISK) : a.risky;
}

export async function riskyCommand(command: string, conv: ConversationRow, signal: AbortSignal, cwd?: string) {
  return ((await commandRisk(command, conv, signal, cwd)) ?? 0) > RISKY;
}

export async function safeCommand(command: string, conv: ConversationRow, signal: AbortSignal, cwd?: string) {
  const r = await commandRisk(command, conv, signal, cwd);
  return r !== null && r < SAFE_RISK;
}
