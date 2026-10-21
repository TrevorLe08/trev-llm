// Where a provider's model runs: 'local' = on this computer (prompts never leave it), 'cloud' = sent over the internet.
export type Location = 'local' | 'cloud';

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i;

// A guess from the kind and address; the user can correct it in Settings. Gateways on localhost such as 9router forward
// prompts to the internet, so only servers known to run models themselves (llama.cpp, Ollama) count as local.
export function defaultLocation(kind: string, baseUrl: string): Location {
  if (kind === 'llamacpp') return 'local';
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return 'cloud';
  }
  if (!LOOPBACK.test(url.hostname)) return 'cloud';
  return url.port === '11434' ? 'local' : 'cloud'; // 11434: Ollama
}
