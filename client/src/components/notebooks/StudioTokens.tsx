import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { conversationsQuery, studioQuery } from '@/api/queries.ts';
import { chatPath } from '@/lib/paths.ts';
import { studioByChat, studioSpend } from '@/lib/studio-tokens.ts';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';

// What Studio spent in the chat that is open ('' = none, nothing asked).
export function useStudioSpend(notebookId: string, chatId: string) {
  const { data: outputs = [] } = useQuery({ ...studioQuery(notebookId), enabled: !!notebookId });
  return studioSpend(outputs, chatId);
}

// On the notebook's page (no chat open): what Studio spent in each chat, and what was made outside one. Each of them
// is its own count: a chat only ever has the Studio made while it was open.
export default function StudioByChat({ notebookId }: { notebookId: string }) {
  const { data: outputs = [] } = useQuery(studioQuery(notebookId));
  const { data: chats = [] } = useQuery(conversationsQuery(''));
  const { chats: rows, total } = studioByChat(outputs);
  if (!rows.length) return <p className="text-xs text-muted-foreground">Nothing made in Studio yet.</p>;
  return (
    <div className="space-y-2 text-xs">
      <p className="font-medium">Studio, by chat</p>
      <ul className="space-y-1">
        {rows.map((r) => {
          const chat = r.id ? chats.find((c) => c.id === r.id) : undefined;
          return (
            <li key={r.id ?? 'none'} className="flex items-baseline gap-2">
              {chat ? (
                <Link to={chatPath(chat.id, null, notebookId)} className="min-w-0 flex-1 truncate hover:underline" title={chat.title}>
                  {chat.title}
                </Link>
              ) : (
                <span className="min-w-0 flex-1 truncate text-muted-foreground" title="Made on this page, or in a chat that was deleted">
                  Not in a chat
                </span>
              )}
              <span className="text-muted-foreground tabular-nums">{r.items} item{r.items === 1 ? '' : 's'}</span>
              <span className="w-12 text-right font-medium tabular-nums">{fmtTokens(r.tokens)}</span>
            </li>
          );
        })}
        <li className="flex items-baseline gap-2 border-t pt-1">
          <span className="flex-1">All</span>
          <span className="w-12 text-right font-medium tabular-nums">{fmtTokens(total.tokens)}</span>
        </li>
      </ul>
      <p className="text-[11px] text-muted-foreground">Separate calls: never sent to a chat, so they do not fill any chat's window. Each chat counts only what was made while it was open. They do count toward your provider's usage.</p>
    </div>
  );
}
