import type { ToolCall } from '../types.ts';
import { argsOf, toolAction } from './tool-label.ts';

// What a tool call shows when opened, in every mode: code blocks drawn like the chat's own (Code in
// components/chat/Markdown.tsx), instead of its arguments as JSON and its result as plain text. A file read shows as
// that file with its line numbers, a command as the command, an edit as the lines it removed and added, a search as
// the lines found under each file.
export interface ToolPart {
  label: string;
  lang: string;
  text: string;
  start?: number; // the first line's number
  gutter?: string[]; // each line's own number, when they do not just count up
  marks?: string; // per line: '+' added, '-' removed, ' ' kept
  failed?: boolean;
}

const langOf = (path: string) => /\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase() ?? 'text';
// shortcut: the app runs on the computer its page is opened on, so the browser's system tells the shell of run_command; send the shell with the call if it is ever served to another machine
const shell = () => (typeof navigator !== 'undefined' && /Win/i.test(navigator.userAgent) ? 'powershell' : 'bash');
const lines = (s: string) => (s ? s.split(/\r?\n/) : []);

// "12: text" lines counting up, as a read gives them, then maybe its "[lines 12-40 of 90: …]" note.
function numbered(result: string) {
  const rows = result.split('\n');
  const note = /^\[.*\]$/.test(rows.at(-1) ?? '') ? rows.pop()!.slice(1, -1).replace(/:.*$/, '') : '';
  const m = rows.map((l) => /^(\d+): ?(.*)$/.exec(l));
  if (!m.length || m.some((x, i) => !x || +x[1] !== +m[0]![1] + i)) return null;
  return { text: m.map((x) => x![2]).join('\n'), start: +m[0]![1], note };
}

// A search's "file:line: text" lines by file, and what the step's line says of them ("3 matches in 2 files").
// null: not a search, not done, or a result written another way.
export function searchHits(c: ToolCall) {
  if (c.status !== 'done' || c.result === undefined || toolAction(c).kind !== 'search') return null;
  const a = argsOf(c);
  const where = [a.path && `in ${String(a.path)}`, a.glob && String(a.glob)].filter(Boolean).map((s) => ` · ${s}`).join(''); // said under the line, which is short
  const files = new Map<string, { line: string; text: string }[]>();
  if (c.result === 'No matches.') return { files, note: 'no matches', where };
  let count = 0;
  for (const l of c.result.split('\n')) {
    if (l.startsWith('…[')) continue; // "stopped at 100"
    const m = /^(.+?):(\d+): (.*)$/.exec(l);
    if (!m) return null;
    files.set(m[1], [...(files.get(m[1]) ?? []), { line: m[2], text: m[3] }]);
    count++;
  }
  const s = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : word === 'match' ? 'es' : 's'}`;
  return { files, note: `${s(count, 'match')} in ${s(files.size, 'file')}`, where };
}

// old_str and new_str as one listing: the lines both keep around the change, the ones taken out, the ones put in.
// `at`: the file's line old_str starts at, once the edit ran and said so; before that the gutter shows + and −.
function diff(oldStr: string, newStr: string, at?: number) {
  const x = lines(oldStr);
  const y = lines(newStr);
  let s = 0;
  while (s < x.length && s < y.length && x[s] === y[s]) s++;
  let e = 0;
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const rows: [string, number, string][] = [
    ...x.slice(0, s).map((t, i): [string, number, string] => [' ', i, t]),
    ...x.slice(s, x.length - e).map((t, i): [string, number, string] => ['-', s + i, t]),
    ...y.slice(s, y.length - e).map((t, i): [string, number, string] => ['+', s + i, t]),
    ...y.slice(y.length - e).map((t, i): [string, number, string] => [' ', y.length - e + i, t]),
  ];
  return { text: rows.map((r) => r[2]).join('\n'), marks: rows.map((r) => r[0]).join(''), gutter: rows.map((r) => (at ? String(at + r[1]) : r[0] === '-' ? '−' : r[0].trim())) };
}

const pretty = (args: string) => {
  try {
    return JSON.stringify(JSON.parse(args), null, 2);
  } catch {
    return args;
  }
};

export function toolParts(c: ToolCall): ToolPart[] {
  const a = argsOf(c);
  const act = toolAction(c);
  const failed = c.status === 'error' || c.status === 'denied';
  const lang = act.noun === 'note' ? 'md' : langOf(act.target); // of the file or note the call is about
  const result = (label = 'Result'): ToolPart[] => (c.result ? [{ label, lang: 'text', text: c.result, failed }] : []);
  // an edit (a file's or a note's): its result repeats the lines, so it shows only when the edit failed
  if (typeof a.old_str === 'string' && typeof a.new_str === 'string') {
    const at = c.status === 'done' ? Number(/\blines? (\d+)/.exec(c.result ?? '')?.[1]) || undefined : undefined;
    return [{ label: act.target, lang, ...diff(a.old_str, a.new_str, at) }, ...(c.status === 'done' ? [] : result())];
  }
  if (act.kind === 'run') return [{ label: shell(), lang: shell(), text: act.target }, ...result('Output')];
  if (act.kind === 'edit' && typeof a.content === 'string') return [{ label: act.target, lang, text: a.content.replace(/\r?\n$/, ''), start: 1 }, ...result()];
  const read = act.kind === 'read' && c.status === 'done' ? numbered(c.result ?? '') : null;
  if (read) return [{ label: [act.target, read.note].filter(Boolean).join(' · '), lang, text: read.text, start: read.start }];
  const hits = searchHits(c);
  if (hits?.files.size) return [...hits.files].map(([file, rows]) => ({ label: file, lang: langOf(file), text: rows.map((r) => r.text).join('\n'), gutter: rows.map((r) => r.line) }));
  const json = pretty(c.args);
  return [...(json === '{}' ? [] : [{ label: 'Arguments', lang: 'json', text: json }]), ...result()];
}
