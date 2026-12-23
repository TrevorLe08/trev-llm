import { get, type ConversationRow, type ProviderRow } from '../core/db.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { logUsage } from '../core/usage.ts';
import { apiOf, asSaved, choiceProvider, resolveChoice, geminiModels, ModelChoice } from '../models/endpoint.ts';
import { googleBase } from '../models/gemini.ts';
import { sdClip, sdModels, sdTakesRefs } from '../models/sd.ts';
import { modelId } from '../models/vendors.ts';
import type { Entry } from '../tools/index.ts';
import { pictureName, type Picture, type PictureStore } from './images.ts';
import { assertMayUse } from './privacy.ts';
import { checkPaidRequest } from './paid-guard.ts';
import { fn } from './projects.ts';

// Making videos: the model picked on the Roles page's Video view makes a short clip when a chat, a Trev or an agent
// run asks video_create for one. Google's Gemini Omni through its Interactions API (one request, the clip in the
// answer); stable-diffusion.cpp run by this app (models/sd.ts); everything else through the xAI-style API 9Router and xAI speak (POST /videos/generations, then poll
// GET /videos/{request_id} until it is done, then download video.url). OpenAI's Sora API was shut down in 2026.
export const VideoChoice = ModelChoice;
export type VideoChoice = ModelChoice;

export function videoChoice(): VideoChoice | null {
  try {
    return resolveChoice(VideoChoice.parse(JSON.parse(getSetting('video') ?? 'null')));
  } catch {
    return null;
  }
}
export const setVideoChoice = (c: VideoChoice | null) => setSetting('video', c && JSON.stringify(asSaved(c)));

export const RESOLUTIONS = ['360p', '480p', '720p', '1080p', '4k'] as const; // Google: 360p-4k; xAI: 480p-1080p
export type Resolution = (typeof RESOLUTIONS)[number];
export const VIDEO_ASPECTS = ['16:9', '9:16', '1:1'] as const; // Google takes the first two only
export type VideoAspect = (typeof VIDEO_ASPECTS)[number];
// How long a clip may be, in seconds: each model has its own limits. For one not known here only a typing slip is
// stopped; the provider says what it takes.
export const MAX_SECONDS = 600;
export function secondsOf(model: string): { min: number; max: number } {
  if (/omni/i.test(model)) return { min: 3, max: 15 };
  if (/grok-imagine/i.test(model)) return { min: 1, max: 15 };
  return { min: 1, max: MAX_SECONDS };
}
const MAX_BYTES = 200 * 1024 * 1024;
const POLL_MS = 5_000;

// Google's price of a second of Gemini Omni 1.2 Flash (gemini-omni-1.1-flash is billed the same since 3 Dec 2026):
// video output tokens at $12 per 1M, 1,931 / 5,792 / 8,688 / 17,376 tokens a second at 360p / 720p / 1080p / 4K
// (aistudio.google.com/docs/pricing, Dec 2026). Used when no price is typed for the model.
const OMNI_PER_SECOND: Partial<Record<Resolution, number>> = { '360p': 0.023172, '720p': 0.069504, '1080p': 0.104256, '4k': 0.208512 };

// The clip's type from its first bytes: MP4 ("ftyp" at 4) or WebM (EBML header).
export function videoType(b: Uint8Array) {
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return 'video/mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  return null;
}

// USD a clip cost: the price typed for its resolution (or for any), else Google's own for Omni; null when unknown.
export function videoCost(providerId: string, model: string, gemini: boolean, resolution: Resolution, seconds: number): number | null {
  const typed = get<{ per_second: string | null }>('SELECT per_second FROM model_prices WHERE provider_id = ? AND model = ?', providerId, model)?.per_second;
  const map = typed ? (JSON.parse(typed) as Record<string, number>) : {};
  const rate = map[resolution] ?? map['*'] ?? (gemini && /omni/i.test(model) ? OMNI_PER_SECOND[resolution] : undefined);
  return rate === undefined ? null : rate * seconds;
}

// What can be picked: Google's Omni models; other providers list none (9Router keeps its video models off its lists):
// the name is typed under the list.
export async function videoModels(p: ProviderRow, c?: Pick<ModelChoice, 'custom'>): Promise<string[]> {
  if (p.kind === 'sdcpp') return sdModels('video');
  return apiOf(p, c) === 'gemini' ? (await geminiModels(p, 'video')) : [];
}

type Clip = { prompt: string; seconds: number; resolution: Resolution; aspect: VideoAspect; from?: Picture; refs?: Picture[] }; // from: the first frame; refs: who and what appears in it, none of them a frame

// Whether a model can film the people and things of several pictures; the others only start from one.
export const clipTakesRefs = (p: ProviderRow, c: ModelChoice) =>
  p.kind === 'sdcpp' ? sdTakesRefs(c.model) : apiOf(p, c) === 'gemini' ? /omni/i.test(c.model) : /grok-imagine/i.test(c.model);

async function failure(r: Response, what: string) {
  const body = await r.text().catch(() => '');
  let msg = body.slice(0, 400);
  try {
    const j = JSON.parse(body) as { error?: { message?: string } | string };
    msg = (typeof j.error === 'string' ? j.error : j.error?.message) || msg;
  } catch {
    // not JSON
  }
  return new Error(`${what} (HTTP ${r.status})${msg ? `: ${msg}` : ''}`);
}

// Google: POST /v1beta/interactions; the clip comes back in the model_output step as base64 MP4.
export function omniBody(model: string, o: Clip) {
  // it tells a first frame from a reference by the words
  const text = o.refs?.length ? `${o.prompt}\n\nThe pictures are references for how the characters and things in the video look, in the order given. None of them is a frame of the video.` : o.prompt;
  const pictures = o.from ? [o.from] : (o.refs ?? []);
  return {
    model,
    input: pictures.length ? [...pictures.map((p) => ({ type: 'image', data: Buffer.from(p.bytes).toString('base64'), mime_type: p.mime })), { type: 'text', text }] : text,
    response_format: { type: 'video', duration: `${o.seconds}s`, resolution: o.resolution, ...(!o.from && { aspect_ratio: o.aspect }) },
  };
}
async function googleVideo(p: ProviderRow, model: string, o: Clip, signal?: AbortSignal): Promise<Uint8Array> {
  const base = googleBase(p.base_url || 'https://generativelanguage.googleapis.com');
  const r = await fetch(`${base}/v1beta/interactions`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': p.api_key ?? '' }, body: JSON.stringify(omniBody(model, o)), signal });
  if (!r.ok) throw await failure(r, `${model} made no video`);
  const j = (await r.json()) as { status?: string; steps?: { type?: string; content?: { type?: string; data?: string; text?: string }[] }[] };
  const out = j.steps?.filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []) ?? [];
  const data = out.find((c) => c.type === 'video' && c.data)?.data;
  if (!data) throw new Error(`${model} sent no video${j.status && j.status !== 'completed' ? ` (${j.status})` : ''}${out.some((c) => c.text) ? `: ${out.map((c) => c.text ?? '').join(' ').trim().slice(0, 300)}` : ''}`);
  return Buffer.from(data, 'base64');
}

// 9Router and xAI: create, poll until done (a clip takes a minute or more), download.
const DONE = new Set(['done', 'completed', 'succeeded']);
const FAILED = new Set(['failed', 'error', 'expired', 'cancelled']);
async function polledVideo(p: ProviderRow, model: string, o: Clip, signal?: AbortSignal): Promise<Uint8Array> {
  const base = p.base_url.replace(/\/+$/, '');
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${p.api_key || 'none'}` };
  const url = (x: Picture) => ({ url: `data:${x.mime};base64,${Buffer.from(x.bytes).toString('base64')}` });
  // xAI's prompts name a reference by its place, from 0 (docs.x.ai, reference-to-video)
  const prompt = o.refs?.length ? o.prompt.replace(/reference picture (\d+)/g, (_, n) => `<IMAGE_${Number(n) - 1}>`) : o.prompt;
  const body = { model, prompt, duration: o.seconds, resolution: o.resolution, aspect_ratio: o.aspect, ...(o.from && { image: url(o.from) }), ...(o.refs?.length && { reference_images: o.refs.map(url) }) };
  const made = await fetch(`${base}/videos/generations`, { method: 'POST', headers, body: JSON.stringify(body), signal });
  if (!made.ok) throw await failure(made, `${model} made no video`);
  const { request_id: id1, id: id2 } = (await made.json()) as { request_id?: string; id?: string };
  const id = id1 ?? id2;
  if (!id) throw new Error(`${model} gave no request id to wait for`);
  for (;;) {
    signal?.throwIfAborted();
    const r = await fetch(`${base}/videos/${encodeURIComponent(id)}`, { headers, signal });
    if (r.ok) {
      const j = (await r.json()) as { status?: string; error?: { message?: string } | string; video?: { url?: string } };
      const status = String(j.status ?? '').toLowerCase();
      if (FAILED.has(status)) throw new Error(`${model} could not make the video: ${(typeof j.error === 'string' ? j.error : j.error?.message) || status}`);
      if (DONE.has(status)) {
        if (!j.video?.url) throw new Error(`${model} finished but sent no video address`);
        const v = await fetch(new URL(j.video.url, `${base}/`), { signal });
        if (!v.ok) throw await failure(v, 'The video could not be downloaded');
        return new Uint8Array(await v.arrayBuffer());
      }
    } else if (r.status !== 429 && r.status < 500) throw await failure(r, `${model}'s video could not be followed`);
    await new Promise((ok, no) => {
      const t = setTimeout(ok, POLL_MS);
      signal?.addEventListener('abort', () => (clearTimeout(t), no(signal.reason)), { once: true });
    });
  }
}

// One clip; refused for a cloud provider in local-only mode or a local-only Trev, like every request to a model.
export async function makeVideo(c: VideoChoice, o: Clip & { conv?: Pick<ConversationRow, 'id' | 'project_id'> }, signal?: AbortSignal): Promise<Picture & { usd: number | null }> {
  const p = choiceProvider(c);
  assertMayUse(p, o.conv);
  checkPaidRequest(p, { kind: 'video', conversationId: o.conv?.id, isExplicit: true, consumeBypass: true });
  const gemini = apiOf(p, c) === 'gemini';
  const bytes = p.kind === 'sdcpp' ? await sdClip(c.model, o, signal) : gemini ? await googleVideo(p, modelId(c.model), o, signal) : await polledVideo(p, c.model, o, signal);
  if (bytes.length > MAX_BYTES) throw new Error(`The video is too big (${(bytes.length / 1024 / 1024).toFixed(0)} MB)`);
  const mime = videoType(bytes);
  if (!mime) throw new Error('The model sent something that is not an MP4 or WebM video');
  // Neither API says what a clip cost: worked out from its length and resolution
  const usd = videoCost(p.id, c.model, gemini, o.resolution, o.seconds);
  logUsage({ kind: 'video', conversationId: o.conv?.id }, p.id, c.model, { input: 0, output: 0, usd });
  return { bytes, mime, usd };
}

// video_create, offered only once a video model is picked; asked for like image_create (each clip costs money).
export function videoTool(store: PictureStore, conv: Pick<ConversationRow, 'id' | 'project_id'>, o: { approval?: string | null | (() => string | null); held?: () => void } = {}): [string, Entry][] {
  const choice = videoChoice();
  if (!choice) return [];
  const { min, max } = secondsOf(choice.model);
  return [
    [
      'video_create',
      {
        def: fn(
          'video_create',
          'Make a short video clip (with sound) for the user, from words or starting from a picture (give it in "from"). Only when the user asks for a video: each one costs money, more for a longer or sharper one. Call it at once, writing nothing before it. Write the prompt in English and in detail: the subject, the action, the camera, the style, the light, the sound. But when the user gives the prompt themselves, put exactly their words in prompt. The video is shown to the user under your reply; you do not see it.',
          {
            prompt: { type: 'string', description: "What happens in the clip, in English and in detail. The user's own prompt: copied exactly" },
            name: { type: 'string', description: 'File name, e.g. marble-run.mp4' },
            seconds: { type: 'integer', minimum: min, maximum: max, description: 'Length in seconds (5 when left out); longer only when the user asks' },
            resolution: { type: 'string', enum: [...RESOLUTIONS], description: '720p when left out; higher only when the user asks (it costs more)' },
            aspect: { type: 'string', enum: [...VIDEO_ASPECTS], description: '16:9 wide (when left out) or 9:16 tall' },
            from: { type: 'string', description: 'A picture to start from, by file name: one the user sent, one made earlier, or one in the files' },
          },
          ['prompt', 'name'],
        ),
        approvalKey: () => (o.approval === undefined ? 'video_create' : typeof o.approval === 'function' ? o.approval() : o.approval),
        run: async (a, signal) => {
          o.held?.();
          const prompt = String(a.prompt ?? '').trim();
          if (!prompt) return { ok: false, text: 'Give a prompt: what happens in the clip' };
          const now = videoChoice() ?? choice;
          const limits = secondsOf(now.model);
          const seconds = Math.min(limits.max, Math.max(limits.min, Math.round(Number(a.seconds) || 5)));
          const resolution = (RESOLUTIONS as readonly string[]).includes(String(a.resolution).toLowerCase()) ? (String(a.resolution).toLowerCase() as Resolution) : '720p';
          const aspect = (VIDEO_ASPECTS as readonly string[]).includes(String(a.aspect)) ? (String(a.aspect) as VideoAspect) : '16:9';
          let from: Picture | undefined;
          if (a.from) {
            const found = store.find(String(a.from));
            if (!found) return { ok: false, text: `No picture "${String(a.from)}": no video was made.${store.names().length ? ` Pictures here: ${store.names().join(', ')}.` : ''}` };
            from = found;
          }
          const clip = await makeVideo(now, { prompt, seconds, resolution, aspect, from, conv }, signal);
          const file = store.save(pictureName(String(a.name ?? ''), clip.mime), clip);
          return { ok: true, text: `Made ${file.path} (${seconds} s, ${resolution}): it is shown to the user under your reply.`, file };
        },
      },
    ],
  ];
}
