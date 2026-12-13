import type { ConvView, ToolCall } from '@/types.ts';
import { latestTodo, toolAction } from '@/lib/tool-label.ts';
import { fmtDuration } from '@/lib/utils';

export interface ChangedFile {
  path: string;
  status: string; // git's letter: A added, M changed, D deleted
  add?: number;
  del?: number;
}

const MARK: Record<ToolCall['status'], string> = { done: '✓', error: '✗', denied: '⊘', pending: '…', running: '…' };
const CHANGE: Record<string, string> = { A: 'added', M: 'changed', D: 'deleted' };
const quote = (s: string) => s.trim().split('\n').map((l) => `> ${l}`).join('\n');
const firstLine = (s: string) => s.trim().split('\n')[0].slice(0, 160);

// One step of a run as a line: what it did, and why it failed or was refused.
function stepLine(c: ToolCall, n: number) {
  const a = toolAction(c);
  const lines = a.add || a.del ? ` (+${a.add ?? 0} −${a.del ?? 0})` : '';
  const what = `${a.verb}${a.target ? ` ${a.file || c.name === 'run_command' || c.name === 'app_smoke_run' ? `\`${a.target}\`` : a.target}` : ''}${lines}`;
  const why = c.status === 'error' && c.result ? ` — ${firstLine(c.result)}` : c.status === 'denied' ? ' — denied' : '';
  return `${n}. ${MARK[c.status]} ${what}${why}`;
}

// An agent run as Markdown, to keep or pass on: each task and what it answered, the steps it took (one line a call), its
// plan, and the files that differ from before the first run (`changed`, as the Files tab lists them).
export function runReport(view: ConvView, changed: ChangedFile[] = [], now = new Date()) {
  const { conversation: c, messages } = view;
  const out = [`# ${c.title || 'Agent run'}`, ''];
  const folders = c.agent_dirs?.length ? c.agent_dirs : c.agent_dir ? [c.agent_dir] : [];
  out.push(`${folders.length ? `Folder: ${folders.map((d) => `\`${d}\``).join(', ')} · ` : ''}Exported ${now.toISOString().slice(0, 16).replace('T', ' ')}`, '');
  let task = 0;
  for (const m of messages) {
    if (m.role === 'user') {
      out.push(`## Task ${++task}`, '', quote(m.content || '(no text)'), '');
      continue;
    }
    if (m.role !== 'assistant') continue;
    const calls = (m.steps ?? []).flatMap((r) => r.calls).filter((x) => x.name !== 'todo_write');
    const s = m.stats;
    const facts = [m.model, s?.totalMs ? fmtDuration(s.totalMs) : '', s?.billed ? `${s.billed.prompt.toLocaleString('en')} tokens in` : '', s?.completionTokens ? `${s.completionTokens.toLocaleString('en')} out` : ''].filter(Boolean);
    if (facts.length) out.push(`*${facts.join(' · ')}*`, '');
    if (calls.length) out.push(`**Steps** (${calls.length})`, '', ...calls.map((x, i) => stepLine(x, i + 1)), '');
    const todo = latestTodo((m.steps ?? []).flatMap((r) => r.calls));
    if (todo?.length) out.push('**Plan**', '', ...todo.map((t) => `- [${t.status === 'completed' ? 'x' : ' '}] ${t.text}`), '');
    if (m.content.trim()) out.push('**Answer**', '', m.content.trim(), '');
  }
  if (changed.length) {
    out.push('## Files changed', '', '| File | Change | Lines |', '|---|---|---|');
    for (const f of changed) out.push(`| \`${f.path}\` | ${CHANGE[f.status] ?? f.status} | ${f.add === undefined ? 'binary' : `+${f.add} −${f.del ?? 0}`} |`);
    out.push('');
  }
  return out.join('\n');
}
