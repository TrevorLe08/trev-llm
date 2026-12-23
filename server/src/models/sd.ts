// stable-diffusion.cpp managed by this app: one `sd-server`, started when a picture or a clip is asked for, bound to
// 127.0.0.1 with a random key. A model here is a set of files (the drawing model, its text encoder, its VAE…) and how
// to sample it, put together on the provider's page. One set runs at a time: another one restarts the server.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { DATA_DIR } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { freePort, killStale } from './llama.ts';
import { installedSd, installState } from './sd-install.ts';

const DIR = path.join(DATA_DIR, 'sd');
const PID = path.join(DIR, 'server.pid');
const KEY = path.join(DIR, 'server.key');
const IDLE_S = 300; // the server lets go of its memory after this long without a job
const POLL_MS = 1_000;

// ---------- settings: where sd-server is, and the models ----------
// The files a model may be made of: sd-server's own option names.
export const FILES = ['diffusion-model', 'model', 'llm', 't5xxl', 'clip_l', 'clip_g', 'vae', 'llm_vision', 'high-noise-diffusion-model', 'audio-vae', 'embeddings-connectors'] as const;
const filePath = z.string().trim().max(1000);
export const SdModel = z
  .object({
    name: z.string().trim().min(1).max(100),
    kind: z.enum(['image', 'video']),
    files: z.partialRecord(z.enum(FILES), filePath),
    lora: filePath.default(''),
    loraStrength: z.number().min(-4).max(4).default(1),
    steps: z.number().int().min(1).max(150),
    cfg: z.number().min(0).max(30),
    sampler: z.string().regex(/^[\w+]*$/).max(40).default(''), // '' = the model's own
    scheduler: z.string().regex(/^[\w+]*$/).max(40).default(''),
    sigmas: z.array(z.number().min(0).max(1000)).max(151).default([]), // a turbo model's own schedule; empty = worked out from the steps
    fps: z.number().int().min(1).max(60).default(16), // clips only
  })
  .refine((m) => m.files['diffusion-model'] || m.files.model, 'Pick the model file');
export type SdModel = z.infer<typeof SdModel>;
export const SdSettings = z.object({
  binary: filePath.default(''),
  models: z
    .array(SdModel)
    .max(50)
    .default([])
    .refine((l) => new Set(l.map((m) => m.name)).size === l.length, 'Two models have the same name'),
});
export type SdSettings = z.infer<typeof SdSettings>;

export const sdSettings = (): SdSettings => SdSettings.parse(JSON.parse(getSetting('sd') ?? '{}'));
const modelFiles = (m: SdModel) => [...Object.values(m.files), m.lora].filter(Boolean);
export function saveSdSettings(s: SdSettings) {
  const now = sdSettings();
  const had = new Set([now.binary, ...now.models.flatMap(modelFiles)]); // one deleted since must not block every other change
  for (const f of [s.binary, ...s.models.flatMap(modelFiles)]) if (f && !had.has(f) && !existsSync(f)) throw new HttpError(400, `File not found: ${f}`);
  setSetting('sd', JSON.stringify(s));
}
// The path set by hand, else the build the app downloaded.
export function sdBinary(): string | null {
  const { binary } = sdSettings();
  return binary ? (existsSync(binary) ? binary : null) : installedSd();
}
const missing = (m: SdModel) => modelFiles(m).find((f) => !existsSync(f));
// Those that can be used now: a model whose files were deleted is not offered until they are back.
export const sdModels = (kind: SdModel['kind']) => sdSettings().models.filter((m) => m.kind === kind && !missing(m)).map((m) => m.name);

export const sdArgs = (m: SdModel) => [
  ...Object.entries(m.files).flatMap(([k, f]) => (f ? [`--${k}`, f] : [])),
  ...(m.lora ? ['--lora-model-dir', path.dirname(m.lora)] : []),
  '--offload-to-cpu', // the parts wait in RAM and take the GPU in turn: a set bigger than the GPU's memory still runs
  '--diffusion-fa',
];

// ---------- the process ----------
interface Server {
  proc: ChildProcess;
  url: string;
  key: string;
  args: string; // what it runs: another model's differ
  model: string;
}
let server: Server | null = null;
const logTail: string[] = [];
const remember = (chunk: Buffer) => {
  logTail.push(...chunk.toString().split(/[\r\n]+/).filter(Boolean));
  logTail.splice(0, Math.max(0, logTail.length - 200));
};
// The size of every model file on the disk, null for one that is not there (any more).
const sizes = (s: SdSettings) => Object.fromEntries(s.models.flatMap(modelFiles).map((f) => [f, statSync(f, { throwIfNoEntry: false })?.size ?? null]));
export const sdStatus = () => ({ settings: sdSettings(), sizes: sizes(sdSettings()), install: installState(), running: server?.model ?? null, log: logTail.slice(-60) });

export function stopSd() {
  server?.proc.kill();
  server = null;
  rmSync(PID, { force: true });
}
process.on('exit', stopSd);

async function ensure(m: SdModel, signal?: AbortSignal): Promise<Server> {
  const binary = sdBinary();
  if (!binary) throw new HttpError(400, 'stable-diffusion.cpp is not installed: Settings → Providers → stable-diffusion.cpp → Install');
  const args = sdArgs(m);
  const id = JSON.stringify([binary, args]);
  if (server?.args === id && server.proc.exitCode === null) return server;
  stopSd();
  mkdirSync(DIR, { recursive: true });
  killStale(PID, 'sd-server');
  const key = randomBytes(24).toString('hex');
  writeFileSync(KEY, key, { mode: 0o600 }); // in a file, not on the command line, which any program can list
  const port = await freePort();
  logTail.length = 0;
  const proc = spawn(binary, ['--listen-ip', '127.0.0.1', '--listen-port', String(port), '--api-key-file', KEY, '--weight-residency-ttl', String(IDLE_S), ...args], { cwd: DIR, windowsHide: true });
  let failed = '';
  proc.on('error', (err) => (failed = err.message));
  if (proc.pid) writeFileSync(PID, String(proc.pid));
  proc.stdout?.on('data', remember);
  proc.stderr?.on('data', remember);
  const s: Server = { proc, url: `http://127.0.0.1:${port}`, key, args: id, model: m.name };
  server = s;
  proc.on('exit', () => {
    if (server === s) server = null;
  });
  // it reads the files' headers before it listens; the weights load with the first job
  for (const until = Date.now() + 120_000; Date.now() < until; ) {
    if (failed || proc.exitCode !== null || proc.signalCode !== null) {
      if (server === s) stopSd();
      throw new HttpError(502, `sd-server could not start: ${failed || lastError()}`);
    }
    if (signal?.aborted) {
      stopSd();
      signal.throwIfAborted();
    }
    if (await fetch(`${s.url}/sdcpp/v1/capabilities`, { headers: { Authorization: `Bearer ${key}` } }).then((r) => r.ok, () => false)) return s;
    await new Promise((r) => setTimeout(r, 200));
  }
  stopSd();
  throw new HttpError(504, 'sd-server did not start in time (2 minutes)');
}
// The line that says why: its last error, else the last thing it wrote.
const lastError = () => (logTail.findLast((l) => /error/i.test(l)) ?? logTail.at(-1) ?? 'it closed at once').slice(0, 400);

// ---------- jobs ----------
interface Job {
  id: string;
  status: string;
  result?: { images?: { b64_json: string }[]; b64_json?: string } | null;
  error?: { message?: string } | null;
}
async function call<T>(s: Server, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const r = await fetch(s.url + url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${s.key}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string | { message?: string }; message?: string };
  if (!r.ok) throw new HttpError(502, `sd-server: ${(typeof j.error === 'string' ? j.error : j.error?.message) || j.message || `HTTP ${r.status}`}`);
  return j;
}

// One job at a time: the next may be for another model, and that restarts the server.
let tail: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const mine = tail.then(() => {
    signal?.throwIfAborted();
    return job();
  });
  tail = mine.catch(() => {});
  if (!signal) return mine;
  // stopped while it waits: answered now, not when its turn comes
  return Promise.race([mine, new Promise<never>((_, no) => (signal.aborted ? no(signal.reason) : signal.addEventListener('abort', () => no(signal.reason), { once: true })))]);
}

async function runJob(s: Server, url: string, body: unknown, signal?: AbortSignal): Promise<NonNullable<Job['result']>> {
  const { id } = await call<Job>(s, url, body, signal);
  try {
    for (;;) {
      const j = await call<Job>(s, `/sdcpp/v1/jobs/${encodeURIComponent(id)}`, undefined, signal);
      if (j.status === 'completed' && j.result) return j.result;
      if (['completed', 'failed', 'cancelled'].includes(j.status)) throw new HttpError(502, `sd-server: ${j.error?.message || j.status}`);
      await new Promise((r) => setTimeout(r, POLL_MS));
      signal?.throwIfAborted();
    }
  } catch (err) {
    if (signal?.aborted) await call(s, `/sdcpp/v1/jobs/${encodeURIComponent(id)}/cancel`, {}, AbortSignal.timeout(5_000)).catch(() => {});
    else if (s.proc.exitCode !== null || s.proc.signalCode !== null) throw new HttpError(502, `sd-server stopped while it worked, often from too little memory: ${lastError()}`);
    throw err;
  }
}

const findModel = (name: string, kind: SdModel['kind']) => {
  const m = sdSettings().models.find((x) => x.name === name && x.kind === kind);
  if (!m) throw new HttpError(400, `stable-diffusion.cpp has no ${kind} model named ${name} any more: pick another under Roles`);
  const gone = missing(m);
  if (gone) throw new HttpError(400, `File not found: ${gone}. Put it back, or edit ${name} under Settings → Providers → stable-diffusion.cpp`);
  return m;
};
const ratio = (aspect: string) => {
  const [w, h] = aspect.split(':').map(Number);
  return w / h;
};
// About one megapixel in the shape asked for, both sides a multiple of 32 (what these models take).
export function pictureSize(aspect: string): [number, number] {
  const w = Math.sqrt(1024 * 1024 * ratio(aspect));
  return [Math.round(w / 32) * 32, Math.round(w / ratio(aspect) / 32) * 32];
}
// The resolution is the short side, as everywhere: 480p wide is 832x480.
export function clipSize(aspect: string, resolution: string): [number, number] {
  const short = resolution === '4k' ? 2160 : parseInt(resolution);
  const r = ratio(aspect);
  return [Math.floor((short * Math.max(1, r)) / 32) * 32, Math.floor((short * Math.max(1, 1 / r)) / 32) * 32];
}
export const sdBody = (m: SdModel, prompt: string, [width, height]: [number, number]) => ({
  prompt,
  width,
  height,
  seed: -1,
  sample_params: {
    ...(m.sampler && { sample_method: m.sampler }),
    ...(m.scheduler && { scheduler: m.scheduler }),
    sample_steps: m.sigmas.length ? null : m.steps, // null: as many as the sigmas make
    ...(m.sigmas.length && { custom_sigmas: m.sigmas }),
    guidance: { txt_cfg: m.cfg },
  },
  ...(m.lora && { lora: [{ path: path.basename(m.lora), multiplier: m.loraStrength }] }),
});

type Input = { bytes: Uint8Array };
const b64 = (p: Input) => Buffer.from(p.bytes).toString('base64');

export const sdPicture = (name: string, o: { prompt: string; aspect: string; inputs: Input[] }, signal?: AbortSignal) =>
  inTurn(async () => {
    const m = findModel(name, 'image');
    const s = await ensure(m, signal);
    const r = await runJob(s, '/sdcpp/v1/img_gen', { ...sdBody(m, o.prompt, pictureSize(o.aspect)), ref_images: o.inputs.map(b64), output_format: 'png', embed_image_metadata: false }, signal);
    const data = r.images?.[0]?.b64_json;
    if (!data) throw new HttpError(502, 'sd-server sent no picture');
    return Buffer.from(data, 'base64');
  }, signal);

// Only MiniMax-H3's Ref2VA model films from reference pictures; sd-server drops them for every other (its api.md).
const ref2va = (m?: SdModel) => /ref2va/i.test(path.basename(m?.files['diffusion-model'] ?? ''));
export const sdTakesRefs = (name: string) => ref2va(sdSettings().models.find((m) => m.name === name && m.kind === 'video'));

export const sdClip = (name: string, o: { prompt: string; aspect: string; resolution: string; seconds: number; from?: Input; refs?: Input[] }, signal?: AbortSignal) =>
  inTurn(async () => {
    const m = findModel(name, 'video');
    const s = await ensure(m, signal);
    // mp4 keeps a clip's sound but takes FFmpeg; sd-server writes webm itself, without sound
    const can = await call<{ output_formats_by_mode?: { vid_gen?: string[] } }>(s, '/sdcpp/v1/capabilities', undefined, signal);
    const refs = ref2va(m) ? (o.from ? [o.from] : (o.refs ?? [])) : []; // that model takes no first frame
    const body = {
      ...sdBody(m, refs.length ? o.prompt.replace(/reference picture (\d+)/g, '<Picture $1>') : o.prompt, clipSize(o.aspect, o.resolution)),
      video_frames: Math.round(o.seconds * m.fps) + 1,
      fps: m.fps,
      ...(refs.length ? { ref_images: refs.map(b64) } : o.from && { init_image: b64(o.from) }),
      vae_tiling_params: { enabled: true }, // a whole clip decoded at once does not fit a small GPU
      output_format: can.output_formats_by_mode?.vid_gen?.includes('mp4') ? 'mp4' : 'webm',
    };
    const r = await runJob(s, '/sdcpp/v1/vid_gen', body, signal);
    if (!r.b64_json) throw new HttpError(502, 'sd-server sent no clip');
    return Buffer.from(r.b64_json, 'base64');
  }, signal);
