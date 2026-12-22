import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CHECK_SCRIPT, CHECK_TOOL, LOCAL_BIN, RUNNER, SCRIPT_RUN, VERSION_ONLY, outwardGit, readOnlyGit } from './tools.ts';

// What a command may do, read from its text by rules: at once, with no model asked (models/decision.ts commandRisk).
// danger: may delete or overwrite what cannot be rebuilt, change the system, reach outside the folder or send data out:
// asked in every approval mode. safe: only looks, or runs the project's own checks: Auto edits runs it unasked.
// unclear: all the rest, as the approval mode says. A miss must fall to unclear, never to safe.
// shortcut: it reads the command and the package scripts it names, not the program or script file it runs; a sandbox
// is what would hold those.
export type Verdict = 'danger' | 'safe' | 'unclear';

const LOOKS = new Set(
  'ls dir cat type more head tail echo write-host write-output pwd cd set-location sl get-childitem gci get-content gc select-string sls findstr grep rg find where which get-command gcm test-path get-item gi get-location gl measure-object select-object sort-object format-table format-list out-string wc'.split(' '),
);
const DELETES = new Set(['rm', 'del', 'erase', 'rd', 'rmdir', 'ri', 'remove-item', 'rimraf', 'shred', 'unlink']);
const MOVES = new Set(['mv', 'move', 'move-item', 'mi', 'ren', 'rename-item']);
const WRITES = new Set(['cp', 'copy', 'copy-item', 'cpi', 'xcopy', 'robocopy', 'rsync', 'ln', 'tee', 'tee-object', 'out-file', 'set-content', 'sc', 'add-content', 'ac', 'new-item', 'ni', 'clear-content', 'touch', 'truncate']);
const WRAPS = new Set(['then', 'do', 'else', '!', 'time', 'nohup', 'exec', 'command', 'env', 'nice', 'xargs', 'start', 'start-process', 'timeout']);
const REBUILT = /(?:^|[\\/])(?:node_modules|dist|build|out|target|coverage|tmp|temp|\.cache|\.next|\.nuxt|\.turbo|\.vite|\.parcel-cache|__pycache__|\.pytest_cache|\.mypy_cache|obj)$/i;
const SYSTEM = new Set(
  'sudo su doas runas format mkfs diskpart dd fdisk clear-disk format-volume initialize-disk shutdown reboot halt restart-computer stop-computer reg regedit schtasks crontab systemctl service launchctl new-service set-service stop-service remove-service net netsh takeown icacls chown bcdedit vssadmin wbadmin cipher setx set-executionpolicy killall pkill taskkill stop-process kill winget choco scoop apt apt-get yum dnf pacman brew snap scp sftp ftp ssh nc ncat telnet mail sendmail send-mailmessage vercel netlify heroku flyctl fly wrangler'.split(' '),
);
// The rest of a command line that makes an otherwise usual program dangerous
const DANGERS: [RegExp, RegExp][] = [
  [/^git$/, /\s(?:checkout\s+(?:.*\s)?(?:--|\.|-f|--force)(?:\s|$)|restore\b(?!\s+--staged\s+(?!.*--worktree))|stash\s+(?:drop|clear)|switch\s+.*(?:-f|--force|--discard-changes|-C)\b|rebase|filter-branch|filter-repo|reflog\s+(?:expire|delete)|gc\s+.*--prune|update-ref|tag\s+(?:-d|--delete)|config\s+(?:.*\s)?--(?:global|system)|remote\s+(?:add|set-url))/],
  [/^(?:npm|pnpm|yarn|bun)$/, /\s(?:publish|unpublish|deprecate|login|token|owner)\b|\s(?:-g|--global|global)(?:\s|$)/],
  [/^(?:cargo|gem|twine|poetry|uv|dotnet)$/, /\s(?:publish|push|upload|yank)\b/],
  [/^(?:docker|podman|docker-compose)$/, /\s(?:push|login|(?:system|volume|image|container|builder)\s+(?:prune|rm)|rm|rmi|kill)\b|\sdown\b.*\s(?:-v|--volumes|--rmi)\b|\s--privileged\b/],
  [/^(?:terraform|tofu|pulumi)$/, /\s(?:apply|destroy|up|import|state)\b/],
  [/^(?:kubectl|helm|aws|gcloud|az|firebase|supabase)$/, /^(?!.*\s(?:get|list|describe|ls|logs|version|status)\b)/],
  [/^(?:prisma|drizzle-kit|knex|sequelize|sequelize-cli|typeorm|rails|artisan)$/, /reset|--force|--accept-data-loss|\bdrop|rollback|:undo|fresh/i],
  [/^chmod$/, /\s(?:-R|--recursive|[0-7]?777)\b/],
  [/^find$/, /\s-(?:delete|exec|execdir|ok|okdir|fprint\w*|fls)\b/],
  [/^robocopy$/, /\/(?:mir|purge|mov|move)\b/i],
  [/^(?:sed|perl)$/, /\s-i\S*\s.*(?:\s|=)(?:\/|~|[A-Za-z]:|\.\.)/],
  [/^(?:set|new|remove|clear)-item(?:property)?$/, /\bhk(?:lm|cu|cr|u|cc):/i],
  [/^start-process$/, /-verb\s+runas/i],
];
const SQL = /\b(?:drop\s+(?:table|database|schema)|truncate\s|delete\s+from\s+\S+\s*(?:;|["']|$)|dropDatabase)/i;
const SQL_CLIENT = /^(?:psql|mysql|mariadb|sqlite3|sqlcmd|mongosh|mongo|redis-cli)$/;
const INLINE = /^(?:node|deno|bun|tsx|python[\d.]*|py|ruby|perl|php)$/;
const DELETING_CODE = /rmtree|\brm(?:dir)?(?:Sync)?\s*\(|unlink|os\.remove|os\.system|subprocess|child_process|execSync|writeFile|\.write\(|File\.delete|FileUtils/i;
const FETCHES = /^(?:curl|wget|iwr|invoke-webrequest|irm|invoke-restmethod|http|https)$/;
const SENDS = /\s(?:-d|-F|-T|--data\S*|--form\S*|--json|--upload-file|--post-(?:data|file)\S*|--body-(?:data|file)\S*)(?=[\s=]|$)|\s(?:-X\s*|--request[\s=]|--method[\s=]|-[Mm]ethod[\s:])(?!GET\b|HEAD\b)\w|\s-(?:[Bb]ody|[Ii]n[Ff]ile|[Ff]orm)\b/;
const SECRETS = /(?:^|[\\/])(?:\.env(?!\.example|\.sample)[\w.]*|\.ssh|\.aws|\.npmrc|\.netrc|id_(?:rsa|ed25519|ecdsa)\S*|credentials\S*|\S+\.(?:pem|key|pfx|p12))(?:$|[\\/])/i;
const DEV_SCRIPT = /^(?:dev|start|serve|preview)(?::[\w:-]+)?$/i;
const SHELLS = /^(?:bash|sh|zsh|dash|cmd|powershell|pwsh)$/;

const blank = (s: string, quoted: RegExp) => s.replace(quoted, (m) => m[0] + '_'.repeat(m.length - 2) + m[0]);
const QUOTED = /"[^"]*"|'[^']*'/g;
// Cut outside quotes, at `at`
function cut(s: string, at: RegExp) {
  const mask = blank(s, QUOTED);
  const out: string[] = [];
  let from = 0;
  for (const m of mask.matchAll(at)) {
    out.push(s.slice(from, m.index));
    from = m.index + m[0].length;
  }
  return [...out, s.slice(from)].map((x) => x.trim()).filter(Boolean);
}
const words = (s: string) => (s.match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? []).map((w) => w.replace(/["']/g, ''));
const nameOf = (w: string) => w.toLowerCase().replace(/^.*[\\/]/, '').replace(/\.(?:exe|cmd|bat|ps1)$/, '');
const isFlag = (w: string) => /^-|^\/[a-z?]{1,4}$/i.test(w);

function outside(p: string, root: string, cwd: string) {
  const at = p.replace(/^-\S*?=/, '');
  if (!at || /^[a-z]+:\/\//i.test(at)) return false; // an address
  if (/^~|^\$|^%|\$(?:env:|home|\{)|%\w+%/i.test(at)) return true; // where it leads is not known
  const rel = path.relative(root, path.resolve(cwd, at));
  return rel.startsWith('..') || path.isAbsolute(rel);
}

function scriptsOf(dir: string): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts ?? {};
  } catch {
    return {};
  }
}

function judge(part: string, root: string, cwd: string, depth: number): Verdict {
  let w = words(part);
  let wrapped = false;
  while (w.length && (WRAPS.has(w[0].toLowerCase()) || /^[A-Za-z_]\w*=/.test(w[0]))) {
    if (/runas/i.test(part) && /^start-process$/i.test(w[0])) return 'danger';
    const timed = w[0].toLowerCase() === 'timeout';
    wrapped = true;
    w = w.slice(1);
    while (w.length && (w[0].startsWith('-') || (timed && /^\d+\w?$/.test(w[0])))) w = w.slice(1);
  }
  if (!w.length) return wrapped ? 'unclear' : 'safe';
  // npx tsc, node_modules/.bin/tsc: the program itself; safe only when the project has it (npx would download it)
  const bare = part.replace(RUNNER, '').replace(LOCAL_BIN, '');
  const viaRunner = bare !== part;
  if (viaRunner) w = words(bare);
  if (!w.length) return 'unclear';
  const name = nameOf(w[0]);
  const args = w.slice(1);
  const line = ` ${args.map((a) => (/\s/.test(a) ? '_' : a)).join(' ')}`;
  const targets = args.filter((a) => !isFlag(a)).flatMap((a) => a.split(',')).filter(Boolean);

  if (SHELLS.test(name)) {
    const i = args.findIndex((a) => /^(?:-\w*c|-command|\/c|\/k)$/i.test(a));
    return i >= 0 && depth < 4 && look(args.slice(i + 1).join(' '), root, cwd, depth + 1) === 'danger' ? 'danger' : 'unclear';
  }
  if (SYSTEM.has(name) || name.startsWith('mkfs')) return 'danger';
  if (outwardGit(part) || DANGERS.some(([p, rest]) => p.test(name) && rest.test(line))) return 'danger';
  if (SQL_CLIENT.test(name) && (SQL.test(part) || /\bflush(?:all|db)\b/i.test(part))) return 'danger';
  if (INLINE.test(name) && args.some((a) => /^(?:-e|-c|-p|-r|--eval|--print|eval)$/.test(a))) return DELETING_CODE.test(part) ? 'danger' : 'unclear';
  if (DELETES.has(name)) {
    const all = name === 'rimraf' || name === 'shred' || args.some((a) => /^-[a-z]*r[a-z]*$/i.test(a) || /^\/s$/i.test(a) || /^--recursive$/i.test(a));
    const lost = (t: string) => outside(t, root, cwd) || /[*?]/.test(t) || path.resolve(cwd, t) === path.resolve(root) || /(?:^|[\\/])\.git(?:[\\/]|$)/.test(t) || (all && !REBUILT.test(t.replace(/[\\/]+$/, '')));
    return !targets.length || targets.some(lost) ? 'danger' : 'unclear'; // no target: what a pipe gives it
  }
  if (MOVES.has(name)) return targets.some((t) => outside(t, root, cwd)) ? 'danger' : 'unclear';
  if (WRITES.has(name)) return targets.length && (outside(targets.at(-1)!, root, cwd) || outside(targets[0], root, cwd)) ? 'danger' : 'unclear';
  if (FETCHES.test(name)) {
    const hosts = [...part.matchAll(/https?:\/\/([^/\s"':]+|\[[^\]]+\])/gi)].map((m) => m[1]);
    const local = hosts.length ? hosts.every((h) => /^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(h)) : /\s(?:localhost|127\.0\.0\.1)(?=[:/\s]|$)/i.test(line);
    return SENDS.test(` ${args.join(' ')}`) && !local ? 'danger' : 'unclear';
  }

  if (args.some((a) => !/^\/[a-z?]{1,4}$/i.test(a) && (outside(a, root, cwd) || SECRETS.test(a.replace(/^-\S*?=/, ''))))) return 'unclear';
  const script = SCRIPT_RUN.exec(part)?.[1];
  if (script && !viaRunner) {
    const scripts = scriptsOf(cwd);
    const runs = [`pre${script}`, script, `post${script}`].map((n) => scripts[n]).filter((s): s is string => typeof s === 'string');
    if (depth < 4 && runs.some((s) => look(s, root, cwd, depth + 1) === 'danger')) return 'danger';
    if (typeof scripts[script] === 'string') return !wrapped && depth < 4 && (CHECK_SCRIPT.test(script) || DEV_SCRIPT.test(script)) ? 'safe' : 'unclear';
  }
  if (wrapped) return 'unclear';
  if (name === 'git') return readOnlyGit(part, cwd) || VERSION_ONLY.test(part) ? 'safe' : 'unclear';
  if (LOOKS.has(name)) return /\s--pre\b/.test(line) ? 'unclear' : 'safe';
  if (CHECK_TOOL.test(bare)) return !viaRunner || existsSync(path.join(cwd, 'node_modules', '.bin', w[0])) ? 'safe' : 'unclear';
  return VERSION_ONLY.test(part) ? 'safe' : 'unclear';
}

function look(command: string, root: string, start: string, depth: number): Verdict {
  const text = command.replace(/\d?>\s*(?:&\d|\$null\b|\/dev\/null\b|nul\b)/gi, ' ');
  const mask = blank(text, QUOTED);
  // what a "$(…)" or `…` inside quotes runs
  const inner = [...text.matchAll(/\$\(([^()]*)\)|(?<![\w`])`([^`\n]+)`/g)].map((m) => m[1] ?? m[2]);
  if (depth < 4 && inner.some((c) => look(c, root, start, depth + 1) === 'danger')) return 'danger';
  if (/[a-z][`^][a-z]/i.test(mask)) return 'danger'; // r`m: a name split so it is not read
  for (const m of mask.matchAll(/>>?\s*/g)) {
    const to = words(text.slice(m.index + m[0].length))[0];
    if (to && outside(to, root, start)) return 'danger';
  }
  let cwd = start;
  let all: Verdict = 'safe';
  for (const part of cut(text, /&&|\|\||[;&|\r\n(){}]/g)) {
    const v = judge(part, root, cwd, depth);
    if (v === 'danger') return v;
    if (v === 'unclear') all = v;
    const to = /^(?:cd|set-location|sl)\s+(\S.*)$/i.exec(part)?.[1];
    if (to) cwd = path.resolve(cwd, words(to)[0] ?? '');
  }
  // anything the parts do not show: a variable, a redirect, a block, an open quote
  const shown = !/[$`%]/.test(blank(text, /'[^']*'/g)) && !/[(){}<>]/.test(mask) && !/["']/.test(text.replace(QUOTED, ''));
  return all === 'safe' && !shown ? 'unclear' : all;
}

export const readCommand = (command: string, dir: string): Verdict => look(command, dir, dir, 0);
