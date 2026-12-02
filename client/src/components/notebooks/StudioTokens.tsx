import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { conversationsQuery, studioQuery } from '@/api/queries.ts';
import { fmtUsd } from '@/lib/cost.ts';
import { chatPath } from '@/lib/paths.ts';
import { usePrices } from '@/state/models.ts';
import { cn } from '@/lib/utils';
import { studioByChat, studioSpend } from '@/lib/studio-tokens.ts';
import type { NotebookView } from '@/types.ts';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';

// What Studio spent in the chat that is open ('' = none, nothing asked).
export function useStudioSpend(notebookId: string, chatId: string) {
  const { data: outputs = [] } = useQuery({ ...studioQuery(notebookId), enabled: !!notebookId });
  const prices = usePrices();
  return studioSpend(outputs, chatId, prices);
}

// The colour of each chat's part of the bar; what is not in a chat is grey.
const COLORS = ['bg-fuchsia-500', 'bg-sky-500', 'bg-amber-500', 'bg-emerald-500', 'bg-rose-500', 'bg-violet-500'];

// On the notebook's page (no chat open): the Context there is Studio's, as a bar of the chats it was made in (and what
// was made outside one). Each chat counts only what was made while it was open.
export default function StudioByChat({ notebookId }: { notebookId: string }) {
  const { data: outputs = [] } = useQuery(studioQuery(notebookId));
  const { data: chats = [] } = useQuery(conversationsQuery(''));
  const prices = usePrices();
  const { chats: rows, total } = studioByChat(outputs, prices);
  if (!rows.length) return <p className="text-xs text-muted-foreground">Nothing made in Studio yet.</p>;
  const colored = rows.map((r, i) => ({ ...r, chat: r.id ? chats.find((c) => c.id === r.id) : undefined, color: r.id ? COLORS[i % COLORS.length] : 'bg-muted-foreground/40' }));
  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium tabular-nums">
          {fmtTokens(total.tokens)} tokens
          {total.cost !== undefined && (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              ({total.estimated ? '~' : ''}
              {fmtUsd(total.cost)})
            </span>
          )}
        </span>
        <span className="text-muted-foreground">Studio · {total.items} item{total.items === 1 ? '' : 's'}</span>
      </div>
      <div className="flex h-1.5 gap-px overflow-hidden rounded-full bg-muted">
        {colored.map((r) => (
          <div key={r.id ?? 'none'} className={r.color} style={{ width: `${(r.tokens / total.tokens) * 100}%` }} title={`${r.chat?.title ?? 'Not in a chat'}: ${r.tokens.toLocaleString()}`} />
        ))}
      </div>
      <ul className="space-y-1.5">
        {colored.map((r) => (
          <li key={r.id ?? 'none'} className="flex items-center gap-2">
            <span className={cn('size-2.5 shrink-0 rounded-[3px]', r.color)} />
            {r.chat ? (
              <Link to={chatPath(r.chat.id, null, notebookId)} className="min-w-0 flex-1 truncate hover:underline" title={r.chat.title}>
                {r.chat.title}
              </Link>
            ) : (
              <span className="min-w-0 flex-1 truncate" title="Made on this page, or in a chat that was deleted">
                Not in a chat
              </span>
            )}
            <span className="text-muted-foreground tabular-nums">
              {fmtTokens(r.tokens)}
              {r.cost !== undefined ? ` · ${r.estimated ? '~' : ''}${fmtUsd(r.cost)}` : ''}
            </span>
            <span className="w-10 text-right font-medium tabular-nums">{((r.tokens / total.tokens) * 100).toFixed(1)}%</span>
          </li>
        ))}
      </ul>
      <p className="text-[0.6875rem] text-muted-foreground">Separate calls: never sent to a chat, so they do not fill any chat's window. Each chat counts only what was made while it was open. They do count toward your provider's usage.</p>
    </div>
  );
}

// What making the summaries cost: spent once, when they were prepared.
export function SummaryTokens({ sources }: { sources: NotebookView['sources'] }) {
  const tokens = sources.reduce((n, s) => n + (s.summary?.tokens ?? 0), 0);
  if (!tokens) return null;
  return (
    <div className="space-y-1 text-xs">
      <span className="text-sm font-medium">Summaries · {fmtTokens(tokens)} tokens</span>
      <p className="text-[0.6875rem] text-muted-foreground">Spent once, when the summaries were prepared. Chats and Studio reuse them without spending more.</p>
    </div>
  );
}
