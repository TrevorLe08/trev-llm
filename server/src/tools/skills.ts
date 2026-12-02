import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import YAML from 'yaml';
import { all, run, SKILLS_DIR } from '../core/db.ts';
import { HttpError } from '../core/http.ts';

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

function readMeta(dir: string) {
  const file = path.join(dir, 'SKILL.md');
  if (!existsSync(file)) return null;
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(file, 'utf8'))?.[1];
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
  return { text: text.length > MAX_READ ? `${text.slice(0, MAX_READ)}\n…[đã cắt, file dài ${text.length} ký tự]` : text, binary, size: buf.length };
}

export function readSkillFile(skill: Skill, rel?: string): string {
  const target = inside(skill.dir, rel || 'SKILL.md');
  if (statSync(target).isDirectory()) return `Thư mục ${rel}:\n${listTree(target, skill.dir).join('\n')}`;
  const { text, binary, size } = readSkillText(skill, rel || 'SKILL.md');
  if (binary) return `${rel} là file nhị phân (${size} byte), không đọc dạng chữ được.`;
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
      ? `Người dùng gọi skill ${names}. SKILL.md đầy đủ nằm ngay bên dưới: đọc hết rồi làm đúng các bước theo thứ tự, tuân thủ mọi quy tắc trong đó. ` +
        'File khác trong skill (references/…, template) đọc bằng skill_read khi SKILL.md bảo cần. ' +
        'Chat này không chạy được script của skill: hãy làm các phần còn lại và hướng dẫn người dùng chạy trong Agent hoặc đưa lệnh cụ thể. ' +
        'Nếu không có tool, hãy nói rõ người dùng cần làm gì.'
      : `Người dùng gọi skill ${names}. SKILL.md đầy đủ nằm ngay bên dưới: đọc hết rồi làm đúng các bước theo thứ tự, tuân thủ mọi quy tắc trong đó. ` +
        'File khác trong skill (references/…, template) đọc bằng skill_read khi SKILL.md bảo cần; script chạy bằng skill_run đúng như SKILL.md ghi, không tự đoán tham số, và kiểm tra kết quả trước khi báo xong. ' +
        'Nếu không có tool, hãy nói rõ người dùng cần chạy gì.';
  return [
    leadNote,
    ...[...used].map(([name, body]) => `<skill name="${name}">\n${body}\n</skill>`),
    rest || '(Người dùng chưa ghi thêm yêu cầu — hãy hỏi họ cần gì với skill này.)',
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
  if (!interp) return Promise.resolve({ ok: false, text: `Không biết cách chạy file ${script}. Hỗ trợ: ${Object.keys(INTERPRETERS).join(' ')}` });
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
  const env: NodeJS.ProcessEnv = { ...process.env, SKILL_DIR: skill.dir, PYTHONIOENCODING: 'utf-8' };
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
export function runProcess(cmd: string, args: string[], o: { cwd: string; env?: NodeJS.ProcessEnv; timeout: number; max: number; signal?: AbortSignal }): Promise<{ ok: boolean; text: string }> {
  if (o.signal?.aborted) return Promise.resolve({ ok: false, text: 'Stopped by the user before it ran' });
  return new Promise((resolve) => {
    let timedOut = false;
    let stopped = false; // set only when Stop really ended it, not when the abort came after it had finished
    // detached on macOS and Linux: its own process group, so Stop ends what it started too (a child holding the output
    // would keep it waiting). execFile passes it on to spawn, though its type does not list it.
    const opts = { cwd: o.cwd, env: o.env, maxBuffer: 10 * 1024 * 1024, windowsHide: true, detached: process.platform !== 'win32' };
    const child = execFile(cmd, args, opts, (err, stdout, stderr) => {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', stop);
      const code = err ? ((err as { code?: number | string }).code ?? 1) : 0;
      const why = stopped ? 'stopped by the user' : timedOut ? `timeout sau ${o.timeout / 1000}s` : code;
      const text = [`exit code: ${why}`, stdout && `stdout:\n${noAnsi(stdout)}`, stderr && `stderr:\n${noAnsi(stderr)}`].filter(Boolean).join('\n');
      resolve({ ok: !err, text: text.length > o.max ? `${text.slice(0, o.max / 2)}\n…[cut]…\n${text.slice(-o.max / 2)}` : text });
    });
    child.stdin?.end(); // a program that reads input gets end-of-file instead of waiting until the time limit
    const stop = () => {
      if (child.exitCode !== null || child.signalCode !== null) return; // already over: its pid may belong to another program now
      if (!timedOut) stopped = true;
      if (process.platform === 'win32' && child.pid) return void execFile('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true });
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {
        child.kill();
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, o.timeout);
    o.signal?.addEventListener('abort', stop, { once: true });
  });
}

const safeName = (s: string) => s.replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '').slice(0, 80) || 'skill';

const MAX_ZIP_FILES = 2000;
const MAX_ZIP_UNPACKED = 100 * 1024 * 1024;

export function installZip(buf: Uint8Array, zipName: string) {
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
  return installFiles(files, zipName.replace(/\.zip$/i, ''));
}

// Installs every skill (folder holding SKILL.md) found in files keyed by relative path ("my-skill/scripts/a.py"),
// coming from a .zip or an uploaded folder, into data/skills/<folder>. Returns the folder names.
export function installFiles(files: Record<string, Uint8Array>, fallbackName: string): string[] {
  const paths = Object.keys(files).filter((p) => !p.endsWith('/') && !p.startsWith('__MACOSX/'));
  if (paths.length > 2000) throw new HttpError(400, 'Too many files (max 2000)');
  // Outermost SKILL.md folders only; a SKILL.md nested inside another skill belongs to that skill.
  const roots = paths
    .filter((p) => /(^|\/)SKILL\.md$/.test(p))
    .map((p) => p.slice(0, -'SKILL.md'.length))
    .sort((a, b) => a.length - b.length)
    .filter((r, i, arr) => !arr.slice(0, i).some((o) => r.startsWith(o)));
  if (!roots.length) throw new HttpError(400, 'SKILL.md not found');
  // Plan every write first so a bad entry rejects the whole zip before anything touches disk.
  const plan = roots.map((prefix) => {
    const folder = safeName(prefix ? path.basename(prefix) : fallbackName);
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

export function removeSkill(dir: string) {
  const real = path.resolve(dir);
  if (path.dirname(real) !== SKILLS_DIR) throw new HttpError(400, 'Not a skill folder');
  rmSync(real, { recursive: true, force: true });
  run('DELETE FROM skill_disabled WHERE dir = ?', real);
  run('DELETE FROM skill_settings WHERE dir = ?', real);
}
