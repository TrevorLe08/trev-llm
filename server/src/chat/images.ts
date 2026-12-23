import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { toFile } from 'openai';
import { get, run, UPLOAD_DIR, type ConversationRow, type ProviderRow } from '../core/db.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { logUsage } from '../core/usage.ts';
import { inDir, inWorkspace, workspaceRoots } from '../agent/tools.ts';
import type { GenerateContentResponse, ThinkingLevel } from '@google/genai';
import { apiOf, asSaved, choiceProvider, resolveChoice, geminiModels, ModelChoice } from '../models/endpoint.ts';
import { googleClient } from '../models/gemini.ts';
import { openaiClient } from '../models/providers.ts';
import { sdModels, sdPicture } from '../models/sd.ts';
import { modelId, vendorOf } from '../models/vendors.ts';
import type { Entry } from '../tools/index.ts';
import { assertMayUse } from './privacy.ts';
import { checkPaidRequest } from './paid-guard.ts';
import { addProjectFile, fn, projectFiles, projectPath } from './projects.ts';
import { allMessages, attachmentIdsOf } from './store.ts';

// Making pictures: the model picked on the Roles page's Image view draws what a chat, a Trev or an agent run asks
// image_create for. Google's models through its own API and SDK (its OpenAI-compatible one cannot make pictures with
// these models), stable-diffusion.cpp run by this app (models/sd.ts), everything else (9Router, OpenAI, a local image
// server) through the OpenAI images API.
export const ImageChoice = ModelChoice; // a provider's model, or one at an endpoint typed on the tab (models/endpoint.ts)
export type ImageChoice = ModelChoice;

export function imageChoice(): ImageChoice | null {
  try {
    return resolveChoice(ImageChoice.parse(JSON.parse(getSetting('image') ?? 'null')));
  } catch {
    return null;
  }
}
export const setImageChoice = (c: ImageChoice | null) => setSetting('image', c && JSON.stringify(asSaved(c)));

export const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4'] as const;
// Every shape Google's newer models draw, widest first; the five above are the ones any provider takes.
export const ALL_ASPECTS = ['8:1', '4:1', '21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16', '1:4', '1:8'] as const;
export type Aspect = (typeof ALL_ASPECTS)[number];
// The shape of a picture when the AI names none (Image tab).
export const defaultAspect = (): Aspect => ((ASPECTS as readonly string[]).includes(getSetting('image-aspect') ?? '') ? (getSetting('image-aspect') as Aspect) : '1:1');
export const setDefaultAspect = (a: Aspect) => setSetting('image-aspect', a);
// Picture sizes Google's image models take (imageSize); other providers draw at their own size and ignore it.
export const PICTURE_SIZES = ['1K', '2K', '4K', '8K'] as const;
export type PictureSize = (typeof PICTURE_SIZES)[number];
// How long a Google picture model thinks before it draws.
export const PICTURE_THINKING = ['minimal', 'medium', 'high'] as const;
export type PictureThinking = (typeof PICTURE_THINKING)[number];

// What each of Google's picture models takes, and USD a picture by size (ai.google.dev/gemini-api/docs/image-generation
// and each model's page, Dec 2026). One not listed, and any other provider's, gets the five common shapes and no thinking.
type Caps = { aspects: readonly Aspect[]; sizes: readonly PictureSize[]; thinking: readonly PictureThinking[]; usd: Partial<Record<PictureSize, number>> };
const COMMON = ALL_ASPECTS.filter((a) => !['8:1', '4:1', '1:4', '1:8'].includes(a));
const CAPS: [RegExp, Caps][] = [
  [/nano-banana-3/, { aspects: ALL_ASPECTS, sizes: PICTURE_SIZES, thinking: PICTURE_THINKING, usd: { '1K': 0.0336, '2K': 0.0504, '4K': 0.113, '8K': 0.3402 } }],
  [/nano-banana-2\.1/, { aspects: ALL_ASPECTS, sizes: ['1K', '2K', '4K'], thinking: PICTURE_THINKING, usd: { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 } }],
  [/3\.1-flash-lite-image/, { aspects: ASPECTS, sizes: ['1K'], thinking: ['minimal', 'high'], usd: { '1K': 0.0336 } }],
  [/3\.1-flash-image/, { aspects: ALL_ASPECTS, sizes: ['1K', '2K', '4K'], thinking: ['minimal', 'high'], usd: { '1K': 0.067, '2K': 0.101, '4K': 0.151 } }],
  [/3-pro-image/, { aspects: COMMON, sizes: ['1K', '2K', '4K'], thinking: [], usd: { '1K': 0.134, '2K': 0.134, '4K': 0.24 } }],
  [/2\.5-flash-image/, { aspects: COMMON, sizes: ['1K'], thinking: [], usd: {} }],
];
export function pictureCaps(model: string, google: boolean): Caps {
  return (google && CAPS.find(([re]) => re.test(model))?.[1]) || { aspects: ASPECTS, sizes: google ? PICTURE_SIZES : [], thinking: [], usd: {} };
}
// The level picked for the model in use, High until one is; none for a model without levels.
export function pictureThinking(model: string, google: boolean): PictureThinking | undefined {
  const { thinking } = pictureCaps(model, google);
  return thinking.find((t) => t === getSetting('image-thinking')) ?? thinking.at(-1);
}
export const setPictureThinking = (t: PictureThinking) => setSetting('image-thinking', t);
const SIZES: Partial<Record<Aspect, string>> = { '1:1': '1024x1024', '16:9': '1536x1024', '9:16': '1024x1536', '4:3': '1024x768', '3:4': '768x1024' };
const MAX_BYTES = 20 * 1024 * 1024;
const NAMED = /image|imagen|dall-e|gpt-image|flux|sdxl|stable-diffusion|banana/i;

export type Picture = { bytes: Uint8Array; mime: string };

// The picture's type from its first bytes: what a provider says it sent is not trusted.
export function pictureType(b: Uint8Array) {
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b[0] === 0x89 && at(1, 'PNG')) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  return null;
}
const dataUrl = (p: Picture) => `data:${p.mime};base64,${Buffer.from(p.bytes).toString('base64')}`;
const EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'video/mp4': '.mp4', 'video/webm': '.webm' }; // videos: chat/videos.ts

// Models that take words only: a picture sent along is ignored without an error, so an edit comes back as another picture.
const WORDS_ONLY = /lucid-origin|phoenix-1|flux-1-schnell|imagen|dall-e-3/i;
export const wordsOnly = (model: string) => WORDS_ONLY.test(model);
export const wordsOnlyError = (model: string) => `${model} only draws from words and would ignore the picture. Pick a model that edits pictures, such as a Gemini image model`;

// What can be picked: 9Router's own list of image models (its usual list leaves them out), else the provider's models
// named like one. llama.cpp makes no pictures; stable-diffusion.cpp has its own list.
export async function imageModels(p: ProviderRow, c?: Pick<ModelChoice, 'custom'>): Promise<string[]> {
  if (p.kind === 'sdcpp') return sdModels('image');
  if (p.kind === 'llamacpp' || vendorOf(p) === 'anthropic') return [];
  if (apiOf(p, c) === 'gemini') return geminiModels(p, 'image');
  if (!vendorOf(p)) {
    const res = await fetch(`${p.base_url.replace(/\/$/, '')}/models/image`, { headers: { Authorization: `Bearer ${p.api_key || 'none'}` }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    const list = res?.ok ? ((await res.json().catch(() => ({}))) as { data?: { id: string }[] }).data : undefined;
    if (list?.length) return list.map((m) => m.id);
  }
  return (await (await openaiClient(p)).models.list()).data.map((m) => modelId(m.id)).filter((id) => NAMED.test(id));
}

// Gemini's own generateContent request (Google SDK): the pictures to start from, then the words.
export function geminiBody(prompt: string, aspect: Aspect, inputs: Picture[], size: PictureSize = '1K', thinking?: PictureThinking) {
  return {
    contents: [{ role: 'user', parts: [...inputs.map((p) => ({ inlineData: { mimeType: p.mime, data: Buffer.from(p.bytes).toString('base64') } })), { text: prompt }] }],
    config: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspect, ...(size !== '1K' && { imageSize: size }) }, ...(thinking && { thinkingConfig: { thinkingLevel: thinking.toUpperCase() as ThinkingLevel } }) }, // 1K is Google's default; older models refuse the field
  };
}
export function geminiPicture(r: Pick<GenerateContentResponse, 'candidates' | 'promptFeedback'>): Uint8Array {
  const parts = r.candidates?.[0]?.content?.parts ?? [];
  const data = parts.find((p) => p.inlineData?.data)?.inlineData!.data;
  if (data) return Buffer.from(data, 'base64');
  const said = parts.map((p) => p.text ?? '').join(' ').trim();
  const why = r.promptFeedback?.blockReason ?? r.candidates?.[0]?.finishReason;
  throw new Error(`The model sent no picture${why ? ` (${why})` : ''}${said ? `: ${said.slice(0, 300)}` : ''}`);
}

// Through Google's SDK: Imagen (generateImages: words only) or a Gemini image model (generateContent: words and pictures).
async function googlePicture(p: ProviderRow, model: string, prompt: string, aspect: Aspect, size: PictureSize, inputs: Picture[], thinking?: PictureThinking, signal?: AbortSignal) {
  const ai = googleClient(p);
  if (/^imagen/i.test(model)) {
    const r = await ai.models.generateImages({ model, prompt, config: { numberOfImages: 1, aspectRatio: aspect, ...(size !== '1K' && { imageSize: size }), abortSignal: signal } });
    const g = r.generatedImages?.[0];
    if (!g?.image?.imageBytes) throw new Error(`The model sent no picture${g?.raiFilteredReason ? `: ${g.raiFilteredReason}` : ''}`);
    return { bytes: Buffer.from(g.image.imageBytes, 'base64'), input: 0, cached: undefined, output: 0, picture: 0 };
  }
  const b = geminiBody(prompt, aspect, inputs, size, thinking);
  const r = await ai.models.generateContent({ model, contents: b.contents, config: { ...b.config, abortSignal: signal } });
  return { bytes: geminiPicture(r), input: r.usageMetadata?.promptTokenCount ?? 0, cached: r.usageMetadata?.cachedContentTokenCount || undefined, ...geminiOut(r.usageMetadata) };
}

// Output tokens split: the picture's own (Google prices them apart, and a bigger picture has more) and the rest (words,
// thinking) priced as text output.
export function geminiOut(u: GenerateContentResponse['usageMetadata']): { output: number; picture: number } {
  const picture = (u?.candidatesTokensDetails ?? []).filter((d) => d.modality === 'IMAGE').reduce((n, d) => n + (d.tokenCount ?? 0), 0);
  return { output: Math.max(0, (u?.candidatesTokenCount ?? 0) - picture) + (u?.thoughtsTokenCount ?? 0), picture };
}

// One picture from `prompt`, starting from `inputs` when given (an edit). Refused for a cloud provider in local-only
// mode or a local-only Trev, like every request to a model.
export async function makeImage(c: ImageChoice, o: { prompt: string; aspect?: Aspect; size?: PictureSize; inputs?: Picture[]; conv?: Pick<ConversationRow, 'id' | 'project_id'>; studioId?: string }, signal?: AbortSignal): Promise<Picture> {
  const p = choiceProvider(c);
  if (o.inputs?.length && wordsOnly(c.model)) throw new Error(wordsOnlyError(c.model));
  assertMayUse(p, o.conv);
  checkPaidRequest(p, { kind: 'image', conversationId: o.conv?.id, isExplicit: true, consumeBypass: true });
  const aspect = o.aspect ?? defaultAspect();
  const inputs = o.inputs ?? [];
  const use = { kind: 'image' as const, conversationId: o.conv?.id, studioId: o.studioId };
  let bytes: Uint8Array;
  const vendor = vendorOf(p);
  if (p.kind === 'sdcpp') {
    bytes = await sdPicture(c.model, { prompt: o.prompt, aspect, inputs }, signal);
    logUsage(use, p.id, c.model, { input: 0, output: 0 });
  } else if (apiOf(p, c) === 'gemini') {
    const r = await googlePicture(p, modelId(c.model), o.prompt, aspect, o.size ?? '1K', inputs, o.studioId ? undefined : pictureThinking(c.model, true), signal);
    logUsage(use, p.id, c.model, { input: r.input, cached: r.cached, output: r.output, picture: r.picture });
    bytes = r.bytes;
  } else {
    const client = await openaiClient(p);
    const size = SIZES[aspect] as '1024x1024';
    const generate = (withSize: boolean) =>
      client.images.generate(
        {
          model: c.model,
          prompt: o.prompt,
          n: 1,
          ...(withSize && { size }),
          // OpenAI's own API refuses fields it does not know; 9Router and local servers read these
          ...(vendor !== 'openai' && { response_format: 'b64_json', aspect_ratio: aspect, ...(inputs.length && { images: inputs.map(dataUrl) }) }),
        } as Parameters<typeof client.images.generate>[0] & { stream?: false },
        { signal },
      );
    // Some models take a shape but no size: Cloudflare's Flux 1 through 9Router refuses the width and height it becomes
    const sizeRefused = (err: unknown) => (err as { status?: number }).status === 400 && /width|height|size/i.test((err as Error).message);
    // 9Router (0.6.1) loses the prompt on its way to Cloudflare's FLUX.2: it sends the text "[object FormData]" instead
    const promptLost = (err: unknown) => (err as { status?: number }).status === 400 && /prompt is required/i.test((err as Error).message);
    const r =
      vendor === 'openai' && inputs.length
        ? await client.images.edit({ model: c.model, prompt: o.prompt, image: await Promise.all(inputs.map((x, i) => toFile(x.bytes, `input-${i}${EXT[x.mime]}`, { type: x.mime }))), size }, { signal })
        : await generate(true).catch((err) => {
            if (vendor === 'openai') throw err;
            if (promptLost(err)) throw new Error(`${p.name} did not pass the prompt on to ${c.model}, so trying again fails too. Pick another picture model, such as Lucid Origin or FLUX.1 Schnell, or update ${p.name}`);
            if (sizeRefused(err)) return generate(false);
            throw err;
          });
    const u = r.usage as {
      input_tokens?: number;
      prompt_tokens?: number;
      output_tokens?: number;
      completion_tokens?: number;
      input_tokens_details?: { cached_tokens?: number };
      prompt_tokens_details?: { cached_tokens?: number };
    } | undefined;
    logUsage(use, p.id, c.model, {
      input: u?.input_tokens ?? u?.prompt_tokens ?? 0,
      cached: u?.input_tokens_details?.cached_tokens ?? u?.prompt_tokens_details?.cached_tokens,
      output: u?.output_tokens ?? u?.completion_tokens ?? 0,
    });
    const d = r.data?.[0];
    if (d?.b64_json) bytes = Buffer.from(d.b64_json, 'base64');
    else if (d?.url) bytes = new Uint8Array(await (await fetch(d.url, { signal })).arrayBuffer());
    else throw new Error('The model sent no picture');
  }
  if (bytes.length > MAX_BYTES) throw new Error(`The picture is too big (${(bytes.length / 1024 / 1024).toFixed(1)} MB)`);
  const mime = pictureType(bytes);
  if (!mime) throw new Error('The model sent something that is not a PNG, JPEG or WebP picture');
  return { bytes, mime };
}

// Where a run keeps its pictures and finds the ones to start from: a chat's replies (and the pictures sent in it), a
// Trev's files, or an agent's folder.
export interface PictureStore {
  save(name: string, p: Picture): { id: string; path: string };
  find(name: string): Picture | null;
  names(): string[];
}

const readUpload = (id: string, mime: string): Picture => ({ bytes: readFileSync(path.join(UPLOAD_DIR, id)), mime });
export function saveUpload(name: string, p: Picture) {
  const id = randomUUID();
  writeFileSync(path.join(UPLOAD_DIR, id), p.bytes);
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, name, p.mime, p.bytes.length, null, Date.now());
  return id;
}
// The file name a picture gets: the one asked for with the picture's real extension.
const PIC_EXT = /\.(png|jpe?g|webp|gif|bmp|mp4|webm|mov)$/i;
export function pictureName(raw: string, mime: string) {
  const name = raw.replaceAll('\\', '/').replace(/[:*?"<>|\u0000-\u001f]+/g, ' ').trim() || 'picture';
  return name.replace(PIC_EXT, '') + EXT[mime];
}
// A name as the model gives it back: it often keeps the extension it asked for (fox.png for a JPEG saved as fox.jpg).
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase() || a.replace(PIC_EXT, '').toLowerCase() === b.replace(PIC_EXT, '').toLowerCase();

// A chat (or an agent run with no folder): pictures are kept with the reply, like create_file's files.
export function chatPictures(conversationId: string): PictureStore {
  const made: { id: string; name: string; mime: string }[] = []; // this reply's, not saved with it yet
  const all = () => {
    const ids = attachmentIdsOf(allMessages(conversationId));
    const rows = ids.length ? ids.map((id) => get<{ id: string; name: string; mime: string }>('SELECT id, name, mime FROM attachments WHERE id = ?', id)).filter((r) => !!r) : [];
    return [...rows, ...made].filter((r) => r.mime.startsWith('image/'));
  };
  return {
    save(name, p) {
      const file = path.basename(name);
      const id = saveUpload(file, p);
      made.push({ id, name: file, mime: p.mime });
      return { id, path: file };
    },
    find(name) {
      const list = all();
      const r = list.findLast((x) => x.name === path.basename(name)) ?? list.findLast((x) => sameName(x.name, path.basename(name)));
      return r ? readUpload(r.id, r.mime) : null;
    },
    names: () => [...new Set(all().map((r) => r.name))],
  };
}

export function trevPictures(projectId: string): PictureStore {
  const images = () => projectFiles(projectId).filter((f) => f.mime.startsWith('image/'));
  return {
    save: (name, p) => addProjectFile(projectId, projectPath(name), p.bytes, p.mime, null),
    find(name) {
      const list = images();
      const f = list.find((x) => x.path === name) ?? list.find((x) => sameName(x.path, name));
      return f ? readUpload(f.id, f.mime) : null;
    },
    names: () => images().map((f) => f.path),
  };
}

// An agent's folder(s): the picture is written there (Undo takes it back with the run), and a copy is kept with the reply
// so the chat can show it.
export function folderPictures(dirs: string | string[]): PictureStore {
  const roots = workspaceRoots(dirs);
  const multi = roots.length > 1;
  return {
    save(name, p) {
      let resolved: { root: (typeof roots)[number]; full: string; display: string };
      try {
        resolved = inWorkspace(roots, name, true, false);
      } catch {
        // Multi-folder fallback for bare output names without folder prefix: save into the primary folder.
        if (!multi) throw new Error(`${name} is outside the working folder; use a path inside it`);
        const full = inDir(roots[0].dir, name, true);
        const relPath = path.relative(roots[0].dir, full).split(path.sep).join('/');
        resolved = { root: roots[0], full, display: `${roots[0].name}/${relPath}` };
      }
      mkdirSync(path.dirname(resolved.full), { recursive: true });
      writeFileSync(resolved.full, p.bytes);
      return { id: saveUpload(path.basename(resolved.full), p), path: resolved.display };
    },
    find(name) {
      const asked = inWorkspace(roots, name).full;
      const file = [asked, ...['.png', '.jpg', '.jpeg', '.webp'].map((e) => asked.replace(PIC_EXT, '') + e)].find((f) => existsSync(f) && statSync(f).isFile());
      if (!file || statSync(file).size > MAX_BYTES) return null;
      const bytes = readFileSync(file);
      const mime = pictureType(bytes);
      return mime ? { bytes, mime } : null;
    },
    names: () => [], // the model lists the folder with ws_list
  };
}

// image_create, offered only once an image model is picked. `approval` null: it runs without asking (an agent run
// that may change files freely); otherwise the key the user can "Always allow". `held` refuses it until a plan is shown.
export function imageTool(store: PictureStore, conv: Pick<ConversationRow, 'id' | 'project_id'>, o: { approval?: string | null | (() => string | null); held?: () => void } = {}): [string, Entry][] {
  const choice = imageChoice();
  if (!choice) return [];
  return [
    [
      'image_create',
      {
        def: fn(
          'image_create',
          'Draw a picture for the user, or change one (give it in "from"): a drawing, a photo, an illustration, a logo, an icon. Call it at once, writing nothing before it. Write the prompt in English and in detail: the subject, the style, the colours, the light, any text that must appear in it. But when the user gives the prompt themselves (in quotes, after "prompt:", or saying to use it as it is, word for word, exactly), put exactly their words in prompt: no translation, nothing added, removed or reworded. The picture is shown to the user under your reply; you do not see it.',
          {
            prompt: { type: 'string', description: "What to draw, in English and in detail; for a change, what to change. The user's own prompt: copied exactly" },
            name: { type: 'string', description: 'File name, e.g. red-fox.png' },
            aspect: { type: 'string', enum: [...ASPECTS], description: `Shape: 1:1 square, 16:9 wide, 9:16 tall, 4:3, 3:4 (${defaultAspect()} when left out)` },
            size: { type: 'string', enum: [...PICTURE_SIZES], description: 'Resolution of the longest side: 1K (the default: leave it out), 2K, 4K, 8K. A bigger one only when the user asks for it: it costs more. Google models only; others draw at their own size' },
            from: { type: 'array', items: { type: 'string' }, description: 'Pictures to start from, by file name: one the user sent, one made earlier, or one in the files' },
          },
          ['prompt', 'name'],
        ),
        approvalKey: () => (o.approval === undefined ? 'image_create' : typeof o.approval === 'function' ? o.approval() : o.approval),
        run: async (a, signal) => {
          o.held?.();
          const prompt = String(a.prompt ?? '').trim();
          if (!prompt) return { ok: false, text: 'Give a prompt: what to draw' };
          const aspect = (ASPECTS as readonly string[]).includes(String(a.aspect)) ? (String(a.aspect) as Aspect) : defaultAspect();
          const size = (PICTURE_SIZES as readonly string[]).includes(String(a.size).toUpperCase()) ? (String(a.size).toUpperCase() as PictureSize) : '1K';
          const from = (Array.isArray(a.from) ? a.from : a.from ? [a.from] : []).map(String).slice(0, 4);
          const inputs: Picture[] = [];
          for (const n of from) {
            const p = store.find(n);
            if (!p) return { ok: false, text: `No picture "${n}": nothing was drawn.${store.names().length ? ` Pictures here: ${store.names().join(', ')}. Call image_create again with one of these names in "from".` : ''}` };
            inputs.push(p);
          }
          const pic = await makeImage(imageChoice() ?? choice, { prompt, aspect, size, inputs, conv }, signal);
          const file = store.save(pictureName(String(a.name ?? ''), pic.mime), pic);
          return { ok: true, text: `${inputs.length ? 'Changed and saved' : 'Created'} ${file.path}: it is shown to the user under your reply.`, file };
        },
      },
    ],
  ];
}
