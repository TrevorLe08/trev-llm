import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import YAML from 'yaml';
import { all, run, SKILLS_DIR } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { killWinTreeAsync } from '../core/proc.ts';

// A skill is a folder with SKILL.md (YAML front matter: name, description) plus any scripts/, references/, assets/…
export type SkillScope = 'both' | 'agent' | 'chat';

export interface Skill {
  name: string;
  description: string;
  dir: string;
  enabled: boolean;
  scope: SkillScope;
  manual: boolean;
  hasScripts: boolean;
}

export const skillAllowedIn = (skill: Pick<Skill, 'enabled' | 'scope'>, mode: 'chat' | 'agent') =>
  skill.enabled && (skill.scope === 'both' || skill.scope === mode);

const MAX_READ = 100_000;
const MAX_OUTPUT = 30_000;
const RUN_TIMEOUT = 120_000;

function hasScriptsDir(dir: string): boolean {
  const scriptsDir = path.join(dir, 'scripts');
  if (!existsSync(scriptsDir)) return false;
  try {
    if (!statSync(scriptsDir).isDirectory()) return false;
    return listTree(scriptsDir).some((f) => !f.endsWith('/'));
  } catch {
    return false;
  }
}

function parseScope(meta: Record<string, unknown>): SkillScope | undefined {
  if (typeof meta.scope === 'string') {
    const s = meta.scope.trim().toLowerCase();
    if (s === 'all' || s === 'both') return 'both';
    if (s === 'agent' || s === 'chat') return s;
  }
  if (Array.isArray(meta.modes)) {
    const modes = new Set(meta.modes.map((m) => String(m).trim().toLowerCase()));
    const hasChat = modes.has('chat');
    const hasAgent = modes.has('agent');
    if (hasChat && hasAgent) return 'both';
    if (hasAgent) return 'agent';
    if (hasChat) return 'chat';
  }
  return undefined;
}

function parseManual(meta: Record<string, unknown>): boolean | undefined {
  if (typeof meta.manual === 'boolean') return meta.manual;
  if (typeof meta['disable-model-invocation'] === 'boolean') return meta['disable-model-invocation'];
  if (typeof meta.trigger === 'string') {
    const t = meta.trigger.trim().toLowerCase();
    if (t === 'manual') return true;
    if (t === 'auto') return false;
  }
  return undefined;
}

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---/;

function readMeta(dir: string) {
  const file = path.join(dir, 'SKILL.md');
  if (!existsSync(file)) return null;
  const fm = FRONT_MATTER.exec(readFileSync(file, 'utf8'))?.[1];
  let meta: Record<string, unknown> = {};
  try {
    meta = ((fm && YAML.parse(fm)) || {}) as Record<string, unknown>;
  } catch {
    // broken front matter: fall back to the folder name
  }
  const hasScripts = hasScriptsDir(dir);
  const defaultScope = parseScope(meta) ?? (hasScripts ? 'agent' : 'both');
  const defaultManual = parseManual(meta) ?? false;
  return {
    name: String(meta.name ?? path.basename(dir)),
    description: String(meta.description ?? '').trim(),
    hasScripts,
    defaultScope,
    defaultManual,
  };
}

// Every skill lives in its own folder under data/skills (installed from a .zip or an uploaded folder).
export function scanSkills(): Skill[] {
  const disabled = new Set(all<{ dir: string }>('SELECT dir FROM skill_disabled').map((r) => r.dir));
  const settings = new Map(
    all<{ dir: string; scope: SkillScope | null; manual: number | null }>('SELECT dir, scope, manual FROM skill_settings').map((r) => [r.dir, r]),
  );
  const seen = new Set<string>();
  const out: Skill[] = [];
  for (const d of readdirSync(SKILLS_DIR, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const dir = path.join(SKILLS_DIR, d.name);
    const meta = readMeta(dir);
    if (!meta) continue;
    // The model addresses skills by name, so names must be unique.
    let name = meta.name;
    for (let i = 2; seen.has(name); i++) name = `${meta.name}-${i}`;
    seen.add(name);
    const override = settings.get(dir);
    out.push({
      name,
      description: meta.description,
      dir,
      enabled: !disabled.has(dir),
      scope: override?.scope ?? meta.defaultScope,
      manual: override?.manual != null ? !!override.manual : meta.defaultManual,
      hasScripts: meta.hasScripts,
    });
  }
  return out;
}

// Resolves `rel` inside the skill folder and refuses anything that escapes it (../, absolute paths, symlinks out).
function inside(dir: string, rel = '.') {
  const base = realpathSync(dir);
  const target = path.resolve(base, rel);
  // outside first: a 404 for a path outside would tell what exists elsewhere on the computer
  if (target !== base && !target.startsWith(base + path.sep)) throw new HttpError(400, `Path is outside the skill: ${rel}`);
  if (!existsSync(target)) throw new HttpError(404, `No such file: ${rel}`);
  const real = realpathSync(target);
  if (real !== base && !real.startsWith(base + path.sep)) throw new HttpError(400, `Path is outside the skill: ${rel}`);
  return real;
}

function listTree(dir: string, base = dir, depth = 0, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (out.length >= 300) break;
    const p = path.join(dir, e.name);
    out.push(path.relative(base, p).replaceAll('\\', '/') + (e.isDirectory() ? '/' : ''));
    if (e.isDirectory() && depth < 4 && !['node_modules', '.git', '__pycache__'].includes(e.name)) listTree(p, base, depth + 1, out);
  }
  return out;
}

export const listSkillFiles = (skill: Skill) => listTree(skill.dir);

// Things that make a skill hard for the AI to pick or follow, shown on the Skills page.
export interface SkillIssue {
  level: 'error' | 'warn' | 'info';
  text: string;
}

const WHEN = /\b(use (it |this )?(when|for|to|if)|when (the )?(user|you|asked)|whenever|trigger)|dùng (khi|cho|để)|sử dụng khi|khi (người dùng|user|cần|muốn)/i;
const MENTION = /(?:^|[\s`'"(\[])((?:scripts|references|assets|templates)\/[\w./-]*\w)/g;

export function checkSkill(skill: Skill): SkillIssue[] {
  const issues: SkillIssue[] = [];
  const add = (level: SkillIssue['level'], text: string) => issues.push({ level, text });
  const d = skill.description;
  if (!d) add('error', 'No description: the AI only sees the name, so it will rarely pick this skill. Add `description` to the front matter.');
  else {
    if (d.length < 40) add('warn', `The description is very short (${d.length} characters): say what the skill does and when to use it.`);
    else if (!skill.manual && !WHEN.test(d)) add('warn', 'The description does not say when to use the skill (e.g. "Use when the user asks for …"). The AI decides from this line alone.');
    if (d.length > 1024) add('warn', 'The description is over 1024 characters; it is sent with every message, so keep it to one or two sentences.');
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(skill.name)) add('warn', `The name "${skill.name}" has spaces, capitals or symbols, which makes /${skill.name} awkward to type. Use lowercase-with-dashes.`);

  const body = readFileSync(path.join(skill.dir, 'SKILL.md'), 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  if (!body.trim()) add('error', 'SKILL.md has no instructions after the front matter.');
  const lines = body.split('\n').length;
  if (lines > 500) add('warn', `SKILL.md is long (${lines} lines), and small models lose track. Keep the steps in SKILL.md and move details into references/.`);

  const files = listTree(skill.dir).filter((f) => !f.endsWith('/'));
  const mentioned = new Set([...body.matchAll(MENTION)].map((m) => m[1]));
  for (const m of mentioned)
    if (!files.some((f) => f === m || f.startsWith(`${m}/`))) add('error', `SKILL.md mentions ${m}, which is not in the skill folder.`);
  const unused = files.filter((f) => /^(scripts|references)\//.test(f) && !body.includes(f) && !body.includes(path.posix.basename(f)));
  if (unused.length)
    add('info', `Never mentioned in SKILL.md, so the AI won't know when to use ${unused.length === 1 ? 'it' : 'them'}: ${unused.slice(0, 5).join(', ')}${unused.length > 5 ? ` and ${unused.length - 5} more` : ''}.`);
  for (const f of files.filter((f) => f.startsWith('scripts/') && /\.\w+$/.test(f)))
    if (/\.(py|js|mjs|cjs|ts|ps1|sh|bat|cmd|rb|pl|php|lua|go|rs|java|exe)$/i.test(f) && !INTERPRETERS[path.extname(f).toLowerCase()])
      add('warn', `${f} can't be run here (supported: ${Object.keys(INTERPRETERS).join(' ')}).`);
  return issues;
}

// One file's text, for the skill viewer and skill_read. Binary files (images, fonts…) are reported, not dumped.
export function readSkillText(skill: Skill, rel: string): { text: string; binary: boolean; size: number } {
  const target = inside(skill.dir, rel);
  if (statSync(target).isDirectory()) throw new HttpError(400, `${rel} is a folder`);
  const buf = readFileSync(target);
  const binary = buf.subarray(0, 8000).includes(0);
  const text = binary ? '' : buf.toString('utf8');
  return { text: text.length > MAX_READ ? `${text.slice(0, MAX_READ)}\n…[cut: the file is ${text.length} characters long]` : text, binary, size: buf.length };
}

export function readSkillFile(skill: Skill, rel?: string): string {
  const target = inside(skill.dir, rel || 'SKILL.md');
  if (statSync(target).isDirectory()) return `Folder ${rel}:\n${listTree(target, skill.dir).join('\n')}`;
  const { text, binary, size } = readSkillText(skill, rel || 'SKILL.md');
  if (binary) return `${rel} is a binary file (${size} bytes): it cannot be read as text.`;
  const head = rel && rel !== 'SKILL.md' ? '' : `Skill folder files:\n${listTree(skill.dir).join('\n')}\n\n--- SKILL.md ---\n`;
  return head + text;
}

// "/skill-name rest of message" (picked from the slash menu) -> the skill's SKILL.md inlined ahead of the request,
// so the model follows it even if it would not have called skill_read itself. Unknown names stay plain text.
// "/name" of an enabled skill, anywhere in the message as a word of its own (start or after whitespace, so paths and
// URLs never match). Each named skill is inlined once; a leading "/name" is taken off the request text.
export const SKILL_TOKEN = /(?<=^|\s)\/(\S+)/g;

export function expandSkillCommand(text: string, skills: Skill[], opts?: { mode?: 'chat' | 'agent' }): string {
  const used = new Map<string, string>();
  for (const [, name] of text.matchAll(SKILL_TOKEN)) {
    const skill = skills.find((s) => (opts?.mode ? skillAllowedIn(s, opts.mode) : s.enabled) && s.name === name);
    if (!skill || used.has(name)) continue;
    try {
      used.set(name, readSkillFile(skill));
    } catch {
      // unreadable skill: leave its "/name" as plain text
    }
  }
  if (!used.size) return text;
  const lead = /^\/(\S+)[ \t]*\n?/.exec(text);
  const rest = (lead && used.has(lead[1]) ? text.slice(lead[0].length) : text).trim();
  const names = [...used.keys()].map((n) => `"${n}"`).join(', ');
  const leadNote =
    opts?.mode === 'chat'
      ? `The user called the skill ${names}. Its whole SKILL.md is below: read all of it, then do its steps in order and keep every rule in it. ` +
        'Read the skill\'s other files (references/…, templates) with skill_read when SKILL.md says to. ' +
        'This chat cannot run the skill\'s scripts: do the other parts, and tell the user to run them in the Agent, or give them the exact command. ' +
        'Without tools, say plainly what the user needs to do.'
      : `The user called the skill ${names}. Its whole SKILL.md is below: read all of it, then do its steps in order and keep every rule in it. ` +
        'Read the skill\'s other files (references/…, templates) with skill_read when SKILL.md says to; run its scripts with skill_run exactly as SKILL.md writes them, without guessing arguments, and check the result before you say it is done. ' +
        'Without tools, say plainly what the user needs to run.';
  return [
    leadNote,
    ...[...used].map(([name, body]) => `<skill name="${name}">\n${body}\n</skill>`),
    rest || '(The user wrote nothing else: ask what they want done with this skill.)',
  ].join('\n\n');
}

const INTERPRETERS: Record<string, (file: string) => [string, string[]]> = {
  '.py': (f) => [process.platform === 'win32' ? 'python' : 'python3', [f]], // Ubuntu and macOS ship python3 only
  '.js': (f) => [process.execPath, [f]],
  '.mjs': (f) => [process.execPath, [f]],
  '.cjs': (f) => [process.execPath, [f]],
  '.ts': (f) => [process.execPath, [f]],
  '.ps1': (f) => ['powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f]],
  '.sh': (f) => ['bash', [f]],
  '.bat': (f) => ['cmd', ['/c', f]],
  '.cmd': (f) => ['cmd', ['/c', f]],
};

// Runs a script from the skill folder (cwd = the skill folder by default, or the primary workspace folder). Only called after the user approved it.
export function runSkillScript(
  skill: Pick<Skill, 'dir'>,
  script: string,
  args: string[] = [],
  signal?: AbortSignal,
  opts?: { workspaceDirs?: string[]; cwd?: 'skill' | 'workspace' },
): Promise<{ ok: boolean; text: string }> {
  const file = inside(skill.dir, script);
  const ext = path.extname(file).toLowerCase();
  const interp = INTERPRETERS[ext];
  if (!interp) return Promise.resolve({ ok: false, text: `No way to run ${script} is known. Supported: ${Object.keys(INTERPRETERS).join(' ')}` });
  if ((ext === '.bat' || ext === '.cmd') && args.some((a) => /[&|<>^%\r\n"`!]/.test(a))) {
    return Promise.resolve({ ok: false, text: 'Refused: .bat/.cmd skill arguments cannot contain shell metacharacters (& | < > ^ % " ` !)' });
  }
  let cwd = skill.dir;
  if (opts?.cwd === 'workspace') {
    if (!opts.workspaceDirs?.length) {
      return Promise.resolve({ ok: false, text: 'This run has no working folder, so cwd="workspace" cannot be used. Omit cwd or use "skill".' });
    }
    cwd = opts.workspaceDirs[0];
  }
  const env: NodeJS.ProcessEnv = { ...withoutSecrets(process.env), SKILL_DIR: skill.dir, PYTHONIOENCODING: 'utf-8' };
  if (opts?.workspaceDirs?.length) {
    env.WORKSPACE_DIR = opts.workspaceDirs[0];
    env.WORKSPACE_DIRS = opts.workspaceDirs.join(path.delimiter);
  }
  const [cmd, base] = interp(file);
  return runProcess(cmd, [...base, ...args], { cwd, env, timeout: RUN_TIMEOUT, max: MAX_OUTPUT, signal });
}

// Terminal colour and cursor codes ("ESC[36m"): a page and a model only see them as junk characters.
// eslint-disable-next-line no-control-regex
export const noAnsi = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][0-9A-Za-z]/g, '');

// Runs a program and gives back its exit code and output (the start and the end when longer than `max`). Stop
// (`signal`) or the time limit ends it with every process it started: cmd and powershell run theirs as grandchildren,
// which killing the child alone leaves running.
// `slow`: at the time limit, hand the still running program and what it printed so far to this (agent/background.ts
// adoptBackground) instead of ending it; the result is then its text. When it throws, the program is ended as before.
// `hard`: the time limit ends it all the same, and only `mover` hands it on. `mover` gets the function that moves it now
// (the user's Run in background); that gives '' or why it could not, and the program then runs on as it was.
// shortcut: execFile still holds the output, so a moved program that prints over 10 MB is ended; spawn it if that bites
// The server's environment without the variables named like keys, tokens or passwords, for what a model runs (agent
// commands, skill scripts): their output goes to the model, a cloud one too, and `env` or a debug print would show
// them. A project that needs one reads it from its own .env file. The app's own programs (llama-server, the file
// picker) still get the whole environment.
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|COOKIE|SESSION_?ID/i;
export const withoutSecrets = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([k]) => !SECRET_NAME.test(k)));

export function runProcess(
  cmd: string,
  args: string[],
  o: { cwd: string; env?: NodeJS.ProcessEnv; timeout: number; max: number; signal?: AbortSignal; slow?: (child: ChildProcess, soFar: string, asked: boolean) => string; hard?: boolean; mover?: (move: () => string) => void },
): Promise<{ ok: boolean; text: string; moved?: boolean }> {
  if (o.signal?.aborted) return Promise.resolve({ ok: false, text: 'Stopped by the user before it ran' });
  return new Promise((resolve) => {
    const MAX_BUF = 10 * 1024 * 1024;
    let timedOut = false;
    let stopped = false; // set only when Stop really ended it, not when the abort came after it had finished
    let moved = false;
    let settled = false;
    let stdout = '';
    let stderr = '';
    let soFar = '';
    let refused = ''; // why it could not move to the background
    // detached on macOS and Linux: its own process group, so Stop ends what it started too (a child holding the output
    // would keep it waiting).
    const child = spawn(cmd, args, {
      cwd: o.cwd,
      env: o.env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const appendCap = (cur: string, chunk: string) => (cur.length >= MAX_BUF ? cur : (cur + chunk).slice(0, MAX_BUF));
    const onOut = (d: string | Buffer) => {
      if (moved) return;
      const s = typeof d === 'string' ? d : d.toString('utf8');
      stdout = appendCap(stdout, s);
      if (o.slow) soFar = (soFar + s).slice(-o.max);
    };
    const onErr = (d: string | Buffer) => {
      if (moved) return;
      const s = typeof d === 'string' ? d : d.toString('utf8');
      stderr = appendCap(stderr, s);
      if (o.slow) soFar = (soFar + s).slice(-o.max);
    };
    child.stdout?.on('data', onOut);
    child.stderr?.on('data', onErr);
    const stop = () => {
      if (moved || child.exitCode !== null || child.signalCode !== null) return; // already over or moved: its pid may belong to another program now
      if (!timedOut) stopped = true;
      if (process.platform === 'win32' && child.pid) {
        return void killWinTreeAsync(child.pid, () => {
          if (child.exitCode === null && child.signalCode === null) {
            try {
              child.kill();
            } catch {}
          }
        });
      }
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {
        child.kill();
      }
    };
    const finish = (ok: boolean, why: string | number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', stop);
      const text = [`exit code: ${why}`, refused && `(not moved to the background: ${refused})`, stdout && `stdout:\n${noAnsi(stdout)}`, stderr && `stderr:\n${noAnsi(stderr)}`].filter(Boolean).join('\n');
      resolve({ ok, text: text.length > o.max ? `${text.slice(0, o.max / 2)}\n…[cut]…\n${text.slice(-o.max / 2)}` : text });
    };
    child.on('error', (err) => {
      const code = (err as { code?: number | string }).code ?? 1;
      if (!stderr) stderr = err.message;
      finish(false, stopped ? 'stopped by the user' : timedOut ? `timeout sau ${o.timeout / 1000}s` : code);
    });
    child.on('close', (code, sig) => {
      const ok = !stopped && !timedOut && code === 0;
      const why = stopped ? 'stopped by the user' : timedOut ? `timeout sau ${o.timeout / 1000}s` : (code ?? sig ?? 1);
      finish(ok, why);
    });
    const move = (asked: boolean) => {
      if (settled || child.exitCode !== null || child.signalCode !== null) return 'It has already ended';
      try {
        const msg = o.slow!(child, noAnsi(soFar), asked);
        moved = true;
        settled = true;
        clearTimeout(timer);
        o.signal?.removeEventListener('abort', stop);
        child.stdout?.off('data', onOut);
        child.stderr?.off('data', onErr);
        resolve({ ok: true, text: msg, moved: true }); // its later end is the job's
        return '';
      } catch (err) {
        return (err as Error).message;
      }
    };
    const timer = setTimeout(() => {
      if (o.slow && !o.hard) {
        refused = move(false);
        if (!refused) return;
      }
      timedOut = true;
      stop();
    }, o.timeout);
    if (o.slow) o.mover?.(() => move(true));
    o.signal?.addEventListener('abort', stop, { once: true });
  });
}

const safeName = (s: string) => s.replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '').slice(0, 80) || 'skill';

const MAX_ZIP_FILES = 2000;
const MAX_ZIP_UNPACKED = 100 * 1024 * 1024;

export function installZip(buf: Uint8Array, zipName: string, into?: string) {
  let count = 0;
  let seenBytes = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(buf, {
      filter: (f) => {
        if (++count > MAX_ZIP_FILES) throw new HttpError(400, `Too many files (max ${MAX_ZIP_FILES})`);
        seenBytes += f.originalSize;
        if (seenBytes > MAX_ZIP_UNPACKED) throw new HttpError(413, 'The zip is larger than 100 MB once unpacked');
        return true;
      },
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'Invalid or corrupted .zip file');
  }
  let actualBytes = 0;
  for (const data of Object.values(files)) {
    actualBytes += data.byteLength;
    if (actualBytes > MAX_ZIP_UNPACKED) throw new HttpError(413, 'The zip is larger than 100 MB once unpacked');
  }
  return installFiles(files, zipName.replace(/\.zip$/i, ''), into);
}

// Installs every skill (folder holding SKILL.md) found in files keyed by relative path ("my-skill/scripts/a.py"),
// coming from a .zip or an uploaded folder, into data/skills/<folder>. Returns the folder names. `into`: the folder of an
// installed skill the upload replaces (Replace in the skill's menu), whatever the upload's own folder is called.
export function installFiles(files: Record<string, Uint8Array>, fallbackName: string, into?: string): string[] {
  const paths = Object.keys(files).filter((p) => !p.endsWith('/') && !p.startsWith('__MACOSX/'));
  if (paths.length > 2000) throw new HttpError(400, 'Too many files (max 2000)');
  // Outermost SKILL.md folders only; a SKILL.md nested inside another skill belongs to that skill.
  const roots = paths
    .filter((p) => /(^|\/)SKILL\.md$/.test(p))
    .map((p) => p.slice(0, -'SKILL.md'.length))
    .sort((a, b) => a.length - b.length)
    .filter((r, i, arr) => !arr.slice(0, i).some((o) => r.startsWith(o)));
  if (!roots.length) throw new HttpError(400, 'SKILL.md not found');
  if (into !== undefined && roots.length !== 1) throw new HttpError(400, `Replace takes one skill, and this upload holds ${roots.length}`);
  // Plan every write first so a bad entry rejects the whole zip before anything touches disk.
  const plan = roots.map((prefix) => {
    const folder = into ?? safeName(prefix ? path.basename(prefix) : fallbackName);
    const dest = path.join(SKILLS_DIR, folder);
    const writes = paths
      .filter((x) => x.startsWith(prefix))
      .map((p) => {
        const out = path.resolve(dest, p.slice(prefix.length));
        if (!out.startsWith(dest + path.sep)) throw new HttpError(400, `Invalid path: ${p}`); // zip-slip
        return [out, files[p]] as const;
      });
    return { folder, dest, writes };
  });
  // Windows and macOS file names ignore case: "Skill" and "skill" are one folder there
  const same = (a: string, b: string) => (process.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase());
  const twice = plan.find((p, i) => plan.findIndex((q) => same(q.dest, p.dest)) !== i);
  if (twice) throw new HttpError(400, `Two skills in this upload would both go in the folder "${twice.folder}": rename one`);
  for (const { dest, writes } of plan) {
    rmSync(dest, { recursive: true, force: true });
    for (const [out, data] of writes) {
      mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(out, data);
    }
  }
  return plan.map((p) => p.folder);
}

const MAX_EDIT = 1024 * 1024;

// A text file of the skill saved from the app's editor (files already there only) or by the Agent's skill_write
// (`create`: a new file too, its folders made). Never over a binary file.
export function writeSkillFile(skill: Pick<Skill, 'dir'>, rel: string, text: string, create = false) {
  if (Buffer.byteLength(text) > MAX_EDIT) throw new HttpError(413, 'The file is larger than 1 MB');
  const base = realpathSync(skill.dir);
  const fresh = path.resolve(base, rel);
  if (create && !existsSync(fresh)) {
    if (!fresh.startsWith(base + path.sep)) throw new HttpError(400, `Path is outside the skill: ${rel}`);
    mkdirSync(path.dirname(fresh), { recursive: true });
    // a folder on the way that links out of the skill
    if (!(realpathSync(path.dirname(fresh)) + path.sep).startsWith(base + path.sep)) throw new HttpError(400, `Path is outside the skill: ${rel}`);
    return writeFileSync(fresh, text);
  }
  const target = inside(skill.dir, rel);
  if (statSync(target).isDirectory()) throw new HttpError(400, `${rel} is a folder`);
  if (readFileSync(target).subarray(0, 8000).includes(0)) throw new HttpError(400, `${rel} is not a text file`);
  writeFileSync(target, text);
}

// SKILL.md from its front matter and instructions, as the form and the Agent's skill_create write it.
export const skillMd = (meta: Record<string, unknown>, instructions: string) => `---\n${YAML.stringify(meta)}---\n\n${instructions.trim()}\n`;

const FORM_NAME = /^[^\s/\\]{1,64}$/; // typed after "/": no spaces or slashes

// A skill saved from the app's form: SKILL.md from its fields (an edit keeps the other front matter keys: scope,
// manual…), files added, keyed by their path in the skill, and files removed. `dir`: the skill edited; none makes a
// new one, in a folder named after it, never over one already there. Every path is checked before anything is written.
export function saveSkillForm(f: { name: string; description: string; instructions: string; files: Record<string, Uint8Array>; remove: string[] }, dir?: string): string {
  const name = f.name.trim();
  if (!FORM_NAME.test(name)) throw new HttpError(400, 'The name must be one word of up to 64 characters, with dashes instead of spaces (e.g. meeting-notes)');
  if (!f.instructions.trim()) throw new HttpError(400, 'Write the instructions: what the AI should do with this skill');
  const dest = dir ?? path.join(SKILLS_DIR, safeName(name));
  if (!dir && existsSync(dest)) throw new HttpError(409, `A skill folder "${path.basename(dest)}" already exists: pick another name`);
  const writes = Object.entries(f.files).map(([rel, data]) => {
    const clean = rel.replaceAll('\\', '/').replace(/^\.?\//, '');
    const out = path.resolve(dest, clean);
    if (!out.startsWith(dest + path.sep) || clean.toLowerCase() === 'skill.md') throw new HttpError(400, `Invalid file path: ${rel}`);
    return [out, data] as const;
  });
  const removes = dir ? f.remove.filter((r) => r.replaceAll('\\', '/').toLowerCase() !== 'skill.md').map((r) => inside(dest, r)) : [];
  let meta: Record<string, unknown> = {};
  if (dir) {
    try {
      meta = (YAML.parse(FRONT_MATTER.exec(readFileSync(path.join(dir, 'SKILL.md'), 'utf8'))?.[1] ?? '') as Record<string, unknown> | null) ?? {};
    } catch {
      // broken front matter: written anew from the form
    }
  }
  for (const r of removes) rmSync(r, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  const realDest = realpathSync(dest);
  for (const [out, data] of writes) {
    mkdirSync(path.dirname(out), { recursive: true });
    const realParent = realpathSync(path.dirname(out));
    if (realParent !== realDest && !realParent.startsWith(realDest + path.sep)) throw new HttpError(400, `Invalid file path: ${path.relative(dest, out)}`);
    if (existsSync(out)) {
      const realOut = realpathSync(out);
      if (realOut !== realDest && !realOut.startsWith(realDest + path.sep)) throw new HttpError(400, `Invalid file path: ${path.relative(dest, out)}`);
    }
    writeFileSync(out, data);
  }
  writeFileSync(path.join(dest, 'SKILL.md'), skillMd({ ...meta, name, description: f.description.trim() }, f.instructions));
  return dest;
}

// The whole skill folder as a .zip whose top folder is the skill's, as an upload expects it.
export function zipSkill(skill: Pick<Skill, 'dir'>): Uint8Array {
  const top = path.basename(skill.dir);
  const files: Record<string, Uint8Array> = {};
  for (const rel of readdirSync(skill.dir, { recursive: true }) as string[]) {
    const full = path.join(skill.dir, rel);
    if (/(^|[\\/])(node_modules|\.git|__pycache__|\.venv)([\\/]|$)/.test(rel) || !statSync(full).isFile()) continue;
    files[`${top}/${rel.replaceAll('\\', '/')}`] = readFileSync(full);
  }
  return zipSync(files);
}

// The skills that come with the app (tools/builtin-skills). Each goes into data/skills once, on the first start that
// sees it; one the user deletes is not put back, and the Skills page offers it under Suggested to add again.
export const BUILTIN_DIR = path.join(import.meta.dirname, 'builtin-skills');
const OFFERED = () => path.join(SKILLS_DIR, '.builtin-offered.json'); // the built-in folders already put in once

export const builtinSkills = () =>
  readdirSync(BUILTIN_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => {
      const meta = readMeta(path.join(BUILTIN_DIR, d.name));
      return meta ? [{ folder: d.name, name: meta.name, description: meta.description }] : [];
    });

// The built-in skills not in data/skills now (never put in, or deleted since).
export const suggestedSkills = () => builtinSkills().filter((b) => !existsSync(path.join(SKILLS_DIR, b.folder)));

export function addBuiltinSkill(folder: string) {
  if (!builtinSkills().some((b) => b.folder === folder)) throw new HttpError(404, `No built-in skill "${folder}"`);
  const dest = path.join(SKILLS_DIR, folder);
  if (existsSync(dest)) throw new HttpError(409, `A skill folder "${folder}" is already installed`);
  cpSync(path.join(BUILTIN_DIR, folder), dest, { recursive: true });
}

// The built-in skills put in on start; the others are only listed under Suggested, to add with +.
const SEEDED = ['trev-search-lite'];

// At start: put in each seeded skill not offered before, unless a folder of that name is already there (the user's own).
export function seedBuiltinSkills() {
  let offered: string[] = [];
  try {
    offered = JSON.parse(readFileSync(OFFERED(), 'utf8'));
  } catch {
    // first start with built-in skills
  }
  const fresh = builtinSkills().filter((b) => SEEDED.includes(b.folder) && !offered.includes(b.folder));
  if (!fresh.length) return;
  for (const b of fresh) if (!existsSync(path.join(SKILLS_DIR, b.folder))) cpSync(path.join(BUILTIN_DIR, b.folder), path.join(SKILLS_DIR, b.folder), { recursive: true });
  writeFileSync(OFFERED(), JSON.stringify([...offered, ...fresh.map((b) => b.folder)]));
}

export function removeSkill(dir: string) {
  const real = path.resolve(dir);
  const same = process.platform === 'win32' ? path.dirname(real).toLowerCase() !== SKILLS_DIR.toLowerCase() : path.dirname(real) !== SKILLS_DIR;
  if (same) throw new HttpError(400, 'Not a skill folder');
  rmSync(real, { recursive: true, force: true });
  run('DELETE FROM skill_disabled WHERE dir = ?', real);
  run('DELETE FROM skill_settings WHERE dir = ?', real);
}
