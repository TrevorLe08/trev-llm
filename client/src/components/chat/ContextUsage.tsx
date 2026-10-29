import { ChevronRight } from 'lucide-react';
import type { Stats } from '@/types.ts';
import type { StudioSpend } from '@/lib/studio-tokens.ts';
import { cn } from '@/lib/utils';

type Item = { name: string; tokens: number };

export const fmtTokens = (n: number) =>
  n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(n >= 1e5 ? 0 : 1)}k` : String(Math.round(n));

// "mcp__exa__web_search_exa" -> "exa · web_search_exa"
const toolLabel = (name: string) => name.replace(/^mcp__(.+?)__/, '$1 · ');

function List({ title, items, color, total }: { title: string; items: Item[]; color: string; total: number }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md py-1 hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
        <span className="flex-1">{title}</span>
        <span className="text-muted-foreground tabular-nums">{items.length}</span>
      </summary>
      <ul className="mt-1 mb-2 ml-5 space-y-1 border-l pl-3">
        {items.map((i) => (
          <li key={i.name} className="flex items-center gap-2">
            <span className={cn('size-1.5 shrink-0 rounded-full', color)} />
            <span className="min-w-0 flex-1 truncate" title={i.name}>
              {toolLabel(i.name)}
            </span>
            <span className="text-muted-foreground tabular-nums">{fmtTokens(i.tokens)}</span>
            <span className="w-10 text-right text-muted-foreground tabular-nums">{((i.tokens / total) * 100).toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </details>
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
        <span className={cn('tabular-nums', spend.tokens ? 'font-medium' : 'text-muted-foreground')}>{fmtTokens(spend.tokens)}</span>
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
export default function ContextUsage({ stats, ctx, filesLabel = 'Project files', studio, compacted }: { stats?: Stats; ctx?: number; filesLabel?: string; studio?: StudioSpend; compacted?: boolean }) {
  if (!stats)
    return (
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">Send a message to see how tokens are used.</p>
        {studio && <StudioRow spend={studio} />}
      </div>
    );
  const split = stats.context;
  const rows = [
    ...(split
      ? [
          { label: 'Messages', tokens: split.chat, color: 'bg-blue-500' },
          { label: 'Summary (/compact)', tokens: split.summary ?? 0, color: 'bg-teal-500' },
          { label: 'System prompt', tokens: split.system, color: 'bg-violet-500' },
          { label: filesLabel, tokens: split.project ?? 0, color: 'bg-indigo-400' },
          { label: 'MCP tools', tokens: split.mcp ?? 0, color: 'bg-emerald-500' },
          { label: 'Skills', tokens: split.skills ?? 0, color: 'bg-orange-500' },
          { label: 'Attachments', tokens: split.files, color: 'bg-yellow-500' },
          { label: `Images (${split.imageCount})`, tokens: split.images, color: 'bg-pink-500' },
        ]
      : [{ label: 'Input', tokens: stats.promptTokens ?? 0, color: 'bg-blue-500' }]),
    { label: 'Last reply', tokens: stats.completionTokens ?? 0, color: 'bg-sky-400' },
  ].filter((r) => r.tokens > 0);
  const used = rows.reduce((n, r) => n + r.tokens, 0);
  const total = Math.max(ctx ?? used, used, 1);
  const pct = (n: number) => `${((n / total) * 100).toFixed(1)}%`;
  const free = ctx ? Math.max(0, ctx - used) : 0;

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{ctx ? `${+((used / ctx) * 100).toFixed(used / ctx < 0.1 ? 1 : 0)}% used` : `${fmtTokens(used)} tokens`}</span>
        {ctx && (
          <span className="text-muted-foreground tabular-nums">
            {fmtTokens(used)} / {fmtTokens(ctx)}
          </span>
        )}
      </div>
      <div className="flex h-1.5 gap-px overflow-hidden rounded-full bg-muted">
        {rows.map((r) => (
          <div key={r.label} className={r.color} style={{ width: `${(r.tokens / total) * 100}%` }} title={`${r.label}: ${r.tokens.toLocaleString()}`} />
        ))}
      </div>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-2">
            <span className={cn('size-2.5 shrink-0 rounded-[3px]', r.color)} />
            <span className="flex-1">{r.label}</span>
            <span className="text-muted-foreground tabular-nums">{fmtTokens(r.tokens)}</span>
            <span className="w-10 text-right font-medium tabular-nums">{pct(r.tokens)}</span>
          </li>
        ))}
        {ctx && (
          <li className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-[3px] bg-muted-foreground/25" />
            <span className="flex-1">Free</span>
            <span className={cn('tabular-nums', free / ctx < 0.1 ? 'text-destructive' : 'text-muted-foreground')}>{fmtTokens(free)}</span>
            <span className="w-10 text-right font-medium tabular-nums">{pct(free)}</span>
          </li>
        )}
      </ul>
      {!!(split?.mcpItems?.length || split?.skillItems?.length) && (
        <div className="border-t pt-2">
          {!!split.mcpItems?.length && <List title="MCP tools" items={split.mcpItems} color="bg-emerald-500" total={total} />}
          {!!split.skillItems?.length && <List title="Skills" items={split.skillItems} color="bg-orange-500" total={total} />}
        </div>
      )}
      {/* every message sends the whole history again: past half the window, it costs more than anything else */}
      {ctx && split && split.chat / ctx > 0.5 && (
        <p role="status" className="rounded-md bg-amber-500/15 px-2 py-1.5 text-amber-700 dark:text-amber-400">
          Messages take {pct(split.chat)} of the window and are sent again with every message. Type <b>/compact</b> to replace them with a short summary.
        </p>
      )}
      <p className="text-[0.6875rem] text-muted-foreground">
        {compacted
          ? 'Estimated after /compact: what the chat sends from now on, before your message. The next reply shows the real total.'
          : split?.estimated
            ? 'Estimated: the provider reports no token counts.'
            : 'Total from the provider; the breakdown is estimated.'}
      </p>
      {studio && <StudioRow spend={studio} />}
    </div>
  );
}
