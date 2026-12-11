import { argsOf } from '@/lib/tool-label.ts';
import { fmtUsd } from '@/lib/cost.ts';
import type { ToolCall } from '@/types.ts';

// A helper is one sub_agent call of an agent run (server agent/sub.ts), with its follow-ups.

// A helper with its follow-ups (sub_agent `continue`, the same sub.id): one subagent, one page. It is its latest call,
// with `key` (its id, ?helper=), `turns` (every call, oldest first) and `closed` (the agent closed it: sub_agent_close).
export type Helper = ToolCall & { key: string; turns: ToolCall[]; closed: boolean };

// Its name: the role the agent gave it, else the start of its first job.
export const helperName = (c: ToolCall | Helper) => {
  const a = argsOf('turns' in c ? c.turns[0] : c);
  return String(a.role ?? '').trim() || String(a.task ?? '').trim().split(/\s+/).slice(0, 6).join(' ') || 'Subagent';
};

export function groupHelpers(calls: ToolCall[]): Helper[] {
  const closed = new Set(calls.filter((c) => c.name === 'sub_agent_close' && c.status === 'done').flatMap((c) => (argsOf(c).ids as string[] | undefined) ?? []));
  const byKey = new Map<string, ToolCall[]>();
  for (const c of calls) if (c.name === 'sub_agent') byKey.set(c.sub?.id ?? c.id, [...(byKey.get(c.sub?.id ?? c.id) ?? []), c]);
  return [...byKey].map(([key, turns]) => ({ ...turns.at(-1)!, key, turns, closed: closed.has(key) && !helperBusy(turns.at(-1)!) }));
}

// What a helper used over all its jobs, and how full its context was at its last request.
export function helperUsage(h: Helper) {
  const us = h.turns.flatMap((t) => (t.sub?.usage ? [t.sub.usage] : []));
  if (!us.length) return undefined;
  const last = h.turns.findLast((t) => t.sub?.usage?.last)?.sub;
  return {
    prompt: us.reduce((n, u) => n + u.prompt, 0),
    out: us.reduce((n, u) => n + u.out, 0),
    usd: us.reduce((n, u) => n + u.usd, 0),
    fill: last?.usage?.last && last.window ? last.usage.last / last.window : undefined,
  };
}

const tokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
export const usageText = (u: { prompt: number; out: number; usd: number; fill?: number }) =>
  [`${tokens(u.prompt)} in · ${tokens(u.out)} out`, u.usd > 0 && fmtUsd(u.usd), u.fill !== undefined && `context ${Math.round(u.fill * 100)}%`].filter(Boolean).join(' · ');

export const helperBusy = (c: ToolCall) => c.status === 'running' || c.status === 'pending';
