import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import type { Toolset } from '../tools/index.ts';
import type { Style } from './schema.ts';

// What the prompt is made of, in estimated tokens. Providers only report the total, so the split is estimated.
export interface Item {
  name: string;
  tokens: number;
}

export interface ContextParts {
  system: number;
  systemItems?: Item[]; // built-in system/agent/UI/skill-guide instructions
  userInstructions?: number;
  userInstructionItems?: Item[]; // model prompt, profile, response style, project instructions
  memory?: Item[]; // workspace rule/memory files (AGENTS.md, AGENT.md, CLAUDE.md)
  mcp: Item[]; // one per MCP tool definition
  mcpInstructions?: Item[]; // instructions advertised by connected MCP servers
  tools?: Item[]; // one per built-in tool definition (ws_*, nb_*, project_*, skill_read, skill_run, image_create…)
  skills: Item[]; // one per custom user skill line
  chat: number;
  summary?: number; // /compact summary standing in for the earlier messages
  project?: number; // the project's instructions + files
  files: number;
  images: number; // count, their token cost is unknown up front
}

export interface ContextSplit {
  system: number;
  userInstructions: number;
  memory: number;
  mcp: number;
  mcpInstructions: number;
  tools: number;
  skills: number;
  chat: number;
  summary: number;
  project: number;
  files: number;
  images: number; // tokens
  imageCount: number;
  systemItems: Item[];
  userInstructionItems: Item[];
  memoryItems: Item[];
  mcpItems: Item[];
  mcpInstructionItems: Item[];
  toolItems: Item[];
  skillItems: Item[];
  estimated: boolean; // true when the provider gave no prompt_tokens to calibrate against
}

// The user's profile as a system-prompt section, so the model knows who it is talking to.
export function aboutUser(u?: { name?: string; bio?: string }) {
  const lines = [u?.name?.trim() && `Name: ${u.name.trim()}`, u?.bio?.trim() && `About: ${u.bio.trim()}`].filter(Boolean);
  return lines.length ? `About the user (use it where it matters to the question; never bring it into one it does not):\n${lines.join('\n')}` : '';
}

// Model-facing: the Personalization settings as a system-prompt section. 'default' adds nothing.
const TONES: Record<string, string> = {
  professional: 'Be polished and precise, with a businesslike tone.',
  friendly: 'Be warm and chatty, like a friend who knows the subject well.',
  candid: 'Be direct and honest; say plainly when something is wrong, while staying encouraging.',
  quirky: 'Be playful and imaginative; light humour is welcome.',
  efficient: 'Be concise and plain; skip pleasantries and filler.',
  nerdy: 'Be curious and enthusiastic about details; explain the why behind things.',
  cynical: 'Be critical and dryly sarcastic, but still genuinely helpful and accurate.',
};
const LEVELS: Record<string, { more: string; less: string }> = {
  warmth: { more: 'Show warmth and empathy.', less: 'Keep emotional language to a minimum.' },
  enthusiasm: { more: 'Sound energetic and excited.', less: 'Keep a calm, even tone.' },
  emoji: { more: 'Use emoji where they fit.', less: 'Do not use emoji.' },
  visual: { more: 'Use tables, diagrams (in code blocks) and worked examples when they help.', less: 'Avoid tables and heavy formatting; keep answers mostly prose.' },
  headers: { more: 'Organise answers with headings and bullet lists.', less: 'Prefer flowing paragraphs over headings and bullet lists.' },
};

export function styleGuide(s?: Style) {
  const levels = Object.entries(LEVELS).map(([k, v]) => {
    const level = s?.[k as keyof Style];
    return level === 'more' || level === 'less' ? v[level] : '';
  });
  const rules = [s?.tone && TONES[s.tone], ...levels].filter(Boolean);
  // a cynical tone or emoji in a cover letter the user asked for would harm them: the style is for the chat, not what they send
  const scope = 'Keep this style in your replies without mentioning these rules. Text written for the user to send or keep (an email, a letter, a CV, a report, code comments) takes the tone its purpose needs.';
  return rules.length ? `Response style the user chose:\n${rules.map((r) => `- ${r}`).join('\n')}\n${scope}` : '';
}

// Model-facing: the system prompt the user wrote (the Models tab of the provider), placed after the app's guidance and the style options so
// that it wins where they disagree.
export const userPrompt = (p: string) => p && `The user's own instructions for every answer (where they disagree with the style options or the app's defaults above, follow these):\n${p}`;

// Rough tokenizer-free estimate: ~4 ASCII chars per token, ~2 for other scripts (Vietnamese diacritics, CJK…).
export function estTokens(s: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of s) ch.charCodeAt(0) < 128 ? ascii++ : other++;
  return ascii / 4 + other / 2;
}

// Estimated tokens of API messages as sent (text parts + assistant reasoning_content; images are counted apart).
export function estMessages(msgs: ChatCompletionMessageParam[]): number {
  let total = 0;
  for (const m of msgs) {
    if (typeof m.content === 'string') total += estTokens(m.content);
    else if (Array.isArray(m.content)) {
      for (const p of m.content) if (p.type === 'text') total += estTokens(p.text);
    }
    if ('tool_calls' in m && m.tool_calls) total += estTokens(JSON.stringify(m.tool_calls));
    const rc = (m as { reasoning_content?: unknown }).reasoning_content;
    if (typeof rc === 'string' && rc) total += estTokens(rc);
  }
  return total;
}

export function countMessageImages(msgs: ChatCompletionMessageParam[]): number {
  let total = 0;
  for (const m of msgs) {
    if (Array.isArray(m.content)) {
      for (const p of m.content) if (p.type === 'image_url') total++;
    }
  }
  return total;
}

export const sum = (items: Item[]) => items.reduce((n, i) => n + i.tokens, 0);

// Tool definitions are re-sent with every request. Built-in tools (including skill_read/skill_run) go under `tools`;
// custom MCP tools go under `mcp`; custom skill catalog lines go under `skills`; MCP server instructions go under
// `mcpInstructions`; and the system framing around the skill list goes to `skillGuide` (counted under System).
export function toolParts(t: Toolset | null): Pick<ContextParts, 'mcp' | 'mcpInstructions' | 'tools' | 'skills'> & { skillGuide: number } {
  if (!t) return { mcp: [], mcpInstructions: [], tools: [], skills: [], skillGuide: 0 };
  const defs = t.defs.map((d) => ({ name: 'function' in d ? d.function.name : '', tokens: estTokens(JSON.stringify(d)) }));
  const mcp = defs.filter((d) => d.name.startsWith('mcp__'));
  const tools = defs.filter((d) => !d.name.startsWith('mcp__'));
  const skills = t.skillLines.map((l) => ({ name: l.name, tokens: estTokens(l.line) }));
  const mcpInstructions = (t.mcpInstructions ?? []).map((m) => ({ name: m.name, tokens: estTokens(m.text) }));
  const skillGuide = Math.max(0, estTokens(t.prompt) - sum(skills) - sum(mcpInstructions));
  return { mcp, mcpInstructions, tools, skills, skillGuide };
}

export const AUTO_COMPACT_RATIO = 0.9; // default: auto-compact earlier messages once context reaches 90% of the model's window
export const MIN_AUTO_COMPACT_PCT = 10;
export const MAX_AUTO_COMPACT_PCT = 90;
export const MIN_AUTO_COMPACT_TOKENS = 8_000; // floor so low % on small-context models never causes constant compacting
const MIN_COMPACT_CHAT = 1000;

/** Converts a saved `auto_compact_pct` (10..90) into a clamped decimal ratio, defaulting to 0.9. */
export function autoCompactRatio(pct?: number): number {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return AUTO_COMPACT_RATIO;
  return Math.min(MAX_AUTO_COMPACT_PCT, Math.max(MIN_AUTO_COMPACT_PCT, Math.round(pct))) / 100;
}

/** Computes the token count at which auto-compact fires, respecting the 8k safe floor and 90% cap. */
export function autoCompactThreshold(ctx: number, ratio = AUTO_COMPACT_RATIO): number {
  const maxAllowed = Math.round(ctx * AUTO_COMPACT_RATIO);
  const floor = Math.min(MIN_AUTO_COMPACT_TOKENS, maxAllowed);
  return Math.min(maxAllowed, Math.max(Math.round(ctx * ratio), floor));
}

// Decides whether earlier messages should be summarized before the next turn.
// Requires enough message tokens so static overhead (system prompt / project files) alone cannot trigger a loop.
export function shouldAutoCompact(p: {
  ctx?: number;
  lastUsed?: number;
  lastChat?: number;
  estHistory: number;
  isAgent: boolean;
  agentFallback: number;
  ratio?: number;
}): boolean {
  if (p.ctx && p.ctx > 0) {
    const used = Math.max(p.lastUsed ?? 0, p.estHistory);
    const threshold = autoCompactThreshold(p.ctx, p.ratio ?? AUTO_COMPACT_RATIO);
    if (used < threshold) return false;
    const chatTokens = Math.max(p.lastChat ?? 0, p.estHistory);
    return chatTokens >= Math.min(MIN_COMPACT_CHAT, p.ctx * 0.05);
  }
  return p.isAgent && p.estHistory >= p.agentFallback;
}

// Scales the text estimates so the parts add up to the real prompt_tokens; whatever text can't explain goes to images.
export function splitContext(p: ContextParts, promptTokens?: number): ContextSplit {
  const sysList = p.systemItems ?? [];
  const userList = p.userInstructionItems ?? [];
  const memList = p.memory ?? [];
  const mcpInstrList = p.mcpInstructions ?? [];
  const sysBase = sysList.length ? sum(sysList) : p.system;
  const userBase = userList.length ? sum(userList) : (p.userInstructions ?? 0);
  const text =
    sysBase +
    userBase +
    sum(memList) +
    sum(p.mcp) +
    sum(mcpInstrList) +
    sum(p.tools ?? []) +
    sum(p.skills) +
    p.chat +
    (p.summary ?? 0) +
    (p.project ?? 0) +
    p.files;
  const images = promptTokens && p.images ? Math.max(0, promptTokens - text) : 0;
  const rawK = !promptTokens ? 1 : text ? (promptTokens - images) / text : 0;
  const k = !promptTokens ? 1 : Math.min(2.5, rawK);
  const scale = (items: Item[]) => items.map((i) => ({ name: i.name, tokens: Math.round(i.tokens * k) })).sort((a, b) => b.tokens - a.tokens);
  const systemItems = sysList.length ? scale(sysList) : [];
  const userInstructionItems = userList.length ? scale(userList) : [];
  const memoryItems = scale(memList);
  const mcpItems = scale(p.mcp);
  const mcpInstructionItems = scale(mcpInstrList);
  const toolItems = scale(p.tools ?? []);
  const skillItems = scale(p.skills);
  const system = sysList.length ? sum(systemItems) : Math.round(p.system * k);
  const userInstructions = userList.length ? sum(userInstructionItems) : Math.round((p.userInstructions ?? 0) * k);
  const memory = sum(memoryItems);
  const files = Math.round(p.files * k);
  const summary = Math.round((p.summary ?? 0) * k);
  const project = Math.round((p.project ?? 0) * k);
  const mcp = sum(mcpItems);
  const mcpInstructions = sum(mcpInstructionItems);
  const tools = sum(toolItems);
  const skills = sum(skillItems);
  // chat takes the rounding remainder (and template overhead) so the total is exact
  const chat = promptTokens
    ? promptTokens - images - system - userInstructions - memory - mcp - mcpInstructions - tools - skills - files - summary - project
    : Math.round(p.chat);
  return {
    system,
    userInstructions,
    memory,
    mcp,
    mcpInstructions,
    tools,
    skills,
    chat,
    summary,
    project,
    files,
    images,
    imageCount: p.images,
    systemItems,
    userInstructionItems,
    memoryItems,
    mcpItems,
    mcpInstructionItems,
    toolItems,
    skillItems,
    estimated: !promptTokens,
  };
}
