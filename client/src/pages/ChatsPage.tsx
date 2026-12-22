import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ArrowLeft, MessagesSquare, Search } from 'lucide-react';
import { conversationsQuery, notebooksQuery, projectsQuery } from '@/api/queries.ts';
import { ChatList } from '@/components/chat/ChatList.tsx';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { chatPath } from '@/lib/paths.ts';
import { cn } from '@/lib/utils';
import type { ConvSummary } from '@/types.ts';

const MODES = [
  ['all', 'All'],
  ['chat', 'Chats'],
  ['trev', 'Trevs'],
  ['notebook', 'Notebooks'],
  ['agent', 'Agent'],
] as const;
type Mode = (typeof MODES)[number][0];
const modeOf = (c: ConvSummary): Mode => (c.agent_dir != null ? 'agent' : c.project_id ? 'trev' : c.notebook_id ? 'notebook' : 'chat');

// Settings → Storage → All chats (/chats): every chat of every kind in one list, to find old ones and tick several
// and delete them together (ChatList). Deleting an agent task leaves its folder's files as they are.
export default function ChatsPage() {
  const { data: all } = useQuery(conversationsQuery(''));
  const trevs = useQuery(projectsQuery).data ?? [];
  const notebooks = useQuery(notebooksQuery).data ?? [];
  const [mode, setMode] = useState<Mode>('all');
  const [q, setQ] = useState('');
  const count = (m: Mode) => (all ?? []).filter((c) => m === 'all' || modeOf(c) === m).length;
  const needle = q.trim().toLowerCase();
  const list = (all ?? []).filter((c) => (mode === 'all' || modeOf(c) === mode) && (!needle || c.title.toLowerCase().includes(needle)));
  const where = (c: ConvSummary) => {
    const m = modeOf(c);
    if (m === 'agent') return `Agent · ${c.agent_project_name || (c.agent_dir ? (c.agent_dir.split(/[\\/]/).filter(Boolean).at(-1) ?? c.agent_dir) : 'Conversations')}`;
    if (m === 'trev') return `Trev · ${trevs.find((p) => p.id === c.project_id)?.name ?? '?'}`;
    if (m === 'notebook') return `Notebook · ${notebooks.find((n) => n.id === c.notebook_id)?.name ?? '?'}`;
    return 'Chat';
  };

  return (
    <div className="space-y-5">
      <header>
        <Link to="/settings/storage" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Storage
        </Link>
        <h1 className="mt-2 flex items-center gap-2.5 text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">
          <MessagesSquare className="size-6 text-muted-foreground" /> All chats
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Every chat, Trev and notebook chat and agent task. Hover a row to tick it; tick several to delete them together. Deleting an agent task keeps its folder's files.</p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-0.5 rounded-lg bg-muted p-0.5" role="tablist" aria-label="Kind of chat">
          {MODES.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={mode === id}
              onClick={() => setMode(id)}
              className={cn('cursor-pointer rounded-md px-2.5 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground', mode === id && 'bg-background font-medium text-foreground shadow-xs')}
            >
              {label} <span className="text-xs tabular-nums opacity-70">{count(id)}</span>
            </button>
          ))}
        </div>
        <div className="flex h-9 min-w-48 flex-1 items-center gap-2 rounded-lg border bg-card pl-2.5">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by title" aria-label="Find by title" className="h-full border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent" />
        </div>
      </div>

      {!all ? (
        <Spinner kind="busy" className="mx-auto size-5" />
      ) : list.length ? (
        <div className="overflow-hidden rounded-xl border bg-card">
          <ChatList chats={list} href={(c) => chatPath(c.id, c.project_id, c.notebook_id, c.agent_dir)} where={mode === 'all' ? where : undefined} />
        </div>
      ) : (
        <p className="rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground">{needle ? 'No chat has that in its title.' : 'No chats of this kind.'}</p>
      )}
    </div>
  );
}
