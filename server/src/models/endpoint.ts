import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { get, type ProviderRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { defaultLocation } from '../core/location.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { isMetadataUrl, ownApp } from '../agent/screenshot.ts';
import { googleClient } from './gemini.ts';
import { modelId, vendorOf } from './vendors.ts';

// The model an Embedding, Image, Voice or Title tab uses: one of the providers, or an endpoint typed there (its address, key and
// kind of API), for a key 9Router does not hold. Google's own API is not OpenAI's: it goes through Google's SDK (gemini*).
// Anthropic has no embedding, image or speech API at all.
export const Custom = z.object({
  // heygen: voices only (chat/speech.ts); the decision ones: the Decision tab only (models/decision.ts)
  api: z.enum(['openai', 'gemini', 'heygen', 'systemone', 'ollama-decide', 'openai-decisions', 'google-decisions']),
  baseUrl: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .refine((u) => !ownApp(u) && !isMetadataUrl(u), 'That address is not allowed'),
  apiKey: z.string().trim().max(500).default(''), // '' on a save: keep the key saved for this address
});
export type Custom = z.infer<typeof Custom>;
export const DECIDE_APIS: readonly Custom['api'][] = ['systemone', 'ollama-decide', 'openai-decisions', 'google-decisions'];
// The APIs a tab may use a sub provider of: the decision ones and HeyGen each have their one tab.
export const apiFitsTab = (api: Custom['api'], tab: string) =>
  api === 'heygen' ? tab === 'voice' : DECIDE_APIS.includes(api) ? tab === 'decision' : tab !== 'decision' || api === 'openai';
export const CUSTOM = 'custom'; // the providerId of a typed endpoint
export const ModelChoice = z.object({ providerId: z.string().min(1), model: z.string().trim().min(1).max(300), custom: Custom.optional() });
export type ModelChoice = z.infer<typeof ModelChoice>;

// ---------- sub providers: an endpoint saved once (its name, kind of API, address and key) and picked on any of the
// Embedding, Image, Voice and Title tabs, so switching between them never means typing a key again. A choice of one has the
// providerId EP + its id (no ":", which a vector's model tag splits on: rag/embed.ts) and gets its fields on reading.
export const EP = 'ep-';
export const Endpoint = Custom.extend({ name: z.string().trim().min(1).max(60) });
export type SavedEndpoint = z.infer<typeof Endpoint> & { id: string };
export const endpoints = (): SavedEndpoint[] => {
  try {
    return JSON.parse(getSetting('endpoints') ?? '[]');
  } catch {
    return [];
  }
};
export const saveEndpoints = (list: SavedEndpoint[]) => setSetting('endpoints', JSON.stringify(list));
export const publicEndpoints = () => endpoints().map(({ apiKey, ...e }) => ({ ...e, apiKey: '', hasKey: !!apiKey }));
const endpointOf = (providerId: string) => (providerId.startsWith(EP) ? endpoints().find((e) => EP + e.id === providerId) : undefined);

// A choice with its sub provider's fields filled in (one that was removed stays as it is: choiceProvider then says so).
export function resolveChoice<T extends Pick<ModelChoice, 'providerId' | 'custom'>>(c: T): T;
export function resolveChoice<T extends Pick<ModelChoice, 'providerId' | 'custom'>>(c: T | null): T | null;
export function resolveChoice<T extends Pick<ModelChoice, 'providerId' | 'custom'>>(c: T | null) {
  const e = c && endpointOf(c.providerId);
  return e ? { ...c, custom: { api: e.api, baseUrl: e.baseUrl, apiKey: e.apiKey } } : c;
}

// A choice as it is saved: an endpoint typed on a tab becomes a sub provider (the same address and key: the one there
// already), and a sub provider's choice keeps only its id, so editing the sub provider changes every tab using it.
export function asSaved<T extends ModelChoice>(c: T | null): T | null {
  if (!c) return c;
  if (c.providerId.startsWith(EP)) return { ...c, custom: undefined };
  if (c.providerId !== CUSTOM || !c.custom) return c;
  const list = endpoints();
  let e = list.find((x) => x.api === c.custom!.api && x.baseUrl === c.custom!.baseUrl && x.apiKey === c.custom!.apiKey);
  if (!e) {
    e = { id: randomUUID().slice(0, 8), name: new URL(c.custom.baseUrl).host, ...c.custom };
    saveEndpoints([...list, e]);
  }
  return { ...c, providerId: EP + e.id, custom: undefined };
}

// The provider a choice stands for: a typed endpoint or a sub provider becomes one (not saved with the providers), local
// when its address is this computer, so local-only mode treats it like any other.
export function choiceProvider(c: Pick<ModelChoice, 'providerId' | 'custom'>): ProviderRow {
  const e = endpointOf(c.providerId);
  if (c.providerId.startsWith(EP) && !e) throw new HttpError(400, 'That sub provider no longer exists: pick another');
  c = resolveChoice(c);
  if (c.custom) {
    const kind = c.custom.api === 'gemini' ? 'gemini' : 'openai';
    return {
      id: e ? c.providerId : CUSTOM,
      name: e?.name ?? new URL(c.custom.baseUrl).host,
      kind,
      base_url: c.custom.baseUrl,
      api_key: c.custom.apiKey,
      location: defaultLocation(kind, c.custom.baseUrl),
      icon: '',
    };
  }
  const p = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', c.providerId);
  if (!p) throw new HttpError(400, 'That provider no longer exists: pick another');
  return p;
}

// Which API to speak: Google's own (its SDK) for a typed Google endpoint and for a Google provider, OpenAI's for the rest.
export const apiOf = (p: ProviderRow, c?: Pick<ModelChoice, 'custom'>) => c?.custom?.api ?? (vendorOf(p) === 'gemini' ? 'gemini' : 'openai');

// A choice as the browser may see it: the key left out (it says whether there is one).
export const publicChoice = <T extends ModelChoice>(c: T | null) => c && (c.custom ? { ...c, custom: { ...c.custom, apiKey: '', hasKey: !!c.custom.apiKey } } : c);
// A choice being saved: a typed endpoint sent without its key keeps the one saved for the same address.
// A sub provider's choice comes back with its fields filled in.
export const withSavedKey = <T extends ModelChoice>(c: T | null, before: ModelChoice | null): T | null =>
  resolveChoice(c?.custom && !c.custom.apiKey && before?.custom?.baseUrl === c.custom.baseUrl ? { ...c, custom: { ...c.custom, apiKey: before.custom.apiKey } } : c);

// Google's models that can do `what`: embed (embedContent), draw (Gemini image models, Imagen), speak (TTS models),
// film (Gemini Omni), decide (Gemini Decision models).
export async function geminiModels(p: ProviderRow, what: 'embed' | 'image' | 'speech' | 'video' | 'decision') {
  const out: string[] = [];
  for await (const m of await googleClient(p).models.list({ config: { pageSize: 1000, httpOptions: { timeout: 30_000 } } })) {
    const can = m.supportedActions ?? [];
    const id = modelId(m.name ?? '');
    if (
      what === 'embed'
        ? can.includes('embedContent')
        : what === 'image'
          ? /image|banana/i.test(id) && (can.includes('generateContent') || can.includes('predict'))
          : what === 'video'
            ? /omni/i.test(id)
            : what === 'decision'
              ? /decision/i.test(id) || can.some((a) => /decision|decide/i.test(a))
              : /tts/i.test(id)
    )
      out.push(id);
  }
  return out;
}

// Google's embeddings, all the texts in one call (the SDK sends them as one batchEmbedContents).
export async function geminiEmbed(p: ProviderRow, model: string, input: string[], signal?: AbortSignal) {
  const r = await googleClient(p).models.embedContent({ model: modelId(model), contents: input.map((text) => ({ parts: [{ text }] })), config: { abortSignal: signal } });
  if (r.embeddings?.length !== input.length) throw new Error(`${p.name} sent ${r.embeddings?.length ?? 0} vectors for ${input.length} texts`);
  return r.embeddings.map((e) => e.values ?? []);
}

// Google's voices: Gemini 2.5/3.1 return raw 16-bit PCM ("audio/L16;codec=pcm;rate=24000"), whereas Gemini 3.8 returns a
// complete WAV ("audio/wav") that may carry trailing metadata chunks after `data` (e.g. C2PA provenance), and proxies
// may return MP3.
export async function geminiSpeak(p: ProviderRow, model: string, voice: string, text: string, signal?: AbortSignal) {
  const r = await googleClient(p).models.generateContent({
    model: modelId(model),
    contents: text,
    config: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice || 'Kore' } } }, abortSignal: signal },
  });
  const part = r.candidates?.[0]?.content?.parts?.find((x) => x.inlineData?.data)?.inlineData;
  if (!part?.data) throw new Error(`${p.name} sent no audio`);
  const raw = Buffer.from(part.data, 'base64');
  const isMp3 = (raw.length >= 3 && raw.toString('ascii', 0, 3) === 'ID3') || (raw.length >= 2 && raw[0] === 0xff && (raw[1] & 0xe0) === 0xe0 && /mpeg|mp3/i.test(part.mimeType ?? ''));
  return {
    bytes: isMp3 ? new Uint8Array(raw) : geminiAudioToWav(raw, part.mimeType),
    mime: (isMp3 ? 'audio/mpeg' : 'audio/wav') as 'audio/mpeg' | 'audio/wav',
    input: r.usageMetadata?.promptTokenCount ?? 0,
    output: (r.usageMetadata?.candidatesTokenCount ?? 0) + (r.usageMetadata?.thoughtsTokenCount ?? 0),
  };
}

const isRiffWav = (buf: Buffer) => buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';

function parseWavChunks(buf: Buffer): { fmt: Buffer; data: Buffer } | null {
  if (!isRiffWav(buf)) return null;
  let fmt: Buffer | null = null;
  let data: Buffer | null = null;
  for (let i = 12; i + 8 <= buf.length; ) {
    const id = buf.toString('ascii', i, i + 4);
    const size = Math.min(buf.readUInt32LE(i + 4), buf.length - i - 8);
    if (id === 'fmt ') fmt = buf.subarray(i + 8, i + 8 + size);
    else if (id === 'data') data = buf.subarray(i + 8, i + 8 + size);
    i += 8 + size + (size % 2);
  }
  return fmt && fmt.length >= 16 && data ? { fmt, data } : null;
}

// Strips trailing non-audio RIFF metadata chunks (e.g. C2PA/LIST/INFO), unwraps double-wrapped WAVs, fixes streamed
// 0xFFFFFFFF sizes, and applies short edge fades on 16-bit PCM WAVs to prevent mid-wave end clicks.
export function cleanWav(raw: Buffer): Uint8Array {
  let cur = raw;
  let parsed = parseWavChunks(cur);
  if (!parsed) return new Uint8Array(raw);
  for (let depth = 0; depth < 3 && isRiffWav(parsed.data); depth++) {
    const inner = parseWavChunks(parsed.data);
    if (!inner) break;
    cur = parsed.data;
    parsed = inner;
  }
  const audioFormat = parsed.fmt.readUInt16LE(0);
  const channels = parsed.fmt.readUInt16LE(2);
  const sampleRate = parsed.fmt.readUInt32LE(4);
  const bitsPerSample = parsed.fmt.readUInt16LE(14);
  if (audioFormat === 1 && bitsPerSample === 16 && channels >= 1 && sampleRate > 0) {
    return pcmWav(fadePcm(parsed.data, sampleRate, 25, channels), sampleRate, channels);
  }
  return new Uint8Array(cur);
}

// Normalizes Gemini's audio payload (either headerless raw PCM or a complete WAV with optional trailing chunks) into a clean
// 16-bit PCM WAV with edge fades, or keeps non-16-bit-PCM WAV containers intact.
export function geminiAudioToWav(raw: Buffer, mimeType?: string): Uint8Array {
  if (isRiffWav(raw)) return cleanWav(raw);
  const rate = Number(/rate=(\d+)/i.exec(mimeType ?? '')?.[1] ?? 24000) || 24000;
  const channels = Number(/channels?=(\d+)/i.exec(mimeType ?? '')?.[1] ?? 1) || 1;
  return pcmWav(fadePcm(raw, rate, 25, channels), rate, channels);
}

// Clips can stop mid-wave, which clicks loudly as a clip ends or the next one starts: a short fade at each end
// (and an odd trailing partial frame dropped) makes every clip start and end at silence.
export function fadePcm(pcm: Buffer, rate: number, ms = 25, channels = 1) {
  const frameBytes = channels * 2;
  const out = Buffer.from(pcm.subarray(0, pcm.length - (pcm.length % frameBytes))); // a copy
  const frames = out.length / frameBytes;
  const k = Math.min(Math.round((rate * ms) / 1000), Math.floor(frames / 2));
  for (let i = 0; i < k; i++) {
    const endFrame = frames - 1 - i;
    for (let ch = 0; ch < channels; ch++) {
      const a = (i * channels + ch) * 2;
      const b = (endFrame * channels + ch) * 2;
      out.writeInt16LE(Math.round((out.readInt16LE(a) * i) / k), a);
      out.writeInt16LE(Math.round((out.readInt16LE(b) * i) / k), b);
    }
  }
  return out;
}

// 16-bit PCM under a WAV header.
export function pcmWav(pcm: Uint8Array, rate: number, channels = 1) {
  const blockAlign = channels * 2;
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * blockAlign, 28);
  h.writeUInt16LE(blockAlign, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return new Uint8Array(Buffer.concat([h, pcm]));
}
