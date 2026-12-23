// Same rule as server/src/core/location.ts, so the provider form can show its guess before saving.
export type ProviderCategory = 'local' | 'cloud' | 'paid';

// The engines this app runs itself: always there, always local, no address or key.
export const isBuiltIn = (kind: string) => kind === 'llamacpp' || kind === 'sdcpp';

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i;
const PAID_HOSTS = new Set([
  'api.openai.com',
  'generativelanguage.googleapis.com',
  'api.anthropic.com',
  'openrouter.ai',
  'api.deepseek.com',
  'api.groq.com',
  'api.x.ai',
  'api.mistral.ai',
  'integrate.api.nvidia.com',
  'api.together.xyz',
  'api.fireworks.ai',
  'api.perplexity.ai',
  'api.cohere.com',
]);

const urlOf = (s: string) => {
  try {
    return new URL(s);
  } catch {
    return null;
  }
};

export function guessLocation(kind: string, baseUrl: string): 'local' | 'cloud' {
  if (isBuiltIn(kind)) return 'local';
  const url = urlOf(baseUrl);
  if (!url || !LOOPBACK.test(url.hostname)) return 'cloud';
  return url.port === '11434' || url.port === '1234' ? 'local' : 'cloud'; // 11434: Ollama, 1234: LM Studio
}

export function guessCategory(kind: string, baseUrl: string, location: 'local' | 'cloud' = guessLocation(kind, baseUrl)): ProviderCategory {
  if (isBuiltIn(kind) || location === 'local') return 'local';
  if (kind === 'gemini' || kind === 'anthropic') return 'paid';
  const url = urlOf(baseUrl);
  if (url && PAID_HOSTS.has(url.hostname.toLowerCase())) return 'paid';
  return 'cloud';
}

// http:// to another machine: the API key and every message cross the network unencrypted.
export const isPlainRemote = (baseUrl: string) => {
  const url = urlOf(baseUrl);
  return !!url && url.protocol === 'http:' && !LOOPBACK.test(url.hostname);
};
