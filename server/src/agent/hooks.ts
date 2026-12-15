import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { get, run } from '../core/db.ts';
import { runProcess } from '../tools/skills.ts';
import { RUN_ENV, shell } from './tools.ts';

const HOOKS_REL = path.join('.trev', 'hooks.json');
const MAX_HOOKS_BYTES = 64 * 1024;
const MAX_HOOK_OUT = 3000;
const MUTATING_TOOLS = new Set(['ws_write', 'ws_edit', 'ws_delete', 'ws_move', 'run_command']);

const PreToolRule = z.object({
  tools: z.array(z.string().min(1).max(60)).min(1).max(30).optional(),
  pathPattern: z.string().min(1).max(300).optional(),
  commandPattern: z.string().min(1).max(300).optional(),
  action: z.enum(['block']).optional(),
  message: z.string().max(500).optional(),
  command: z.string().trim().min(1).max(1000).optional(),
  timeout_s: z.number().min(1).max(120).optional(),
});

const PostToolRule = z.object({
  tools: z.array(z.string().min(1).max(60)).min(1).max(30).optional(),
  pathPattern: z.string().min(1).max(300).optional(),
  command: z.string().trim().min(1).max(1000),
  timeout_s: z.number().min(1).max(120).optional(),
});

const PreFinishRule = z.object({
  command: z.string().trim().min(1).max(1000),
  whenChanged: z.string().min(1).max(300).optional(),
  timeout_s: z.number().min(1).max(120).optional(),
});

export const ProjectHooksConfig = z.object({
  preToolUse: z.array(PreToolRule).max(30).default([]),
  postToolUse: z.array(PostToolRule).max(20).default([]),
  preFinish: z.array(PreFinishRule).max(10).default([]),
});
export type ProjectHooksConfig = z.infer<typeof ProjectHooksConfig>;

export interface HookStatusItem {
  dir: string;
  file: string;
  hash: string;
  trusted: boolean;
  hasCommands: boolean;
  commands: string[];
  declarativeCount: number;
  error?: string;
}

const normalizeKey = (dir: string) => {
  const resolved = path.resolve(dir);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};

const trustKey = (dir: string) => `hook_trust:${normalizeKey(dir)}`;

const uniqueDirs = (dirs: string[]) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const d of dirs) {
    if (!d) continue;
    const k = normalizeKey(d);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(path.resolve(d));
  }
  return out;
};

type LoadedHooks = { dir: string; hash: string; config: ProjectHooksConfig | null; error?: string };

function loadHooks(dir: string): LoadedHooks | null {
  const file = path.join(dir, HOOKS_REL);
  if (!existsSync(file)) return null;
  let st;
  try {
    st = statSync(file);
  } catch (err) {
    return { dir, hash: '', config: null, error: (err as Error).message };
  }
  if (!st.isFile()) return null;
  if (st.size > MAX_HOOKS_BYTES) {
    return { dir, hash: '', config: null, error: '.trev/hooks.json exceeds 64 KB limit' };
  }
  let raw: Buffer;
  try {
    raw = readFileSync(file);
  } catch (err) {
    return { dir, hash: '', config: null, error: (err as Error).message };
  }
  const hash = createHash('sha256').update(raw).digest('hex');
  try {
    const json = JSON.parse(raw.toString('utf8')) as unknown;
    const parsed = ProjectHooksConfig.safeParse(json);
    if (!parsed.success) {
      return { dir, hash, config: null, error: parsed.error.issues[0]?.message ?? 'Invalid .trev/hooks.json schema' };
    }
    return { dir, hash, config: parsed.data };
  } catch (err) {
    return { dir, hash, config: null, error: `Invalid JSON: ${(err as Error).message}` };
  }
}

export function isHookTrusted(dir: string, hash: string): boolean {
  if (!hash) return false;
  const row = get<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', trustKey(dir));
  return row?.value === hash;
}

export function setHookTrust(dir: string, hash: string, trusted: boolean) {
  const k = trustKey(dir);
  if (!trusted) {
    run('DELETE FROM app_settings WHERE key = ?', k);
    return;
  }
  run(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    k,
    hash,
  );
}

export function hookStatus(dirs: string[]): HookStatusItem[] {
  const out: HookStatusItem[] = [];
  for (const dir of uniqueDirs(dirs)) {
    const loaded = loadHooks(dir);
    if (!loaded) continue;
    if (!loaded.config) {
      out.push({
        dir,
        file: '.trev/hooks.json',
        hash: loaded.hash,
        trusted: false,
        hasCommands: false,
        commands: [],
        declarativeCount: 0,
        error: loaded.error,
      });
      continue;
    }
    const cmds = [
      ...loaded.config.preToolUse.flatMap((r) => (r.command ? [r.command] : [])),
      ...loaded.config.postToolUse.map((r) => r.command),
      ...loaded.config.preFinish.map((r) => r.command),
    ];
    const declarativeCount = loaded.config.preToolUse.filter((r) => r.action === 'block' || !r.command).length;
    out.push({
      dir,
      file: '.trev/hooks.json',
      hash: loaded.hash,
      trusted: isHookTrusted(dir, loaded.hash),
      hasCommands: cmds.length > 0,
      commands: cmds,
      declarativeCount,
    });
  }
  return out;
}

function matchesPattern(pattern: string | undefined, value: string): boolean {
  if (!pattern) return true;
  if (!value) return false;
  try {
    return new RegExp(pattern, 'i').test(value);
  } catch {
    return false;
  }
}

function parseCallArgs(rawArgs: string): Record<string, unknown> {
  try {
    const v = JSON.parse(rawArgs || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function targetPathsForRoot(rootDir: string, allDirs: string[], a: Record<string, unknown>): string[] {
  const fields = [a.path, a.from, a.to].filter((v): v is string => typeof v === 'string' && !!v.trim());
  const rootName = path.basename(rootDir);
  const multi = allDirs.length > 1;
  const out: string[] = [];
  for (const raw of fields) {
    const norm = raw.trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
    if (path.isAbsolute(raw.trim())) {
      const r = path.relative(rootDir, raw.trim()).replace(/\\/g, '/');
      if (!r.startsWith('..') && !path.isAbsolute(r)) out.push(r);
      continue;
    }
    if (multi) {
      const seg = norm.split('/')[0] ?? '';
      if (seg === rootName || (process.platform === 'win32' && seg.toLowerCase() === rootName.toLowerCase())) {
        out.push(norm.slice(seg.length + 1));
        continue;
      }
      if (allDirs.some((d) => path.basename(d).toLowerCase() === seg.toLowerCase())) continue;
    }
    out.push(norm);
  }
  return out;
}

/** Fast check used before speculative parallel execution of read-only tool calls. */
export function mightBlockTool(dirs: string[], toolName: string): boolean {
  for (const dir of uniqueDirs(dirs)) {
    const loaded = loadHooks(dir);
    if (!loaded?.config?.preToolUse.length) continue;
    if (loaded.config.preToolUse.some((r) => !r.tools || r.tools.includes(toolName))) return true;
  }
  return false;
}

async function execHookCommand(
  dir: string,
  command: string,
  timeoutSec: number,
  envExtra: Record<string, string>,
  signal: AbortSignal,
) {
  const [cmd, args] = shell(command);
  const env = { ...RUN_ENV(), ...envExtra };
  return runProcess(cmd, args, {
    cwd: dir,
    env,
    timeout: Math.min(120, Math.max(1, timeoutSec)) * 1000,
    max: MAX_HOOK_OUT,
    signal,
  });
}

/** Runs PreToolUse project hooks across workspace roots before approval or execution. */
export async function runPreToolHooks(
  dirs: string[],
  call: { name: string; args: string },
  signal: AbortSignal,
): Promise<{ blocked: boolean; reason?: string }> {
  const all = uniqueDirs(dirs);
  const a = parseCallArgs(call.args);
  const commandArg = typeof a.command === 'string' ? a.command : '';

  for (const dir of all) {
    const loaded = loadHooks(dir);
    if (!loaded?.config?.preToolUse.length) continue;
    const paths = targetPathsForRoot(dir, all, a);
    const trusted = isHookTrusted(dir, loaded.hash);

    for (const rule of loaded.config.preToolUse) {
      if (rule.tools && !rule.tools.includes(call.name)) continue;
      if (rule.pathPattern && !paths.some((p) => matchesPattern(rule.pathPattern, p))) continue;
      if (rule.commandPattern && !matchesPattern(rule.commandPattern, commandArg)) continue;

      if (rule.action === 'block' || !rule.command) {
        return {
          blocked: true,
          reason: rule.message || `Blocked by project hook (.trev/hooks.json) for ${call.name}`,
        };
      }
      if (!trusted) continue;
      const res = await execHookCommand(
        dir,
        rule.command,
        rule.timeout_s ?? 15,
        {
          TREV_HOOK_EVENT: 'PreToolUse',
          TREV_HOOK_TOOL: call.name,
          TREV_HOOK_PATH: paths[0] ?? '',
          TREV_HOOK_COMMAND: commandArg,
        },
        signal,
      );
      if (!res.ok) {
        return {
          blocked: true,
          reason: rule.message || `Blocked by PreToolUse hook "${rule.command}":\n${res.text.slice(0, 1500)}`,
        };
      }
    }
  }
  return { blocked: false };
}

/** Runs trusted PostToolUse project hooks after a mutating tool succeeds. */
export async function runPostToolHooks(
  dirs: string[],
  call: { name: string; args: string },
  signal: AbortSignal,
): Promise<string> {
  if (!MUTATING_TOOLS.has(call.name)) return '';
  const all = uniqueDirs(dirs);
  const a = parseCallArgs(call.args);
  const commandArg = typeof a.command === 'string' ? a.command : '';
  const notes: string[] = [];

  for (const dir of all) {
    const loaded = loadHooks(dir);
    if (!loaded?.config?.postToolUse.length || !isHookTrusted(dir, loaded.hash)) continue;
    const paths = targetPathsForRoot(dir, all, a);

    for (const rule of loaded.config.postToolUse) {
      if (rule.tools && !rule.tools.includes(call.name)) continue;
      if (rule.pathPattern && !paths.some((p) => matchesPattern(rule.pathPattern, p))) continue;
      const res = await execHookCommand(
        dir,
        rule.command,
        rule.timeout_s ?? 30,
        {
          TREV_HOOK_EVENT: 'PostToolUse',
          TREV_HOOK_TOOL: call.name,
          TREV_HOOK_PATH: paths[0] ?? '',
          TREV_HOOK_COMMAND: commandArg,
        },
        signal,
      );
      if (!res.ok) {
        notes.push(`[Hook PostToolUse "${rule.command}" failed]:\n${res.text}`);
      } else {
        const body = res.text.replace(/^exit code: 0\s*(?:\nstdout:\s*)?/i, '').trim();
        notes.push(body ? `[Hook PostToolUse "${rule.command}" passed]:\n${body}` : `[Hook PostToolUse "${rule.command}" passed]`);
      }
    }
  }
  return notes.join('\n\n');
}

/** Runs trusted PreFinish project hooks before the agent completes when files changed. */
export async function runPreFinishHooks(
  dirs: string[],
  changedFiles: string[],
  signal: AbortSignal,
): Promise<{ ok: boolean; failures: string[] }> {
  const failures: string[] = [];
  for (const dir of uniqueDirs(dirs)) {
    const loaded = loadHooks(dir);
    if (!loaded?.config?.preFinish.length || !isHookTrusted(dir, loaded.hash)) continue;
    for (const rule of loaded.config.preFinish) {
      if (rule.whenChanged && !changedFiles.some((f) => matchesPattern(rule.whenChanged, f))) continue;
      const res = await execHookCommand(
        dir,
        rule.command,
        rule.timeout_s ?? 60,
        {
          TREV_HOOK_EVENT: 'PreFinish',
          TREV_HOOK_CHANGED: changedFiles.slice(0, 50).join(','),
        },
        signal,
      );
      if (!res.ok) {
        failures.push(`PreFinish hook "${rule.command}" failed:\n${res.text}`);
      }
    }
  }
  return { ok: failures.length === 0, failures };
}
