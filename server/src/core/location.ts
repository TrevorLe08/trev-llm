// Where a provider's model runs: 'local' = on this computer (prompts never leave it), 'cloud' = sent over the internet.
export type Location = 'local' | 'cloud';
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

// A guess from the kind and address; the user can correct it in Settings. Gateways on localhost such as 9router forward
// prompts to the internet, so only servers known to run models themselves (llama.cpp, Ollama) count as local.
export function defaultLocation(kind: string, baseUrl: string): Location {
  if (isBuiltIn(kind)) return 'local';
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return 'cloud';
  }
  if (!LOOPBACK.test(url.hostname)) return 'cloud';
  return url.port === '11434' || url.port === '1234' ? 'local' : 'cloud'; // 11434: Ollama, 1234: LM Studio
}

export function defaultCategory(kind: string, baseUrl: string, location: Location = defaultLocation(kind, baseUrl)): ProviderCategory {
  if (isBuiltIn(kind) || location === 'local') return 'local';
  if (kind === 'gemini' || kind === 'anthropic') return 'paid';
  try {
    if (PAID_HOSTS.has(new URL(baseUrl).hostname.toLowerCase())) return 'paid';
  } catch {
    // non-URL strings fall back to 'cloud'
  }
  return 'cloud';
}
