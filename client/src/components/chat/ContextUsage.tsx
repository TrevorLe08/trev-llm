import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { fmtUsd } from '@/lib/cost.ts';
import type { StudioSpend } from '@/lib/studio-tokens.ts';
import { cn } from '@/lib/utils';
import type { Stats } from '@/types.ts';

export const COMPACT_WARN = 0.4;
export const AUTO_COMPACT = 0.9; // as the server's AUTO_COMPACT_RATIO (chat/context.ts)

type Item = { name: string; tokens: number };
type Row = { label: string; tokens: number; color: string; items?: Item[] };
type Group = { heading: string; rows: Row[] };

export const fmtTokens = (n: number) =>
  n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(n >= 1e5 ? 0 : 1)}k` : String(Math.round(n));

// "mcp__exa__web_search_exa" -> "exa · web_search_exa"
const toolLabel = (name: string) => name.replace(/^mcp__(.+?)__/, '$1 · ');

function BreakdownRow({
  row,
  total,
  highlighted,
  dimmed,
  onHover,
}: {
  row: Row;
  total: number;
  highlighted?: boolean;
  dimmed?: boolean;
  onHover?: (label: string | null) => void;
}) {
  const pct = `${((row.tokens / total) * 100).toFixed(1)}%`;
  const items = row.items?.filter((i) => i.tokens > 0) ?? [];
  const rowCls = cn(
    '-mx-1.5 flex items-center gap-2 rounded-sm px-1.5 py-0.5 transition-[background-color,opacity] duration-150',
    highlighted && 'bg-accent/70',
    dimmed && 'opacity-55',
  );
  if (!items.length) {
    return (
      <li className={rowCls} onMouseEnter={() => onHover?.(row.label)} onMouseLeave={() => onHover?.(null)}>
        <span className={cn('size-2.5 shrink-0 rounded-[3px]', row.color)} />
        <span className="min-w-0 flex-1 truncate">{row.label}</span>
        <span className="text-muted-foreground tabular-nums">{fmtTokens(row.tokens)}</span>
        <span className="w-10 text-right font-medium tabular-nums">{pct}</span>
      </li>
    );
  }
  return (
    <li>
      <details className="group">
        <summary
          className={cn(rowCls, 'cursor-pointer list-none hover:text-foreground [&::-webkit-details-marker]:hidden')}
          onMouseEnter={() => onHover?.(row.label)}
          onMouseLeave={() => onHover?.(null)}
        >
          <span className={cn('size-2.5 shrink-0 rounded-[3px]', row.color)} />
          <span className="min-w-0 flex-1 truncate underline decoration-muted-foreground/60 decoration-dotted underline-offset-4 group-hover:decoration-foreground">
            {row.label}
          </span>
          <span className="text-muted-foreground tabular-nums">{fmtTokens(row.tokens)}</span>
          <span className="w-10 text-right font-medium tabular-nums">{pct}</span>
        </summary>
        <ul className="mt-1 mb-1.5 ml-[5px] space-y-1 border-l border-border/70 pl-3 text-[0.6875rem]">
          {items.map((i) => (
            <li key={i.name} className="flex items-center gap-2">
              <span className={cn('size-1.5 shrink-0 rounded-full', row.color)} />
              <span className="min-w-0 flex-1 truncate text-muted-foreground" title={i.name}>
                {toolLabel(i.name)}
              </span>
              <span className="text-muted-foreground tabular-nums">{fmtTokens(i.tokens)}</span>
              <span className="w-10 text-right text-muted-foreground tabular-nums">{((i.tokens / total) * 100).toFixed(1)}%</span>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

// What Studio spent while this chat was open: a row apart from the window below, because it was other calls: their
// results are never sent to the chat. Zero says so, so a new chat does not look like it inherits the old ones.
export function StudioRow({ spend }: { spend: StudioSpend }) {
  return (
    <div className="space-y-1 border-t pt-2.5 text-xs">
      <p className="flex items-center gap-2">
        <span className="size-2.5 shrink-0 rounded-[3px] border border-dashed border-foreground/50" />
        <span className="flex-1">
          Studio made in this chat <span className="text-muted-foreground">· {spend.items ? `${spend.items} item${spend.items === 1 ? '' : 's'}` : 'none yet'}</span>
        </span>
        <span className={cn('tabular-nums', spend.tokens ? 'font-medium' : 'text-muted-foreground')}>
          {fmtTokens(spend.tokens)}
          {spend.cost !== undefined ? ` · ${spend.estimated ? '~' : ''}${fmtUsd(spend.cost)}` : ''}
        </span>
      </p>
      <p className="ml-[18px] text-[0.6875rem] text-muted-foreground">
        Separate calls: what Studio makes is never sent to this chat, so it does not fill the window above or change the answers. It does count toward your provider's usage. Deleted items are not counted.
      </p>
    </div>
  );
}

// Context of the last reply: what its prompt was made of + the reply itself, against the model's context window.
// filesLabel: what the project part is called (a notebook's sources). studio: in a notebook's chat, what Studio spent in it.
// compacted: stats are the estimate a /compact summary left, not a reply's.
export default function ContextUsage({
  stats,
  ctx,
  filesLabel = 'Trev files',
  studio,
  compacted,
  live = false,
  onCompact,
  canCompact = false,
  busy = false,
  autoCompactPct = 90,
  onAutoCompactChange,
}: {
  stats?: Stats;
  ctx?: number;
  filesLabel?: string;
  studio?: StudioSpend;
  compacted?: boolean;
  live?: boolean;
  onCompact?: () => void;
  canCompact?: boolean;
  busy?: boolean;
  autoCompactPct?: number;
  onAutoCompactChange?: (pct: number) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const clampedPropPct = Math.min(90, Math.max(10, Math.round(autoCompactPct)));
  const [draftPct, setDraftPct] = useState(clampedPropPct);
  useEffect(() => {
    setDraftPct(clampedPropPct);
  }, [clampedPropPct]);

  if (!stats)
    return (
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">Send a message to see how tokens are used.</p>
        {studio && <StudioRow spend={studio} />}
      </div>
    );

  const split = stats.context;
  const replyTokens = live ? (stats.completionTokens ?? 0) : (stats.lastCompletionTokens ?? stats.completionTokens ?? 0);
  const groups: Group[] = split
    ? [
        {
          heading: 'System & built-in',
          rows: [
            { label: 'System instructions', tokens: split.system, color: 'bg-violet-500', items: split.systemItems },
            { label: 'Built-in tools', tokens: split.tools ?? 0, color: 'bg-lime-500', items: split.toolItems },
          ].filter((r) => r.tokens > 0),
        },
        {
          heading: 'Custom & extensions',
          rows: [
            { label: 'Custom instructions', tokens: split.userInstructions ?? 0, color: 'bg-fuchsia-500', items: split.userInstructionItems },
            { label: 'Memory files', tokens: split.memory ?? 0, color: 'bg-cyan-500', items: split.memoryItems },
            { label: 'Skills', tokens: split.skills ?? 0, color: 'bg-orange-500', items: split.skillItems },
            { label: 'MCP tools', tokens: split.mcp ?? 0, color: 'bg-emerald-500', items: split.mcpItems },
            { label: 'MCP server instructions', tokens: split.mcpInstructions ?? 0, color: 'bg-teal-400', items: split.mcpInstructionItems },
          ].filter((r) => r.tokens > 0),
        },
        {
          heading: 'Conversation',
          rows: [
            { label: 'Messages', tokens: split.chat, color: 'bg-blue-500' },
            { label: 'Summary (/compact)', tokens: split.summary ?? 0, color: 'bg-teal-500' },
            { label: filesLabel, tokens: split.project ?? 0, color: 'bg-indigo-400' },
            { label: 'Attachments', tokens: split.files, color: 'bg-yellow-500' },
            { label: `Images (${split.imageCount})`, tokens: split.images, color: 'bg-pink-500' },
            { label: live ? 'This reply (live)' : 'Last reply', tokens: replyTokens, color: 'bg-sky-400' },
          ].filter((r) => r.tokens > 0),
        },
      ].filter((g) => g.rows.length > 0)
    : [
        {
          heading: 'Conversation',
          rows: [
            { label: 'Input', tokens: stats.promptTokens ?? 0, color: 'bg-blue-500' },
            { label: live ? 'This reply (live)' : 'Last reply', tokens: replyTokens, color: 'bg-sky-400' },
          ].filter((r) => r.tokens > 0),
        },
      ];

  const rows = groups.flatMap((g) => g.rows);
  const used = rows.reduce((n, r) => n + r.tokens, 0);
  const total = Math.max(ctx ?? used, used, 1);
  const pct = (n: number) => `${((n / total) * 100).toFixed(1)}%`;
  const free = ctx ? Math.max(0, ctx - used) : 0;
  const ratio = ctx ? used / ctx : 0;
  const usedPct = ctx ? +((used / ctx) * 100).toFixed(used / ctx < 0.1 ? 1 : 0) : 0;
  const effectivePct = Math.min(90, Math.max(10, Math.round(draftPct)));
  const autoRatio = effectivePct / 100;
  const autoTokens = ctx
    ? Math.min(Math.round(ctx * AUTO_COMPACT), Math.max(Math.round(ctx * autoRatio), Math.min(8_000, Math.round(ctx * AUTO_COMPACT))))
    : 0;
  const warnRatio = Math.min(COMPACT_WARN, autoRatio * 0.8);
  const untilAuto = ctx ? Math.max(0, autoTokens - used) : 0;

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-baseline justify-between gap-2">
        <span className={cn('inline-flex items-center gap-1.5 text-sm font-medium', ratio >= autoRatio * 0.95 ? 'text-destructive' : ratio >= warnRatio && 'text-amber-600 dark:text-amber-400')}>
          {live && <span aria-hidden className="size-1.5 rounded-full bg-sky-400 animate-pulse" />}
          {ctx ? `${usedPct}% used` : `${fmtTokens(used)} tokens`}
        </span>
        {ctx && (
          <span className="text-muted-foreground tabular-nums">
            {fmtTokens(used)} / {fmtTokens(ctx)}
          </span>
        )}
      </div>
      <div
        role="img"
        aria-label={ctx ? `${usedPct}% context used (${fmtTokens(used)} of ${fmtTokens(ctx)})` : `${fmtTokens(used)} tokens used`}
        title={ctx ? `Free: ${fmtTokens(free)} (${pct(free)})` : undefined}
        className="relative flex h-2.5 overflow-hidden rounded-full bg-muted-foreground/20 ring-1 ring-inset ring-border/70"
      >
        {used > 0 && (
          <div
            className="flex h-full min-w-1.5 overflow-hidden transition-[width] duration-300"
            style={{ width: `${Math.min(100, (used / total) * 100)}%` }}
          >
            {rows.map((r) => (
              <div
                key={r.label}
                className={cn(r.color, 'h-full min-w-0 transition-opacity duration-150', hovered && hovered !== r.label && 'opacity-35')}
                style={{ flexGrow: r.tokens, flexBasis: 0 }}
                title={`${r.label}: ${fmtTokens(r.tokens)} (${pct(r.tokens)})`}
                onMouseEnter={() => setHovered(r.label)}
                onMouseLeave={() => setHovered(null)}
              />
            ))}
          </div>
        )}
        {ctx && (
          <span
            style={{ left: `${Math.min(100, (autoTokens / total) * 100)}%` }}
            title={`Auto-compact threshold (${effectivePct}% · ${fmtTokens(autoTokens)})`}
            className="group/mark absolute inset-y-0 z-10 -translate-x-1/2 px-1"
          >
            <span className="block h-full w-0.5 bg-foreground/50 ring-1 ring-background/40 transition-colors group-hover/mark:bg-foreground/85" />
          </span>
        )}
      </div>
      <div className="space-y-2.5">
        {groups.map((g, idx) => (
          <div key={g.heading} className={cn(idx > 0 && 'border-t border-border/60 pt-2')}>
            <p className="mb-1 text-[0.6875rem] font-medium tracking-wide text-muted-foreground/80">{g.heading}</p>
            <ul className="space-y-0.5">
              {g.rows.map((r) => (
                <BreakdownRow
                  key={r.label}
                  row={r}
                  total={total}
                  highlighted={hovered === r.label}
                  dimmed={hovered !== null && hovered !== r.label}
                  onHover={setHovered}
                />
              ))}
              {ctx && g.heading === 'Conversation' && (
                <li className="-mx-1.5 flex items-center gap-2 px-1.5 py-0.5">
                  <span className="size-2.5 shrink-0 rounded-[3px] bg-muted-foreground/25" />
                  <span className="flex-1">Free</span>
                  <span className={cn('tabular-nums', free / ctx < 0.1 ? 'text-destructive' : 'text-muted-foreground')}>{fmtTokens(free)}</span>
                  <span className="w-10 text-right font-medium tabular-nums">{pct(free)}</span>
                </li>
              )}
            </ul>
          </div>
        ))}
        {ctx && !groups.some((g) => g.heading === 'Conversation') && (
          <ul className="border-t border-border/60 pt-2">
            <li className="-mx-1.5 flex items-center gap-2 px-1.5 py-0.5">
              <span className="size-2.5 shrink-0 rounded-[3px] bg-muted-foreground/25" />
              <span className="flex-1">Free</span>
              <span className={cn('tabular-nums', free / ctx < 0.1 ? 'text-destructive' : 'text-muted-foreground')}>{fmtTokens(free)}</span>
              <span className="w-10 text-right font-medium tabular-nums">{pct(free)}</span>
            </li>
          </ul>
        )}
      </div>
      {ctx && !compacted && !live && ratio >= warnRatio && (
        <p role="status" className="rounded-md bg-amber-500/15 px-2 py-1.5 text-amber-700 dark:text-amber-400">
          {used >= autoTokens
            ? `Context is at ${usedPct}% (≥ ${effectivePct}%). Earlier messages will auto-compact before your next message, or compact now.`
            : `Context is at ${usedPct}%. Consider compacting now to save tokens and keep replies focused (auto-compacts at ${effectivePct}%).`}
        </p>
      )}
      <p className="text-[0.6875rem] text-muted-foreground">
        {live
          ? "Live: updates as the AI thinks, writes and uses tools. Estimated between steps; each step's provider count corrects it."
          : compacted
            ? 'Estimated after /compact: what the chat sends from now on, before your message. The next reply shows the real total.'
            : split?.estimated
              ? 'Estimated: the provider reports no token counts.'
              : 'Total from the provider; the breakdown is estimated.'}
      </p>
      {onCompact && (ctx || canCompact) && (
        <div className="space-y-2 border-t pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[0.6875rem] text-muted-foreground tabular-nums">
              {ctx ? (used >= autoTokens && !compacted ? 'Auto-compacts on next message' : `${fmtTokens(untilAuto)} until auto-compact`) : 'Free up context'}
            </span>
            <Button
              type="button"
              variant={ctx && !compacted && ratio >= warnRatio ? 'secondary' : 'outline'}
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={busy || !canCompact}
              onClick={onCompact}
            >
              Compact
            </Button>
          </div>
          {ctx && onAutoCompactChange && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[0.6875rem] text-muted-foreground">
                <span>Auto-compact</span>
                <span className="tabular-nums">
                  {effectivePct}% · {fmtTokens(autoTokens)}
                </span>
              </div>
              <Slider
                min={10}
                max={90}
                step={5}
                value={[effectivePct]}
                disabled={busy}
                onValueChange={([v]) => setDraftPct(v)}
                onValueCommit={([v]) => onAutoCompactChange(v)}
                aria-label="Auto-compact threshold (%)"
              />
            </div>
          )}
        </div>
      )}
      {studio && <StudioRow spend={studio} />}
    </div>
  );
}
