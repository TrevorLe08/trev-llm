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
  mcp: Item[]; // one per MCP tool definition
  tools?: Item[]; // one per built-in tool definition (the Trev's project_*, image_create, an agent's ws_* …)
  skills: Item[]; // one per skill line, plus the shared skill tools + instructions
  chat: number;
  summary?: number; // /compact summary standing in for the earlier messages
  project?: number; // the project's instructions + files
  files: number;
  images: number; // count, their token cost is unknown up front
}

export interface ContextSplit {
  system: number;
  mcp: number;
  tools: number;
  skills: number;
  chat: number;
  summary: number;
  project: number;
  files: number;
  images: number; // tokens
  imageCount: number;
  mcpItems: Item[];
  toolItems: Item[];
  skillItems: Item[];
  estimated: boolean; // true when the provider gave no prompt_tokens to calibrate against
}

// The user's profile as a system-prompt section, so the model knows who it is talking to.
export function aboutUser(u?: { name?: string; bio?: string }) {
  const lines = [u?.name?.trim() && `Tên: ${u.name.trim()}`, u?.bio?.trim() && `Giới thiệu: ${u.bio.trim()}`].filter(Boolean);
  return lines.length ? `Thông tin về người dùng:\n${lines.join('\n')}` : '';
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
  return rules.length ? `Response style the user chose:\n${rules.map((r) => `- ${r}`).join('\n')}` : '';
}

// Model-facing: the system prompt the user wrote (Models page), placed after the app's guidance and the style options so
// that it wins where they disagree.
export const userPrompt = (p: string) => p && `The user's own instructions for every answer (where they disagree with the style options or the app's defaults above, follow these):\n${p}`;

// Rough tokenizer-free estimate: ~4 ASCII chars per token, ~2 for other scripts (Vietnamese diacritics, CJK…).
export function estTokens(s: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of s) ch.charCodeAt(0) < 128 ? ascii++ : other++;
  return ascii / 4 + other / 2;
}

// Estimated tokens of API messages as sent (text parts only; images are counted apart).
export function estMessages(msgs: ChatCompletionMessageParam[]): number {
  let total = 0;
  for (const m of msgs) {
    if (typeof m.content === 'string') total += estTokens(m.content);
    else if (Array.isArray(m.content)) {
      for (const p of m.content) if (p.type === 'text') total += estTokens(p.text);
    }
    if ('tool_calls' in m && m.tool_calls) total += estTokens(JSON.stringify(m.tool_calls));
  }
  return total;
}

export const sum = (items: Item[]) => items.reduce((n, i) => n + i.tokens, 0);

// Tool definitions are re-sent with every request. MCP tools and the built-in ones count one by one; skills count as
// their line in the tool prompt, plus one shared item for skill_read/skill_run and the instructions around the list.
export function toolParts(t: Toolset | null): Pick<ContextParts, 'mcp' | 'tools' | 'skills'> {
  if (!t) return { mcp: [], tools: [], skills: [] };
  const defs = t.defs.map((d) => ({ name: 'function' in d ? d.function.name : '', tokens: estTokens(JSON.stringify(d)) }));
  const mcp = defs.filter((d) => d.name.startsWith('mcp__'));
  const skillTool = (n: string) => n === 'skill_read' || n === 'skill_run';
  const tools = defs.filter((d) => !d.name.startsWith('mcp__') && !skillTool(d.name));
  const lines = t.skillLines.map((l) => ({ name: l.name, tokens: estTokens(l.line) }));
  const shared = sum(defs.filter((d) => skillTool(d.name))) + estTokens(t.prompt) - sum(lines);
  return { mcp, tools, skills: shared > 0 ? [{ name: 'skill_read + skill_run + instructions', tokens: shared }, ...lines] : lines };
}

export const AUTO_COMPACT_RATIO = 0.9; // auto-compact earlier messages once context reaches 90% of the model's window
const MIN_COMPACT_CHAT = 1000;

// Decides whether earlier messages should be summarized before the next turn.
// Requires enough message tokens so static overhead (system prompt / project files) alone cannot trigger a loop.
export function shouldAutoCompact(p: {
  ctx?: number;
  lastUsed?: number;
  lastChat?: number;
  estHistory: number;
  isAgent: boolean;
  agentFallback: number;
}): boolean {
  if (p.ctx && p.ctx > 0) {
    const used = Math.max(p.lastUsed ?? 0, p.estHistory);
    if (used < p.ctx * AUTO_COMPACT_RATIO) return false;
    const chatTokens = Math.max(p.lastChat ?? 0, p.estHistory);
    return chatTokens >= Math.min(MIN_COMPACT_CHAT, p.ctx * 0.05);
  }
  return p.isAgent && p.estHistory >= p.agentFallback;
}

// Scales the text estimates so the parts add up to the real prompt_tokens; whatever text can't explain goes to images.
export function splitContext(p: ContextParts, promptTokens?: number): ContextSplit {
  const text = p.system + sum(p.mcp) + sum(p.tools ?? []) + sum(p.skills) + p.chat + (p.summary ?? 0) + (p.project ?? 0) + p.files;
  const images = promptTokens && p.images ? Math.max(0, promptTokens - text) : 0;
  const k = !promptTokens ? 1 : text ? (promptTokens - images) / text : 0;
  const scale = (items: Item[]) => items.map((i) => ({ name: i.name, tokens: Math.round(i.tokens * k) })).sort((a, b) => b.tokens - a.tokens);
  const mcpItems = scale(p.mcp);
  const toolItems = scale(p.tools ?? []);
  const skillItems = scale(p.skills);
  const system = Math.round(p.system * k);
  const files = Math.round(p.files * k);
  const summary = Math.round((p.summary ?? 0) * k);
  const project = Math.round((p.project ?? 0) * k);
  const mcp = sum(mcpItems);
  const tools = sum(toolItems);
  const skills = sum(skillItems);
  // chat takes the rounding remainder (and template overhead) so the total is exact
  const chat = promptTokens ? promptTokens - images - system - mcp - tools - skills - files - summary - project : Math.round(p.chat);
  return { system, mcp, tools, skills, chat, summary, project, files, images, imageCount: p.images, mcpItems, toolItems, skillItems, estimated: !promptTokens };
}
