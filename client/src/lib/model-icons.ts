import { isBuiltIn } from './location.ts';
import { LOBE, type LobeGroup } from './lobe-icon-list.ts';

// The logos the app ships: LobeHub Icons (lib/lobe-icon-list.ts, drawn by components/models/ModelIcon.tsx), in groups
// as on icons.lobehub.com: models, providers (hosts, clouds), apps. Names come in many shapes ("groq/openai/gpt-oss-120b",
// "oc/minimax-m3.1-flash-free"), so the guess looks at the whole id, first match wins; logos not listed here are only
// offered in the picker. The order here is also the order of the picker, ahead of the rest.
export type LogoKey = (typeof LOBE)[number][0];
const GUESS: [LogoKey, RegExp | null][] = [
  ['gemma', /gemma/],
  ['gemini', /gemini(?!.*banana)/],
  ['nanobanana', /banana/],
  ['google', /(^|\/)google\//],
  ['claude', /claude|anthropic/],
  ['anthropic', null],
  ['openai', /openai|gpt|(^|[/_-])o[1-9](-|$)/],
  ['meta', /llama|(^|\/)meta/],
  ['qwen', /qwen|qwq/],
  ['deepseek', /deepseek/],
  ['mistral', /mistral|mixtral|stral/],
  ['grok', /grok/],
  ['xai', null],
  ['nvidia', /nvidia|nemotron/],
  ['microsoft', /microsoft|(^|[/_-])phi-?\d/],
  ['kimi', /kimi|moonshot/],
  ['minimax', /minimax/],
  ['zhipu', /glm|zhipu/],
  ['zai', null],
  ['longcat', /longcat/],
  ['doubao', /doubao/],
  ['hunyuan', /hunyuan/],
  ['cohere', /cohere|command-[ra]|(^|[/_-])aya/],
  ['perplexity', /perplexity|sonar/],
  ['stepfun', /stepfun|(^|[/_-])step-\d/],
  ['baichuan', /baichuan/],
  ['internlm', /internlm/],
  ['flux', /flux/],
  ['stability', /stable-diffusion|sdxl|stability/],
  ['ideogram', /ideogram/],
  ['recraft', /recraft/],
  ['kling', /kling/],
  ['nova', /amazon|(^|[/_-])nova-/],
  ['huggingface', /huggingface|hf\.co\//],
  ['ollama', null],
  ['lmstudio', null],
  ['openrouter', null],
  ['groq', null],
];
const RANK = new Map(GUESS.map(([k], i) => [k as string, i]));
const NAMES: Partial<Record<LogoKey, string>> = { meta: 'Meta (Llama)', zhipu: 'Zhipu (GLM)', nova: 'Amazon Nova' };
export type Logo = { key: LogoKey; label: string; group: LobeGroup; colour: boolean; popular: boolean };
export const LOGOS: Logo[] = LOBE.map(([key, label, group, colour]) => ({ key, label: NAMES[key] ?? label, group, colour: colour === 1, popular: RANK.has(key) })).sort(
  (a, b) => (RANK.get(a.key) ?? GUESS.length) - (RANK.get(b.key) ?? GUESS.length),
);
const isLogo = (k: string): k is LogoKey => LOGOS.some((l) => l.key === k);

// How a picked icon is stored on the server: "lobe:gemini" for a logo, a picture (a data: URL of an uploaded image, or
// an https: address; MCP servers only), anything else is an emoji.
export const LOGO_PREFIX = 'lobe:';
export type Icon = { logo: LogoKey } | { emoji: string } | { image: string };
export const isImage = (picked: string) => /^(data:image\/(png|jpeg|webp|gif);base64,|https:\/\/)/.test(picked);

// What the user picked: a logo, an emoji, or null for nothing (or a logo key this version no longer has).
export function pickedIcon(picked?: string | null): Icon | null {
  if (!picked) return null;
  if (isImage(picked)) return { image: picked };
  if (!picked.startsWith(LOGO_PREFIX)) return { emoji: picked };
  const key = picked.slice(LOGO_PREFIX.length);
  return isLogo(key) ? { logo: key } : null;
}

const guess = (text: string): Icon | null => {
  const hit = GUESS.find(([, re]) => re?.test(text.toLowerCase()));
  return hit ? { logo: hit[0] } : null;
};

// A model's icon: the picked one, else the logo guessed from its name; null = no idea (the robot is shown).
export const iconFor = (model: string, picked?: string | null): Icon | null => pickedIcon(picked) ?? guess(model);

// Gateways and hosts that are not the maker of the models behind them, and the companies' own addresses.
const HOSTS: [RegExp, LogoKey][] = [
  [/openrouter/, 'openrouter'],
  [/groq/, 'groq'],
  [/ollama/, 'ollama'],
  [/lm ?studio|lmstudio/, 'lmstudio'],
  [/colab/, 'colab'],
  [/generativelanguage/, 'gemini'],
  [/api\.openai\.com/, 'openai'],
  [/api\.anthropic\.com/, 'claude'],
  [/api\.x\.ai/, 'xai'],
  [/integrate\.api\.nvidia\.com/, 'nvidia'],
  [/api\.mistral\.ai/, 'mistral'],
  [/api\.deepseek\.com/, 'deepseek'],
];

// A provider's icon: the picked one, else from its name and address (a host above, or the company: "Google Gemini",
// api.openai.com); null = the robot.
export function providerIconFor(p: { name: string; base_url: string; kind: string }, picked?: string | null): Icon | null {
  if (isBuiltIn(p.kind)) return pickedIcon(picked);
  const text = `${p.name} ${p.base_url}`.toLowerCase();
  const host = HOSTS.find(([re]) => re.test(text));
  return pickedIcon(picked) ?? (host ? { logo: host[1] } : null) ?? guess(text);
}
