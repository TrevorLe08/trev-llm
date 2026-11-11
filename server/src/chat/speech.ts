import type { ProviderRow } from '../core/db.ts';
import { apiOf, choiceProvider, geminiModels, geminiSpeak, ModelChoice } from '../models/endpoint.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { logUsage, type Use } from '../core/usage.ts';
import { openaiClient } from '../models/providers.ts';
import { modelId, vendorOf } from '../models/vendors.ts';
import { estTokens } from './context.ts';
import { assertMayUse } from './privacy.ts';

// Reading text aloud for a notebook's podcasts (Studio): the model picked on the Models page's Voice tab, through the
// OpenAI speech API (/audio/speech). 9Router serves Gemini, OpenAI and the free Edge voices there; Edge names its voice
// in the model ("edge-tts/vi-VN-HoaiMyNeural"), the others take it in "voice".
export const VoiceChoice = ModelChoice; // a provider's model, or one at an endpoint typed on the tab (models/endpoint.ts)
export type VoiceChoice = ModelChoice;

export function voiceChoice(): VoiceChoice | null {
  try {
    return VoiceChoice.parse(JSON.parse(getSetting('voice') ?? 'null'));
  } catch {
    return null;
  }
}
export const setVoiceChoice = (c: VoiceChoice | null) => setSetting('voice', c && JSON.stringify(c));

export const EDGE = 'edge-tts'; // 9Router reads with Microsoft Edge's voices for free; its model list leaves them out
export interface Voice {
  id: string;
  name: string;
  gender?: 'female' | 'male'; // left out where it is not known for sure
  lang?: string;
}
const v = (id: string, name: string, gender?: Voice['gender'], lang?: string): Voice => ({ id, name, gender, lang });
const EDGE_VOICES = [
  v('vi-VN-HoaiMyNeural', 'Hoài My', 'female', 'vi'),
  v('vi-VN-NamMinhNeural', 'Nam Minh', 'male', 'vi'),
  v('en-US-AriaNeural', 'Aria', 'female', 'en'),
  v('en-US-GuyNeural', 'Guy', 'male', 'en'),
  v('en-US-JennyNeural', 'Jenny', 'female', 'en'),
  v('en-US-AndrewNeural', 'Andrew', 'male', 'en'),
  v('en-US-EmmaNeural', 'Emma', 'female', 'en'),
  v('en-US-BrianNeural', 'Brian', 'male', 'en'),
  v('en-GB-SoniaNeural', 'Sonia', 'female', 'en'),
  v('en-GB-RyanNeural', 'Ryan', 'male', 'en'),
];
// Gemini's voices speak every language it reads; genders only where Google's examples make them plain
const GEMINI_VOICES = [
  ...(['Kore', 'Zephyr', 'Leda', 'Aoede'] as const).map((n) => v(n, n, 'female')),
  ...(['Puck', 'Charon', 'Fenrir', 'Orus'] as const).map((n) => v(n, n, 'male')),
  ...['Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat'].map((n) => v(n, n)),
];
const OPENAI_VOICES = [v('nova', 'Nova', 'female'), v('shimmer', 'Shimmer', 'female'), v('onyx', 'Onyx', 'male'), v('echo', 'Echo', 'male'), ...['alloy', 'ash', 'ballad', 'coral', 'fable', 'sage', 'verse'].map((n) => v(n, n[0].toUpperCase() + n.slice(1)))];

// The voices a model reads with; [] when they are not known (the voice is then typed).
export function voicesFor(model: string): Voice[] {
  if (model === EDGE || model.startsWith(`${EDGE}/`)) return EDGE_VOICES;
  if (/gemini.*tts/i.test(model)) return GEMINI_VOICES;
  if (/tts-1|gpt-4o.*tts|openai\/.*tts/i.test(model)) return OPENAI_VOICES;
  return [];
}

// Voices for `count` speakers taking turns female and male, in the podcast's language where the model's voices have one.
export function defaultVoices(model: string, count: number, language?: string) {
  const all = voicesFor(model);
  const lang = /viet|tiếng việt|^vi/i.test(language ?? '') ? 'vi' : language ? 'en' : 'vi';
  // a voice of another language reads it with the wrong accent: two Vietnamese voices are rather used again
  const pool = all.some((x) => x.lang === lang) ? all.filter((x) => x.lang === lang) : all;
  const by = (g: Voice['gender']) => pool.filter((x) => x.gender === g);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const list = by(i % 2 ? 'male' : 'female');
    out.push((list[Math.floor(i / 2) % Math.max(1, list.length)] ?? pool[i % Math.max(1, pool.length)])?.id ?? '');
  }
  return out;
}

// What can be picked: 9Router's own list of speech models plus its free Edge voices, Google's TTS models through its own
// API, else the provider's models named like one. llama.cpp and Anthropic do not speak.
export async function voiceModels(p: ProviderRow, c?: Pick<VoiceChoice, 'custom'>): Promise<string[]> {
  if (p.kind === 'llamacpp' || vendorOf(p) === 'anthropic') return [];
  if (apiOf(p, c) === 'gemini') return geminiModels(p, 'speech');
  if (!vendorOf(p)) {
    const res = await fetch(`${p.base_url.replace(/\/$/, '')}/models/tts`, { headers: { Authorization: `Bearer ${p.api_key || 'none'}` }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    const list = res?.ok ? ((await res.json().catch(() => ({}))) as { data?: { id: string }[] }).data : undefined;
    if (list?.length) return [EDGE, ...list.map((m) => m.id)];
  }
  return (await (await openaiClient(p)).models.list()).data.map((m) => modelId(m.id)).filter((id) => /tts|speech/i.test(id));
}

// ---------- audio files ----------
export type Sound = { bytes: Uint8Array; mime: 'audio/mpeg' | 'audio/wav'; ms: number };

export function soundType(b: Uint8Array): Sound['mime'] | null {
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'audio/wav';
  if (at(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return null;
}

// RIFF chunks of a WAV: its format and where its samples are.
function wavParts(b: Uint8Array) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let fmt: Uint8Array | null = null;
  let data: Uint8Array | null = null;
  for (let i = 12; i + 8 <= b.length; ) {
    const id = String.fromCharCode(...b.subarray(i, i + 4));
    const size = Math.min(dv.getUint32(i + 4, true), b.length - i - 8); // a streamed WAV may say 0xFFFFFFFF
    if (id === 'fmt ') fmt = b.subarray(i + 8, i + 8 + size);
    if (id === 'data') data = b.subarray(i + 8, i + 8 + size);
    i += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('A WAV without its format or its samples');
  return { fmt, data, byteRate: new DataView(fmt.buffer, fmt.byteOffset, fmt.byteLength).getUint32(8, true) };
}

// Where an MP3's frames start: after an ID3v2 tag, if any.
const id3End = (b: Uint8Array) => (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33 ? 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) : 0);
const BITRATES = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] } as Record<number, number[]>;

// The length of a sound in ms: a WAV from its header, an MP3 (layer III, what speech APIs send) by adding up its frames.
export function soundMs(b: Uint8Array, mime: Sound['mime']): number {
  if (mime === 'audio/wav') {
    const w = wavParts(b);
    return Math.round((w.data.length / w.byteRate) * 1000);
  }
  let samples = 0;
  let rate = 0;
  for (let i = id3End(b); i + 4 <= b.length; ) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) {
      i++; // not a frame start (junk between frames): look further
      continue;
    }
    const version = (b[i + 1] >> 3) & 3; // 3 MPEG-1, 2 MPEG-2, 0 MPEG-2.5
    const layer = (b[i + 1] >> 1) & 3; // 1 = layer III
    const kbps = BITRATES[version === 3 ? 1 : 2][b[i + 2] >> 4];
    const hz = RATES[version]?.[(b[i + 2] >> 2) & 3];
    if (layer !== 1 || !kbps || !hz) {
      i++;
      continue;
    }
    const perFrame = version === 3 ? 1152 : 576;
    samples += perFrame;
    rate = hz;
    i += Math.floor(((perFrame / 8) * kbps * 1000) / hz) + ((b[i + 2] >> 1) & 1);
  }
  return rate ? Math.round((samples / rate) * 1000) : 0;
}

// Several sounds of one kind as one file: MP3 frames one after another (tags left out), WAV samples under one header.
export function joinSounds(parts: Uint8Array[], mime: Sound['mime']): Uint8Array {
  if (mime === 'audio/mpeg') return Buffer.concat(parts.map((b) => b.subarray(id3End(b), b.length >= 128 && b[b.length - 128] === 0x54 && b[b.length - 127] === 0x41 && b[b.length - 126] === 0x47 ? b.length - 128 : b.length)));
  const ws = parts.map(wavParts);
  const data = Buffer.concat(ws.map((w) => w.data));
  const fmt = ws[0].fmt;
  const head = Buffer.alloc(20);
  head.write('RIFF', 0);
  head.writeUInt32LE(4 + 8 + fmt.length + 8 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(fmt.length, 16);
  const dataHead = Buffer.alloc(8);
  dataHead.write('data', 0);
  dataHead.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, fmt, dataHead, data]);
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), reject(new Error('Stopped'))), { once: true });
  });
const RETRY_MS = Number(process.env.SPEECH_RETRY_MS ?? 15_000); // a free tier that said 429 (too many) is waited out this long, times the try

// `text` read by `voice`. Refused for a cloud provider in local-only mode, like every request to a model.
export async function speak(c: VoiceChoice, voice: string, text: string, signal?: AbortSignal, use: Use = { kind: 'speech' }): Promise<Sound> {
  const p = choiceProvider(c);
  assertMayUse(p);
  const edge = c.model === EDGE || c.model.startsWith(`${EDGE}/`);
  const body = { model: edge ? `${EDGE}/${voice || 'vi-VN-HoaiMyNeural'}` : c.model, input: text, ...(!edge && voice && { voice }), response_format: 'mp3' };
  for (let t = 0; ; t++) {
    if (apiOf(p, c) === 'gemini') {
      try {
        const bytes = await geminiSpeak(p, c.model, voice, text, signal);
        logUsage(use, p.id, c.model, { input: estTokens(text), output: 0 });
        return { bytes, mime: 'audio/wav', ms: soundMs(bytes, 'audio/wav') };
      } catch (err) {
        if ((err as { status?: number }).status !== 429 || t >= 4) throw err;
        await wait(RETRY_MS * (t + 1), signal);
        continue;
      }
    }
    const res = await fetch(`${p.base_url.replace(/\/$/, '')}/audio/speech`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${p.api_key || 'none'}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (res.status === 429 && t < 4) {
      await wait(RETRY_MS * (t + 1), signal);
      continue;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!res.ok) {
      const said = Buffer.from(bytes).toString().slice(0, 500);
      const msg = (() => {
        try {
          return (JSON.parse(said) as { error?: { message?: string } }).error?.message ?? said;
        } catch {
          return said;
        }
      })();
      throw Object.assign(new Error(`${p.name} could not read it aloud (${res.status}): ${msg}`), { status: res.status });
    }
    const mime = soundType(bytes);
    if (!mime) throw new Error(`${p.name} sent something that is not MP3 or WAV audio`);
    logUsage(use, p.id, c.model, { input: estTokens(text), output: 0 });
    return { bytes, mime, ms: soundMs(bytes, mime) };
  }
}
