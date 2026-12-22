import { execFile } from 'node:child_process';
import type { ConversationRow, ProviderRow } from '../core/db.ts';
import { apiOf, asSaved, choiceProvider, cleanWav, fadePcm, geminiModels, geminiSpeak, ModelChoice, pcmWav, resolveChoice } from '../models/endpoint.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { logUsage, type Use } from '../core/usage.ts';
import { openaiClient } from '../models/providers.ts';
import { modelId, vendorOf } from '../models/vendors.ts';
import { estTokens } from './context.ts';
import { assertMayUse } from './privacy.ts';
import { checkPaidRequest } from './paid-guard.ts';

// Reading text aloud for a notebook's podcasts (Studio): the model picked on the Roles page's Voice view, through the
// OpenAI speech API (/audio/speech). 9Router serves Gemini, OpenAI and the free Edge voices there; Edge names its voice
// in the model ("edge-tts/vi-VN-HoaiMyNeural"), the others take it in "voice".
export const VoiceChoice = ModelChoice; // a provider's model, or one at an endpoint typed on the tab (models/endpoint.ts)
export type VoiceChoice = ModelChoice;

export function voiceChoice(): VoiceChoice | null {
  try {
    return resolveChoice(VoiceChoice.parse(JSON.parse(getSetting('voice') ?? 'null')));
  } catch {
    return null;
  }
}
export const setVoiceChoice = (c: VoiceChoice | null) => setSetting('voice', c && JSON.stringify(asSaved(c)));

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

// ---------- HeyGen (a Custom endpoint with the HeyGen API; https://developers.heygen.com/docs/voices/heygen-voice-speech) ----------
// heygen-voice-1-turbo-free costs nothing (HeyGen says until 30 Nov 2026) but reads only its public and instant voices.
export const HEYGEN_MODELS = ['heygen-voice-1-turbo-free', 'heygen-voice-1-turbo', 'heygen-voice-1'];
const isHeygenModel = (model: string) => /^heygen-voice/i.test(model);
let heygenVoices: Voice[] = []; // HeyGen's public voices, fetched with the key (voicesFor is asked without one)
const heygenBase = (p: ProviderRow) => p.base_url.replace(/\/+(v3\/?)?$/, '');

// The list may sit under data, data.voices, voices or items: the docs read so far do not show its shape.
const rows = (x: unknown): Record<string, unknown>[] => {
  if (Array.isArray(x)) return x as Record<string, unknown>[];
  if (!x || typeof x !== 'object') return [];
  const o = x as Record<string, unknown>;
  return rows(o.voices ?? o.data ?? o.items ?? null);
};
// "vi", "vi-VN" or "Vietnamese" as the two-letter code the speech request takes
const langCode = (s: unknown) => {
  const t = String(s ?? '').trim();
  if (/^[a-z]{2}([-_][a-z]{2,4})?$/i.test(t)) return t.slice(0, 2).toLowerCase();
  return /viet/i.test(t) ? 'vi' : /english/i.test(t) ? 'en' : undefined;
};
const heygenError = async (res: Response) => {
  const j = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: string } | string; message?: string };
  return (typeof j.error === 'string' ? j.error : (j.error?.message ?? j.error?.code)) ?? j.message ?? res.statusText;
};

export async function loadHeygenVoices(p: ProviderRow) {
  assertMayUse(p);
  const res = await fetch(`${heygenBase(p)}/v3/models/audio/voices?type=public`, { headers: { 'X-Api-Key': p.api_key }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw Object.assign(new Error(`HeyGen refused the voice list (${res.status}): ${await heygenError(res)}`), { status: res.status });
  const list = rows(await res.json()).map((r) => {
    const id = String(r.voice_id ?? r.id ?? '');
    const g = String(r.gender ?? '');
    return v(id, String(r.name ?? r.display_name ?? id), /female|woman/i.test(g) ? 'female' : /male|man/i.test(g) ? 'male' : undefined, langCode(r.language ?? r.locale ?? (Array.isArray(r.languages) ? r.languages[0] : undefined)));
  });
  heygenVoices = list.filter((x) => x.id);
  return heygenVoices;
}
// The saved choice's voices, when it is HeyGen and they have not been fetched yet (or the key changed).
export async function heygenVoicesOf(c: VoiceChoice | null) {
  if (c?.custom?.api !== 'heygen' || heygenVoices.length) return;
  await loadHeygenVoices(choiceProvider(c)).catch(() => undefined); // offline or a bad key: the voice is typed instead
}

async function heygenSpeak(p: ProviderRow, c: VoiceChoice, voice: string, text: string, signal?: AbortSignal): Promise<Response | { bytes: Uint8Array; contentType: string }> {
  const id = voice || heygenVoices[0]?.id || (await loadHeygenVoices(p))[0]?.id;
  if (!id) throw new Error('HeyGen lists no voice for this key: type a voice ID');
  const language = heygenVoices.find((x) => x.id === id)?.lang;
  // the answer comes once the audio is made (a WAV by default), as a link to download
  const res = await fetch(`${heygenBase(p)}/v3/models/audio/tts`, {
    method: 'POST',
    headers: { 'X-Api-Key': p.api_key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: c.model, voice_id: id, text, ...(language && { language }) }),
    signal,
  });
  if (!res.ok) return res;
  const j = (await res.json()) as { audio_url?: string; data?: { audio_url?: string } };
  const url = j.data?.audio_url ?? j.audio_url;
  if (!url) throw new Error('HeyGen answered without an audio link');
  const file = await fetch(url, { signal });
  if (!file.ok) throw new Error(`HeyGen's audio could not be downloaded (${file.status})`);
  return { bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.headers.get('content-type') ?? '' };
}

// The voices a model reads with; [] when they are not known (the voice is then typed).
export function voicesFor(model: string): Voice[] {
  if (isHeygenModel(model)) return heygenVoices;
  if (model === EDGE || model.startsWith(`${EDGE}/`)) return EDGE_VOICES;
  if (/gemini.*tts/i.test(model)) return GEMINI_VOICES;
  if (/tts-1|gpt-4o.*tts|openai\/.*tts/i.test(model)) return OPENAI_VOICES;
  return [];
}

// `voice` when `model` has it, else '' (its default is used): a voice picked for another model, before the Voice tab
// changed, would be refused. shortcut: a model whose voices are not known keeps any voice, upgrade if typed voices clash.
export function voiceOf(model: string, voice?: string) {
  const known = voicesFor(model);
  return voice && (!known.length || known.some((v) => v.id === voice)) ? voice : '';
}

// The language a text is read in: the one picked, else Vietnamese when enough of its words are (a name in an English
// text is not), else none. Only letters no other common language has: é, à or ô alone may be French.
const VI_ONLY = /[ơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;
export function spokenLanguage(language: string | undefined, text: string) {
  if (language) return language;
  const words = text.normalize('NFC').split(/\s+/).filter(Boolean);
  return words.filter((w) => VI_ONLY.test(w)).length > words.length * 0.1 ? 'Vietnamese' : undefined;
}

// Voices for `count` speakers taking turns female and male, in the podcast's language where the model's voices have one.
export function defaultVoices(model: string, count: number, language?: string) {
  const all = voicesFor(model);
  const lang = /viet|tiếng việt|^vi/i.test(language ?? '') ? 'vi' : 'en';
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
  if (apiOf(p, c) === 'heygen') {
    await loadHeygenVoices(p); // checks the key, and the voices are then ready for the tab
    return HEYGEN_MODELS;
  }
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
  if (fmt.byteLength < 16) throw new Error('A WAV with a broken format header');
  const byteRate = new DataView(fmt.buffer, fmt.byteOffset, fmt.byteLength).getUint32(8, true);
  if (!byteRate) throw new Error('A WAV with a broken format header');
  return { fmt, data, byteRate };
}

// Where an MP3's frames start: after an ID3v2 tag (including optional 10-byte ID3v2.4 footer), if any.
const id3End = (b: Uint8Array) =>
  b.length >= 10 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33
    ? Math.min(b.length, 10 + (((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f)) + (b[5] & 0x10 ? 10 : 0))
    : 0;
const BITRATES = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] } as Record<number, number[]>;

function mp3Frame(b: Uint8Array, i: number) {
  if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[i + 1] >> 3) & 3; // 3 MPEG-1, 2 MPEG-2, 0 MPEG-2.5
  const layer = (b[i + 1] >> 1) & 3; // 1 = layer III
  const kbps = BITRATES[version === 3 ? 1 : 2][b[i + 2] >> 4];
  const hz = RATES[version]?.[(b[i + 2] >> 2) & 3];
  if (layer !== 1 || !kbps || !hz) return null;
  const samples = version === 3 ? 1152 : 576;
  const bytes = Math.floor(((samples / 8) * kbps * 1000) / hz) + ((b[i + 2] >> 1) & 1);
  return bytes > 0 ? { samples, hz, bytes } : null;
}

// Strips leading ID3v2 tags, trailing ID3v1/APEv2/metadata chunks, and truncated trailing half-frames from an MP3.
export function cleanMp3(b: Uint8Array): Uint8Array {
  const start = id3End(b);
  let limit = b.length;
  if (limit >= start + 128 && b[limit - 128] === 0x54 && b[limit - 127] === 0x41 && b[limit - 126] === 0x47) limit -= 128;
  if (
    limit >= start + 32 &&
    b[limit - 32] === 0x41 &&
    b[limit - 31] === 0x50 &&
    b[limit - 30] === 0x45 &&
    b[limit - 29] === 0x54 &&
    b[limit - 28] === 0x41 &&
    b[limit - 27] === 0x47 &&
    b[limit - 26] === 0x45 &&
    b[limit - 25] === 0x58
  ) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const total = dv.getUint32(limit - 20, true) + (dv.getUint32(limit - 12, true) & 0x80000000 ? 32 : 0);
    if (total > 0 && total <= limit - start) limit -= total;
  }
  let firstStart = -1;
  let lastEnd = -1;
  for (let i = start; i + 4 <= limit; ) {
    const f = mp3Frame(b, i);
    if (!f) {
      i++;
      continue;
    }
    if (i + f.bytes > limit) break;
    if (firstStart < 0) firstStart = i;
    i += f.bytes;
    lastEnd = i;
  }
  return firstStart >= 0 && lastEnd > firstStart ? b.subarray(firstStart, lastEnd) : b;
}

// Normalizes an audio payload from any speech provider (WAV, MP3, or raw 16-bit PCM) so trailing metadata chunks,
// double-wrapped WAVs, or mid-wave clicks never reach playback or concatenation.
export function normalizeSound(bytes: Uint8Array, contentType?: string): Sound | null {
  const mime = soundType(bytes);
  if (mime === 'audio/wav') {
    const clean = cleanWav(Buffer.from(bytes));
    return { bytes: clean, mime: 'audio/wav', ms: soundMs(clean, 'audio/wav') };
  }
  if (mime === 'audio/mpeg') {
    const clean = cleanMp3(bytes);
    return { bytes: clean, mime: 'audio/mpeg', ms: soundMs(clean, 'audio/mpeg') };
  }
  if (/audio\/(l16|pcm)\b/i.test(contentType ?? '')) {
    const rate = Number(/rate=(\d+)/i.exec(contentType ?? '')?.[1] ?? 24000) || 24000;
    const channels = Number(/channels?=(\d+)/i.exec(contentType ?? '')?.[1] ?? 1) || 1;
    const clean = pcmWav(fadePcm(Buffer.from(bytes), rate, 25, channels), rate, channels);
    return { bytes: clean, mime: 'audio/wav', ms: soundMs(clean, 'audio/wav') };
  }
  return null;
}

// The length of a sound in ms: a WAV from its header, an MP3 (layer III, what speech APIs send) by adding up its frames.
export function soundMs(b: Uint8Array, mime: Sound['mime']): number {
  if (mime === 'audio/wav') {
    const w = wavParts(b);
    return Math.round((w.data.length / w.byteRate) * 1000);
  }
  let samples = 0;
  let rate = 0;
  for (let i = id3End(b); i + 4 <= b.length; ) {
    const f = mp3Frame(b, i);
    if (!f || i + f.bytes > b.length) {
      i++; // not a complete frame start (junk between frames or truncated tail): look further
      continue;
    }
    samples += f.samples;
    rate = f.hz;
    i += f.bytes;
  }
  return rate ? Math.round((samples / rate) * 1000) : 0;
}

// Where a 16-bit PCM WAV clip (what Gemini sends) is speaking, in ms: its first and last sound and the middle of each
// pause of 200 ms or more, so subtitles change where the voice does (client lib/captions.ts). Null for other sounds.
export type SpeechMarks = { start: number; end: number; pauses: number[] };
export function speechMarks(b: Uint8Array): SpeechMarks | null {
  const w = wavParts(b);
  const f = new DataView(w.fmt.buffer, w.fmt.byteOffset, w.fmt.byteLength);
  if (f.getUint16(0, true) !== 1 || f.getUint16(14, true) !== 16) return null;
  const step = 2 * f.getUint16(2, true); // bytes per frame (every channel)
  const win = Math.max(step, Math.round(w.byteRate / 50 / step) * step); // about 20 ms
  const winMs = (win / w.byteRate) * 1000;
  const d = new DataView(w.data.buffer, w.data.byteOffset, w.data.byteLength);
  const loud: number[] = [];
  for (let i = 0; i + win <= w.data.length; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j += step) sum += d.getInt16(j, true) ** 2;
    loud.push(Math.sqrt(sum / (win / step)));
  }
  const quiet = Math.max(300, loud.reduce((a, v) => Math.max(a, v), 0) * 0.05); // about 26 dB under the loudest
  const on = loud.map((v) => v > quiet);
  const first = on.indexOf(true);
  const last = on.lastIndexOf(true);
  if (first < 0) return null;
  const pauses: number[] = [];
  for (let i = first; i <= last; ) {
    let j = i;
    while (!on[j]) j++;
    if (j - i >= 200 / winMs) pauses.push(Math.round(((i + j) / 2) * winMs));
    i = j + 1;
  }
  return { start: Math.round(first * winMs), end: Math.round((last + 1) * winMs), pauses };
}

// Cleans raw code symbols/operators only for TTS while keeping real English identifiers & terms intact for subtitles.
const VI_CHARS = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
export function speechText(text: string, language?: string): string {
  const vi = /viet|tiếng việt|^vi/i.test(language ?? '') || VI_CHARS.test(text);
  return text
    .replace(/\bC\+\+/g, vi ? 'C cộng cộng' : 'C plus plus')
    .replace(/\bC#/g, 'C sharp')
    .replace(/\bO\(([^()]{1,24})\)/g, (_, inner: string) => (vi ? `O ${inner}` : `big O of ${inner}`))
    .replace(/\s*->\s*/g, vi ? ' trỏ tới ' : ' arrow ')
    .replace(/\s*!=\s*/g, vi ? ' khác ' : ' not equal to ')
    .replace(/\s*==\s*/g, vi ? ' bằng ' : ' equals ')
    .replace(/\s*&&\s*/g, vi ? ' và ' : ' and ')
    .replace(/\s*\|\|\s*/g, vi ? ' hoặc ' : ' or ')
    .replace(/\s*<=\s*/g, vi ? ' nhỏ hơn hoặc bằng ' : ' less than or equal to ')
    .replace(/\s*>=\s*/g, vi ? ' lớn hơn hoặc bằng ' : ' greater than or equal to ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// Extracts voice/pause timing marks for any narration clip: directly for WAV, or via ffmpeg PCM decode for MP3.
export async function speechMarksAny(b: Uint8Array, mime: Sound['mime']): Promise<SpeechMarks | null> {
  if (mime === 'audio/wav') return speechMarks(b);
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
  const wav = await new Promise<Buffer | null>((resolve) => {
    const child = execFile(
      ffmpeg,
      ['-v', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '16000', '-f', 'wav', 'pipe:1'],
      { windowsHide: true, encoding: 'buffer', maxBuffer: 25 * 1024 * 1024, timeout: 10_000 },
      (err, out) => resolve(err ? null : out),
    );
    child.stdin?.on('error', () => {});
    child.stdin?.end(Buffer.from(b));
  });
  if (!wav) return null;
  try {
    return speechMarks(wav);
  } catch {
    return null;
  }
}

// Several sounds of one kind as one file: MP3 frames one after another (tags left out), WAV samples under one header.
export function joinSounds(parts: Uint8Array[], mime: Sound['mime']): Uint8Array {
  if (!parts.length) throw new Error('No sound to join');
  if (mime === 'audio/mpeg') return Buffer.concat(parts.map(cleanMp3));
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
// Google says how long its per-minute limit lasts ("Please retry in 37.2s", "retryDelay": "37s"): wait that, plus a second
export const retryAfterMs = (err: unknown, t: number) => {
  const s = /retry(?:Delay"?\s*:\s*"|\s+in\s+)(\d+(?:\.\d+)?)s/i.exec(String((err as Error)?.message ?? ''))?.[1];
  return s ? Math.min(Number(s) * 1000 + 1000, 120_000) : RETRY_MS * (t + 1);
};

// `text` read by `voice`. Refused for a cloud provider in local-only mode, like every request to a model.
export async function speak(
  c: VoiceChoice,
  voice: string,
  text: string,
  signal?: AbortSignal,
  use: Use = { kind: 'speech' },
  conv?: Pick<ConversationRow, 'id' | 'project_id'>,
): Promise<Sound> {
  const p = choiceProvider(c);
  assertMayUse(p, conv);
  checkPaidRequest(p, {
    kind: use.kind,
    conversationId: use.conversationId,
    isExplicit: use.explicit ?? true,
    consumeBypass: true,
    bypassScope: use.bypassScope,
    recordBurst: true,
  });
  const edge = c.model === EDGE || c.model.startsWith(`${EDGE}/`);
  const body = { model: edge ? `${EDGE}/${voice || 'vi-VN-HoaiMyNeural'}` : c.model, input: text, ...(!edge && voice && { voice }), response_format: 'mp3' };
  for (let t = 0; ; t++) {
    if (apiOf(p, c) === 'gemini') {
      try {
        const { bytes, mime, input, output } = await geminiSpeak(p, c.model, voice, text, signal);
        logUsage(use, p.id, c.model, { input: input || Math.round(estTokens(text)), output });
        if (mime === 'audio/mpeg') {
          const sound = normalizeSound(bytes, mime);
          if (sound) return sound;
        }
        return { bytes, mime, ms: soundMs(bytes, mime) };
      } catch (err) {
        if (![429, 503].includes((err as { status?: number }).status ?? 0) || t >= 5) throw err; // rate-limited or busy: wait and try again, then give up
        await wait(retryAfterMs(err, t), signal);
        continue;
      }
    }
    const heygen = apiOf(p, c) === 'heygen' ? await heygenSpeak(p, c, voice, text, signal) : null;
    if (heygen && !(heygen instanceof Response)) {
      const sound = normalizeSound(heygen.bytes, heygen.contentType);
      if (!sound) throw new Error('HeyGen sent something that is not MP3 or WAV audio');
      logUsage(use, p.id, c.model, { input: Math.round(estTokens(text)), output: 0 });
      return sound;
    }
    if (heygen && heygen.status !== 429) throw Object.assign(new Error(`HeyGen could not read it aloud (${heygen.status}): ${await heygenError(heygen)}`), { status: heygen.status });
    const res =
      heygen ??
      (await fetch(`${p.base_url.replace(/\/$/, '')}/audio/speech`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${p.api_key || 'none'}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      }));
    if ((res.status === 429 || res.status === 503) && t < 4) {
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
    const sound = normalizeSound(bytes, res.headers.get('content-type') ?? '');
    if (!sound) throw new Error(`${p.name} sent something that is not MP3 or WAV audio`);
    logUsage(use, p.id, c.model, { input: Math.round(estTokens(text)), output: 0 });
    return sound;
  }
}
