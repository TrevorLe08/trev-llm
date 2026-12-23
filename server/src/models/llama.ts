// llama.cpp managed by this app: one `llama-server` in router mode, started on demand, bound to 127.0.0.1 with a
// random API key. Models come from GGUF files found in the configured folders (LM Studio's layout works) and from
// llama.cpp's own download cache. Load settings per model (like LM Studio's) are written to the router's preset file.
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { DATA_DIR, LLAMA_DIR, all, get, run } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { getSetting as appSetting } from '../core/settings.ts';

const DIR = LLAMA_DIR;
const PRESET = path.join(DIR, 'models.ini');

// ---------- settings (binary, model folders, how many models may be loaded, GPU) ----------
export const Settings = z.object({
  binary: z.string().max(1000).default(''), // empty = find it (winget / PATH)
  modelDirs: z.array(z.string().max(1000)).max(20).default([]),
  modelsMax: z.number().int().min(1).max(8).default(1), // 8 GB VRAM fits one model comfortably
  device: z.string().max(200).default(''), // e.g. "Vulkan0"; empty = llama.cpp decides
});
export type Settings = z.infer<typeof Settings>;

const getSetting = (key: string) => get<{ value: string }>('SELECT value FROM llama_settings WHERE key = ?', key)?.value;
export const settings = (): Settings => {
  const s = Settings.parse(JSON.parse(getSetting('settings') ?? '{}'));
  return { ...s, binary: ownBuild(s.binary) ?? moved(s.binary), modelDirs: s.modelDirs.map((d) => moved(d)) };
};
// A build saved inside some llama folder's bin/ (the one before a move, or the old data folder still on disk) is used
// from this app's llama folder when it is there too.
function ownBuild(p: string): string | null {
  const tail = p.match(/[\\/]llama[\\/](bin[\\/].+)$/i)?.[1];
  const q = tail && path.join(DIR, tail);
  return q && existsSync(q) ? q : null;
}
// A saved path that is gone because the app's folder was moved or renamed (Web-GenAI → Trev-LLM), or its data folder
// moved (Settings → Storage): the same path's tail under the app's folder or the data folder now, longest first
// ("…/Web-GenAI/models" → "<app>/models", "…/server/data/llama/bin/…" → "<data>/llama/bin/…").
const APP_ROOT = path.resolve(import.meta.dirname, '../../..');
export function moved(p: string, root = APP_ROOT): string {
  if (!p || existsSync(p)) return p;
  const parts = p.split(/[\\/]+/).filter(Boolean);
  for (let i = 1; i < parts.length; i++)
    for (const r of [root, DATA_DIR]) {
      const q = path.join(r, ...parts.slice(i));
      if (existsSync(q)) return q;
    }
  return p;
}
export function saveSettings(s: Settings) {
  run('INSERT INTO llama_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', 'settings', JSON.stringify(s));
}

// ---------- load settings per model ('*' = defaults for every model) ----------
const num = z.number().finite();
const int = z.number().int();
// Options the app sets itself, or that point the server at other files, addresses or keys: never from the web.
const LOCKED = /^(m|model|model-.+|mmproj.*|api-key.*|host|port|path|.+-file|lora.*|control-vector.*|slot-save-path|ssl-.+|hf.*|.+-url|.+-dir|models-.+|no-models-.+)$/i;
const CACHE = z.enum(['f32', 'f16', 'bf16', 'q8_0', 'q4_0', 'q4_1', 'iq4_nl', 'q5_0', 'q5_1']);
// Keys are llama-server arguments as written in a preset file; only these can be set from the web.
export const LoadConfig = z
  .object({
    'ctx-size': int.min(0).max(4_194_304),
    'n-gpu-layers': z.union([int.min(0).max(999), z.enum(['auto', 'all'])]),
    threads: int.min(1).max(256),
    'batch-size': int.min(1).max(65_536),
    'ubatch-size': int.min(1).max(65_536),
    parallel: int.min(1).max(64),
    'flash-attn': z.enum(['auto', 'on', 'off']),
    'cache-type-k': CACHE,
    'cache-type-v': CACHE,
    'no-kv-offload': z.boolean(),
    'load-mode': z.enum(['auto', 'none', 'mmap', 'mlock']),
    'reasoning-budget': int.min(-1).max(1_000_000),
    'rope-freq-base': num.positive(),
    'rope-freq-scale': num.positive(),
    // "key = value" lines for anything else (advanced, like LM Studio's argument override)
    extra: z
      .string()
      .max(4000)
      .refine((s) => s.split('\n').every((l) => !l.trim() || /^[A-Za-z0-9_-]+\s*=\s*[^\r\n[\]]*$/.test(l.trim())), 'Each line must look like: option-name = value')
      .refine((s) => s.split('\n').every((l) => !LOCKED.test(l.split('=')[0].trim())), 'That option is set by the app and cannot be changed here'),
  })
  .partial();
export type LoadConfig = z.infer<typeof LoadConfig>;

export const loadConfigs = () =>
  Object.fromEntries(all<{ model: string; args_json: string }>('SELECT * FROM llama_config').map((r) => [r.model, LoadConfig.parse(JSON.parse(r.args_json))]));

export function saveLoadConfig(model: string, c: LoadConfig) {
  if (!Object.keys(c).length) return void run('DELETE FROM llama_config WHERE model = ?', model);
  run('INSERT INTO llama_config (model, args_json) VALUES (?, ?) ON CONFLICT (model) DO UPDATE SET args_json = excluded.args_json', model, JSON.stringify(c));
}

// ---------- model files ----------
export interface LocalModel {
  id: string;
  path: string;
  mmproj?: string; // vision projector found next to it
  sizeBytes: number;
}

// GGUF files under the folders (any depth up to 4, so LM Studio's publisher/repo/file layout works).
// Projectors (mmproj*) and extra shards are not models of their own.
export function scanModels(dirs = settings().modelDirs): LocalModel[] {
  const found: LocalModel[] = [];
  const walk = (dir: string, depth: number) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const mmprojs = entries.filter((e) => e.isFile() && /^mmproj.*\.gguf$/i.test(e.name));
    const dirModels: LocalModel[] = [];
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < 4) walk(p, depth + 1);
      else if (e.isFile() && /\.gguf$/i.test(e.name) && !/^mmproj/i.test(e.name) && !/-0000[2-9]-of-|-000[1-9]\d-of-/.test(e.name)) {
        let sizeBytes: number;
        try {
          sizeBytes = statSync(p).size;
        } catch {
          continue; // gone or unreadable since the folder was listed
        }
        // the id is a section name in the preset file: no brackets or line breaks
        dirModels.push({ id: e.name.replace(/(-00001-of-\d+)?\.gguf$/i, '').replace(/[[\]\r\n]/g, '_'), path: p, sizeBytes });
      }
    }
    if (dirModels.length === 1 && mmprojs.length > 0) {
      dirModels[0].mmproj = path.join(dir, mmprojs[0].name);
    } else if (dirModels.length > 1 && mmprojs.length > 0) {
      for (const m of dirModels) {
        const stem = m.id.replace(/-(?:[QI]\d[^-]*|F16|BF16|F32)$/i, '').toLowerCase();
        const hit = stem.length >= 3 ? mmprojs.find((p) => p.name.toLowerCase().includes(stem)) : undefined;
        if (hit) m.mmproj = path.join(dir, hit.name);
      }
    }
    found.push(...dirModels);
  };
  for (const d of dirs) walk(d, 0);
  // the same file name in two folders: tell them apart by folder, then suffix if folders share a basename
  const seen = new Map<string, number>();
  for (const m of found) seen.set(m.id, (seen.get(m.id) ?? 0) + 1);
  const disambiguated = found.map((m) => (seen.get(m.id)! > 1 ? { ...m, id: `${path.basename(path.dirname(m.path))}/${m.id}` } : m));
  const used = new Set<string>();
  return disambiguated.map((m) => {
    let id = m.id;
    for (let n = 2; used.has(id); n++) id = `${m.id}-${n}`;
    used.add(id);
    return id === m.id ? m : { ...m, id };
  });
}

const iniValue = (v: unknown) => String(v).replace(/[\r\n]/g, ' ');
const section = (c: LoadConfig) => {
  const { extra, ...args } = c;
  return [...Object.entries(args).map(([k, v]) => `${k} = ${iniValue(v)}`), ...(extra ?? '').split('\n').map((l) => l.trim()).filter(Boolean)];
};

// The router's preset file: defaults for every model, then one section per local model file.
export function presetText(models = scanModels(), configs = loadConfigs(), s = settings()) {
  const { '*': base = {}, ...own } = configs;
  const lines = ['version = 1', '', '[*]', ...(s.device ? [`device = ${iniValue(s.device)}`] : []), ...section({ 'ctx-size': 8192, ...base }), ''];
  for (const m of models) {
    lines.push(`[${m.id}]`, `model = ${m.path.replaceAll('\\', '/')}`);
    if (m.mmproj) lines.push(`mmproj = ${m.mmproj.replaceAll('\\', '/')}`);
    lines.push(...section(own[m.id] ?? {}), '');
  }
  return lines.join('\n');
}

// ---------- the llama-server process ----------
const CANDIDATES = () => {
  const local = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  const winget = path.join(local, 'Microsoft', 'WinGet', 'Packages');
  const pkgs = existsSync(winget) ? readdirSync(winget).filter((d) => d.startsWith('ggml.llamacpp')).map((d) => path.join(winget, d, 'llama-server.exe')) : [];
  return [path.join(local, 'Microsoft', 'WinGet', 'Links', 'llama-server.exe'), ...pkgs];
};

// Builds put in this app's llama folder (bin/<any name>/llama-server.exe), newest first.
const EXE = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
function ownBuilds(): string[] {
  const bin = path.join(DIR, 'bin');
  if (!existsSync(bin)) return [];
  return readdirSync(bin)
    .map((d) => path.join(bin, d, EXE))
    .filter((p) => existsSync(p))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
}

export function findBinary(s = settings()): string | null {
  if (s.binary) return existsSync(s.binary) ? s.binary : null;
  const hit = [...ownBuilds(), ...CANDIDATES()].find((p) => existsSync(p));
  if (hit) return hit;
  try {
    return execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', ['llama-server'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim() || null;
  } catch {
    return null;
  }
}

interface Router {
  proc: ChildProcess;
  url: string; // http://127.0.0.1:port
  key: string;
}
// One llama-server in router mode. The chat models share one; the model picked for embeddings (rag/embed.ts) gets its
// own, so a search never unloads the chat model (models-max) and the two load settings stay apart.
interface Lane {
  preset: string;
  pidFile: string;
  text: () => string;
  max: () => number;
  router: Router | null;
  starting: Promise<Router> | null; // one start at a time, however many requests ask
  gen?: number; // raised by stop(): a start still waiting for /health when it was stopped kills what it started
}
const chat: Lane = { preset: PRESET, pidFile: path.join(DIR, 'router.pid'), text: () => presetText(), max: () => settings().modelsMax, router: null, starting: null };
const embedLane: Lane = { preset: path.join(DIR, 'embed.ini'), pidFile: path.join(DIR, 'embed.pid'), text: () => embedPreset(), max: () => 1, router: null, starting: null };
// The reranker (rag/rerank.ts) gets a third, set up like the embedding one but scoring passages against a question.
const rerankLane: Lane = {
  preset: path.join(DIR, 'rerank.ini'),
  pidFile: path.join(DIR, 'rerank.pid'),
  text: () => embedPreset(laneModel('rerank'), undefined, undefined, undefined, true),
  max: () => 1,
  router: null,
  starting: null,
};

// The GGUF picked in an app setting (rag/embed.ts writes 'embedding', rag/rerank.ts 'rerank'); null: none, or not a llama.cpp one.
function laneModel(key: string): string | null {
  try {
    const c = JSON.parse(appSetting(key) ?? 'null') as { providerId: string; model: string } | null;
    return c && get<{ kind: string }>('SELECT kind FROM providers WHERE id = ?', c.providerId)?.kind === 'llamacpp' ? c.model : null;
  } catch {
    return null;
  }
}
// Its own load settings apply; a passage of about 800 tokens must fit one batch, which embeddings cannot split.
// rank: a reranker, scoring a question and a passage together.
export function embedPreset(model = laneModel('embedding'), models = scanModels(), configs = loadConfigs(), s = settings(), rank = false) {
  const m = models.find((x) => x.id === model);
  const lines = ['version = 1', '', '[*]', ...(s.device ? [`device = ${iniValue(s.device)}`] : []), rank ? 'reranking = true' : 'embeddings = true', ...section({ 'ctx-size': 8192, 'batch-size': 2048, 'ubatch-size': 2048 }), ''];
  if (m) lines.push(`[${m.id}]`, `model = ${m.path.replaceAll('\\', '/')}`, ...section(configs[m.id] ?? {}), '');
  return lines.join('\n');
}

// A router left behind by a previous run of this app (killed hard) would keep its model in VRAM: stop it,
// but only if that PID is still a llama-server (or `name`).
export function killStale(pidFile: string, name = 'llama-server') {
  if (!existsSync(pidFile)) return;
  const pid = Number(readFileSync(pidFile, 'utf8'));
  try {
    if (Number.isInteger(pid) && pid > 0) {
      const out =
        process.platform === 'win32'
          ? execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true })
          : execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' });
      if (out.toLowerCase().includes(name)) process.kill(pid);
    }
  } catch {
    // already gone
  }
  rmSync(pidFile, { force: true });
}
const logTail: string[] = [];
const remember = (chunk: Buffer) => {
  logTail.push(...chunk.toString().split(/\r?\n/).filter(Boolean));
  logTail.splice(0, Math.max(0, logTail.length - 200));
};
export const recentLog = () => logTail.slice(-60);

export const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

// Starts a router if it is not running and waits until it answers.
function ensure(lane: Lane): Promise<Router> {
  if (lane.router && lane.router.proc.exitCode === null) return Promise.resolve(lane.router);
  lane.starting ??= start(lane).finally(() => (lane.starting = null));
  return lane.starting;
}
export const ensureRouter = () => ensure(chat);

async function start(lane: Lane): Promise<Router> {
  const bin = findBinary();
  if (!bin) throw new HttpError(400, 'llama-server not found. Install llama.cpp (winget install ggml.llamacpp) or set its path on the Models tab of the provider.');
  mkdirSync(DIR, { recursive: true });
  killStale(lane.pidFile);
  writeFileSync(lane.preset, lane.text());
  const port = await freePort();
  const key = randomBytes(24).toString('hex'); // the router allows any web origin; the key keeps other sites out
  const gen = lane.gen ?? 0;
  // the key goes in the environment, not the command line, which any program on the computer can list
  const proc = spawn(bin, ['--host', '127.0.0.1', '--port', String(port), '--models-preset', lane.preset, '--models-max', String(lane.max())], {
    cwd: DIR,
    windowsHide: true,
    env: { ...process.env, LLAMA_API_KEY: key },
  });
  let spawnError: Error | null = null;
  proc.on('error', (err) => (spawnError = err)); // a missing or blocked file: without a handler it would crash the app
  if (proc.pid) writeFileSync(lane.pidFile, String(proc.pid));
  proc.stdout?.on('data', remember);
  proc.stderr?.on('data', remember);
  proc.on('exit', () => {
    if (lane.router?.proc === proc) lane.router = null;
  });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (spawnError) throw new HttpError(502, `llama-server could not start: ${(spawnError as Error).message}`);
    if (proc.exitCode !== null || proc.signalCode !== null) throw new HttpError(502, `llama-server exited (${proc.exitCode ?? proc.signalCode}): ${logTail.slice(-3).join(' | ')}`);
    if ((lane.gen ?? 0) !== gen) {
      proc.kill();
      throw new HttpError(409, 'llama-server was stopped while it started');
    }
    const ok = await fetch(`${url}/health`, { headers: { Authorization: `Bearer ${key}` } }).then((r) => r.ok, () => false);
    if (ok && (lane.gen ?? 0) === gen) return (lane.router = { proc, url, key });
    await new Promise((r) => setTimeout(r, 200));
  }
  proc.kill();
  throw new HttpError(504, 'llama-server did not start in time (20s)');
}

function stop(lane: Lane) {
  lane.gen = (lane.gen ?? 0) + 1;
  lane.router?.proc.kill();
  lane.router = null;
  rmSync(lane.pidFile, { force: true });
}
export const stopRouter = () => stop(chat);
// After the embedding model or its load settings change: it starts again with them on next use.
export const stopEmbedRouter = () => stop(embedLane);
export const stopRerankRouter = () => stop(rerankLane);
process.on('exit', () => (stop(chat), stop(embedLane), stop(rerankLane)));

export const routerInfo = () => (chat.router && chat.router.proc.exitCode === null ? { running: true, url: chat.router.url, pid: chat.router.proc.pid } : { running: false });

// Calls the router's own API (model management); errors come back as HttpError with llama.cpp's message.
export async function routerApi<T>(p: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await ensureRouter();
  const res = await fetch(`${r.url}${p}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { Authorization: `Bearer ${r.key}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status, data?.error?.message ?? `llama-server returned ${res.status}`);
  return data as T;
}

// After model folders or load settings change: rewrite the presets and let the router re-read them.
// A loaded model whose settings changed is unloaded by the router and loads again with the new ones on next use.
export async function applyPresets() {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(PRESET, presetText());
  stopEmbedRouter();
  stopRerankRouter();
  if (routerInfo().running) await routerApi('/models?reload=1');
}

// GPUs llama.cpp can use, from `llama-server --list-devices`.
export function listDevices(): { id: string; name: string }[] {
  const bin = findBinary();
  if (!bin) return [];
  try {
    const out = execFileSync(bin, ['--list-devices'], { encoding: 'utf8', timeout: 15_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    return [...out.matchAll(/^\s*(\S+): (.+)$/gm)].map((m) => ({ id: m[1], name: m[2].trim() }));
  } catch (err) {
    const out = String((err as { stdout?: string }).stdout ?? '');
    return [...out.matchAll(/^\s*(\S+): (.+)$/gm)].map((m) => ({ id: m[1], name: m[2].trim() }));
  }
}

export const routerKey = async (lane = chat) => {
  const r = await ensure(lane);
  return { baseURL: `${r.url}/v1`, apiKey: r.key };
};
export const embedRouterKey = () => routerKey(embedLane);
export const rerankRouterKey = () => routerKey(rerankLane);

// Follows the router's event stream for one model while it loads: progress 0..100, then `loaded`.
// Returns a stop function (call it once tokens arrive or the request fails).
export function watchLoad(model: string, on: { progress: (pct: number) => void; loaded: () => void }): () => void {
  const ac = new AbortController();
  let last = -1;
  void (async () => {
    try {
      const r = await ensureRouter();
      const res = await fetch(`${r.url}/models/sse`, { headers: { Authorization: `Bearer ${r.key}` }, signal: ac.signal });
      if (!res.ok || !res.body) return;
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += value;
        const lines = buf.split('\n');
        buf = lines.pop()!;
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          let e: { model?: string; data?: { status?: string; progress?: { value?: number } } };
          try {
            e = JSON.parse(line.slice(5));
          } catch {
            continue; // one broken event: keep following
          }
          if (e.model !== model) continue;
          if (e.data?.status === 'loaded') return on.loaded();
          const v = e.data?.progress?.value;
          if (typeof v === 'number' && Math.round(v * 100) !== last) on.progress((last = Math.round(v * 100)));
        }
      }
    } catch {
      // stopped, or the router went away: the reply itself reports real errors
    } finally {
      ac.abort();
    }
  })();
  return () => ac.abort();
}
