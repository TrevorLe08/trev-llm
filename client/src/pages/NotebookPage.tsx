import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { MessagesSquare } from 'lucide-react';
import { conversationsQuery, notebookQuery } from '@/api/queries.ts';
import { chatPath } from '@/lib/paths.ts';
import Composer from '@/components/chat/Composer.tsx';
import { ChatList } from '@/components/chat/ChatList.tsx';

// The middle of /notebooks/:id (see components/notebooks/Workspace.tsx): ask a question to start a chat, or open one.
export default function NotebookPage() {
  const { notebookId = '' } = useParams();
  const { data } = useQuery(notebookQuery(notebookId));
  const { data: all = [] } = useQuery(conversationsQuery(''));
  if (!data) return null;
  const chats = all.filter((c) => c.notebook_id === notebookId && c.agent_dir == null);
  const picked = data.sources.filter((s) => s.selected);

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-6">
          {chats.length ? (
            <ChatList chats={chats} href={(c) => chatPath(c.id, null, notebookId)} />
          ) : (
            <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted-foreground">
              <MessagesSquare className="size-6" />
              Chats here answer from the sources that are ticked.
            </div>
          )}
        </div>
      </div>
      {/* at the bottom, where a chat keeps it */}
      <Composer notebookId={notebookId} placeholder={picked.length ? `Ask about ${picked.length === 1 ? picked[0].name : `${picked.length} sources`}` : `New chat in ${data.notebook.name}`} />
    </>
  );
}
