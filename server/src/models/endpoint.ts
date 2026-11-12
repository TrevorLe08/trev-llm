import { z } from 'zod';
import { get, type ProviderRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { googleClient } from './gemini.ts';
import { modelId, vendorOf } from './vendors.ts';

// The model an Embedding, Image or Voice tab uses: one of the providers, or an endpoint typed there (its address, key and
// kind of API), for a key 9Router does not hold. Google's own API is not OpenAI's: it goes through Google's SDK (gemini*).
// Anthropic has no embedding, image or speech API at all.
export const Custom = z.object({
  api: z.enum(['openai', 'gemini', 'heygen']), // heygen: voices only (chat/speech.ts)
  baseUrl: z.string().trim().url().max(500),
  apiKey: z.string().trim().max(500).default(''), // '' on a save: keep the key saved for this address
});
export type Custom = z.infer<typeof Custom>;
export const CUSTOM = 'custom'; // the providerId of a typed endpoint
export const ModelChoice = z.object({ providerId: z.string().min(1), model: z.string().trim().min(1).max(300), custom: Custom.optional() });
export type ModelChoice = z.infer<typeof ModelChoice>;

const isLocal = (url: string) => {
  try {
    return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|.+\.localhost)$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

// The provider a choice stands for: a typed endpoint becomes one (not saved with the providers), local when its address
// is this computer, so local-only mode treats it like any other.
export function choiceProvider(c: Pick<ModelChoice, 'providerId' | 'custom'>): ProviderRow {
  if (c.custom) return { id: CUSTOM, name: new URL(c.custom.baseUrl).host, kind: c.custom.api === 'heygen' ? 'openai' : c.custom.api, base_url: c.custom.baseUrl, api_key: c.custom.apiKey, location: isLocal(c.custom.baseUrl) ? 'local' : 'cloud', icon: '' };
  const p = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', c.providerId);
  if (!p) throw new HttpError(400, 'That provider no longer exists: pick another');
  return p;
}

// Which API to speak: Google's own (its SDK) for a typed Google endpoint and for a Google provider, OpenAI's for the rest.
export const apiOf = (p: ProviderRow, c?: Pick<ModelChoice, 'custom'>) => c?.custom?.api ?? (vendorOf(p) === 'gemini' ? 'gemini' : 'openai');

// A choice as the browser may see it: the key left out (it says whether there is one).
export const publicChoice = <T extends ModelChoice>(c: T | null) => c && (c.custom ? { ...c, custom: { ...c.custom, apiKey: '', hasKey: !!c.custom.apiKey } } : c);
// A choice being saved: a typed endpoint sent without its key keeps the one saved for the same address.
export const withSavedKey = <T extends ModelChoice>(c: T | null, before: ModelChoice | null): T | null =>
  c?.custom && !c.custom.apiKey && before?.custom?.baseUrl === c.custom.baseUrl ? { ...c, custom: { ...c.custom, apiKey: before.custom.apiKey } } : c;

// Google's models that can do `what`: embed (embedContent), draw (Gemini image models, Imagen), speak (TTS models).
export async function geminiModels(p: ProviderRow, what: 'embed' | 'image' | 'speech') {
  const out: string[] = [];
  for await (const m of await googleClient(p).models.list({ config: { pageSize: 1000, httpOptions: { timeout: 30_000 } } })) {
    const can = m.supportedActions ?? [];
    const id = modelId(m.name ?? '');
    if (what === 'embed' ? can.includes('embedContent') : what === 'image' ? /image/i.test(id) && (can.includes('generateContent') || can.includes('predict')) : /tts/i.test(id)) out.push(id);
  }
  return out;
}

// Google's embeddings, all the texts in one call (the SDK sends them as one batchEmbedContents).
export async function geminiEmbed(p: ProviderRow, model: string, input: string[], signal?: AbortSignal) {
  const r = await googleClient(p).models.embedContent({ model: modelId(model), contents: input.map((text) => ({ parts: [{ text }] })), config: { abortSignal: signal } });
  if (r.embeddings?.length !== input.length) throw new Error(`${p.name} sent ${r.embeddings?.length ?? 0} vectors for ${input.length} texts`);
  return r.embeddings.map((e) => e.values ?? []);
}

// Google's voices: raw 16-bit PCM back ("audio/L16;codec=pcm;rate=24000"), made a WAV here.
export async function geminiSpeak(p: ProviderRow, model: string, voice: string, text: string, signal?: AbortSignal) {
  const r = await googleClient(p).models.generateContent({
    model: modelId(model),
    contents: text,
    config: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice || 'Kore' } } }, abortSignal: signal },
  });
  const part = r.candidates?.[0]?.content?.parts?.find((x) => x.inlineData?.data)?.inlineData;
  if (!part?.data) throw new Error(`${p.name} sent no audio`);
  const rate = Number(/rate=(\d+)/.exec(part.mimeType ?? '')?.[1] ?? 24000);
  return pcmWav(Buffer.from(part.data, 'base64'), rate);
}

// 16-bit mono PCM under a WAV header.
export function pcmWav(pcm: Uint8Array, rate: number) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return new Uint8Array(Buffer.concat([h, pcm]));
}
