import type { ProviderRow } from '../core/db.ts';
import { watchLoad } from '../models/llama.ts';
import { listModels } from '../models/providers.ts';

type Send = (event: string, data: unknown) => void;

// Says what the reply waits on before its first token, and returns a function that ends that wait. llama.cpp reports
// real load progress (followed until the model is loaded). LM Studio lists a JIT-loading model as loaded long before it
// can answer, so "loading" stays up until the first token there. Other providers stream nothing while the model works
// (hidden thinking included).
export async function waitPhase(provider: ProviderRow, model: string, send: Send): Promise<() => void> {
  if (provider.kind === 'openai') {
    send('phase', { label: `Waiting for ${provider.name} (the model may be thinking)…` });
    return () => {};
  }
  const loaded = (await listModels(provider).catch(() => [])).some((m) => m.id === model && m.loaded.length > 0);
  if (loaded) {
    send('phase', { label: 'Model is reading the prompt…' });
    return () => {};
  }
  if (provider.kind === 'lmstudio') {
    send('phase', { label: 'Loading the model into LM Studio (slower the first time)…' });
    return () => {};
  }
  send('phase', { label: 'Loading model (llama.cpp)…', key: 'load' }); // same key: the client keeps one timer
  return watchLoad(model, {
    progress: (pct) => send('phase', { label: `Loading model (llama.cpp)… ${pct}%`, key: 'load' }),
    loaded: () => send('phase', { label: 'Model loaded, reading the prompt…' }),
  });
}
