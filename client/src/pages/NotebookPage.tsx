import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { MessagesSquare } from 'lucide-react';
import { conversationsQuery, notebookQuery } from '@/api/queries.ts';
import { chatPath } from '@/lib/paths.ts';
import TopBar from '@/components/layout/TopBar.tsx';
import Composer from '@/components/chat/Composer.tsx';

// The middle of /notebooks/:id (see components/notebooks/Workspace.tsx): ask a question to start a chat, or open one.
export default function NotebookPage() {
  const { notebookId = '' } = useParams();
  const { data } = useQuery(notebookQuery(notebookId));
  const { data: all = [] } = useQuery(conversationsQuery(''));
  if (!data) return null;
  const chats = all.filter((c) => c.notebook_id === notebookId);
  const picked = data.sources.filter((s) => s.selected);

  return (
    <>
      <TopBar noInfo />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-6">
          <Composer notebookId={notebookId} placeholder={picked.length ? `Ask about ${picked.length === 1 ? picked[0].name : `${picked.length} sources`}` : `New chat in ${data.notebook.name}`} />
          {chats.length ? (
            <ul className="divide-y">
              {chats.map((c) => (
                <li key={c.id} className="rounded-md hover:bg-accent/50">
                  <Link to={chatPath(c.id, null, notebookId)} className="flex min-w-0 flex-col gap-0.5 px-3 py-3">
                    <span className="truncate text-sm font-medium">{c.title}</span>
                    <span className="text-xs text-muted-foreground">Last message {new Date(c.updated_at).toLocaleString()}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted-foreground">
              <MessagesSquare className="size-6" />
              Chats here answer from the sources that are ticked.
            </div>
          )}
        </div>
      </div>
    </>
  );
}
