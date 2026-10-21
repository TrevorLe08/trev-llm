// Same rule as server/src/core/location.ts, so the provider form can show its guess before saving.
const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i;
const urlOf = (s: string) => {
  try {
    return new URL(s);
  } catch {
    return null;
  }
};

export function guessLocation(kind: string, baseUrl: string): 'local' | 'cloud' {
  if (kind === 'llamacpp') return 'local';
  const url = urlOf(baseUrl);
  if (!url || !LOOPBACK.test(url.hostname)) return 'cloud';
  return url.port === '11434' ? 'local' : 'cloud'; // 11434: Ollama
}

// http:// to another machine: the API key and every message cross the network unencrypted.
export const isPlainRemote = (baseUrl: string) => {
  const url = urlOf(baseUrl);
  return !!url && url.protocol === 'http:' && !LOOPBACK.test(url.hostname);
};
