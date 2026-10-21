// Logos the app ships (SVGs from @lobehub/icons-static-svg, drawn by components/models/ModelIcon.tsx) and the model names
// each one is guessed for. Names come in many shapes ("groq/openai/gpt-oss-120b", "oc/minimax-m3.1-flash-free"), so the
// guess looks at the whole id, first match wins; logos without `match` are only offered in the picker.
export const LOGOS = [
  { key: 'gemma', label: 'Gemma', match: /gemma/ },
  { key: 'gemini', label: 'Gemini', match: /gemini/ },
  { key: 'google', label: 'Google', match: /(^|\/)google\// },
  { key: 'claude', label: 'Claude', match: /claude|anthropic/ },
  { key: 'anthropic', label: 'Anthropic' },
  { key: 'openai', label: 'OpenAI', match: /openai|gpt|(^|[/_-])o[1-9](-|$)/ },
  { key: 'meta', label: 'Meta (Llama)', match: /llama|(^|\/)meta/ },
  { key: 'qwen', label: 'Qwen', match: /qwen|qwq/ },
  { key: 'deepseek', label: 'DeepSeek', match: /deepseek/ },
  { key: 'mistral', label: 'Mistral', match: /mistral|mixtral|stral/ },
  { key: 'grok', label: 'Grok', match: /grok/ },
  { key: 'xai', label: 'xAI' },
  { key: 'nvidia', label: 'NVIDIA', match: /nvidia|nemotron/ },
  { key: 'microsoft', label: 'Microsoft', match: /microsoft|(^|[/_-])phi-?\d/ },
  { key: 'kimi', label: 'Kimi', match: /kimi|moonshot/ },
  { key: 'minimax', label: 'MiniMax', match: /minimax/ },
  { key: 'zhipu', label: 'Zhipu (GLM)', match: /glm|zhipu/ },
  { key: 'zai', label: 'Z.ai' },
  { key: 'longcat', label: 'LongCat', match: /longcat/ },
  { key: 'doubao', label: 'Doubao', match: /doubao/ },
  { key: 'hunyuan', label: 'Hunyuan', match: /hunyuan/ },
  { key: 'cohere', label: 'Cohere', match: /cohere|command-[ra]|(^|[/_-])aya/ },
  { key: 'perplexity', label: 'Perplexity', match: /perplexity|sonar/ },
  { key: 'stepfun', label: 'StepFun', match: /stepfun|(^|[/_-])step-\d/ },
  { key: 'baichuan', label: 'Baichuan', match: /baichuan/ },
  { key: 'internlm', label: 'InternLM', match: /internlm/ },
  { key: 'nova', label: 'Amazon Nova', match: /amazon|(^|[/_-])nova-/ },
  { key: 'huggingface', label: 'Hugging Face', match: /huggingface|hf\.co\// },
  { key: 'ollama', label: 'Ollama' },
  { key: 'lmstudio', label: 'LM Studio' },
  { key: 'openrouter', label: 'OpenRouter' },
  { key: 'groq', label: 'Groq' },
] as const satisfies readonly { key: string; label: string; match?: RegExp }[];
export type LogoKey = (typeof LOGOS)[number]['key'];

// How a picked icon is stored on the server: "lobe:gemini" for a logo, anything else is an emoji.
export const LOGO_PREFIX = 'lobe:';
const isLogo = (k: string): k is LogoKey => LOGOS.some((l) => l.key === k);

export type Icon = { logo: LogoKey } | { emoji: string };

// What the user picked: a logo, an emoji, or null for nothing (or a logo key this version no longer has).
export function pickedIcon(picked?: string | null): Icon | null {
  if (!picked) return null;
  if (!picked.startsWith(LOGO_PREFIX)) return { emoji: picked };
  const key = picked.slice(LOGO_PREFIX.length);
  return isLogo(key) ? { logo: key } : null;
}

const guess = (text: string): Icon | null => {
  const hit = LOGOS.find((l) => 'match' in l && l.match.test(text.toLowerCase()));
  return hit ? { logo: hit.key } : null;
};

// A model's icon: the picked one, else the logo guessed from its name; null = no idea (the robot is shown).
export const iconFor = (model: string, picked?: string | null): Icon | null => pickedIcon(picked) ?? guess(model);

// Gateways and hosts that are not the maker of the models behind them, and the companies' own addresses.
const HOSTS: [RegExp, LogoKey][] = [
  [/openrouter/, 'openrouter'],
  [/groq/, 'groq'],
  [/ollama/, 'ollama'],
  [/lm ?studio|lmstudio/, 'lmstudio'],
  [/generativelanguage/, 'gemini'],
  [/api\.openai\.com/, 'openai'],
  [/api\.anthropic\.com/, 'claude'],
];

// A provider's icon: the picked one, else from its name and address (a host above, or the company: "Google Gemini",
// api.openai.com); null = the robot.
export function providerIconFor(p: { name: string; base_url: string; kind: string }, picked?: string | null): Icon | null {
  const text = `${p.name} ${p.base_url}`.toLowerCase();
  const host = HOSTS.find(([re]) => re.test(text));
  // llama.cpp has no logo here, and its name would read as Meta's Llama
  return pickedIcon(picked) ?? (host ? { logo: host[1] } : null) ?? (p.kind === 'llamacpp' ? null : guess(text));
}
