import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { BookOpen } from 'lucide-react';
import { notebooksQuery } from '@/api/queries.ts';
import { createNotebook } from '@/state/notebooks.ts';
import { Button } from '@/components/ui/button';
import { ask } from '@/components/layout/AskDialog.tsx';

const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });

export default function NotebooksPage() {
  const { data: notebooks = [], isPending } = useQuery(notebooksQuery);
  const navigate = useNavigate();
  const create = async () => {
    const name = await ask({ title: 'New notebook', description: 'A notebook holds sources (PDF, Word, text…) and chats that answer from them.', input: '', confirm: 'Create' });
    const id = name && (await createNotebook(name.trim()));
    if (id) navigate(`/notebooks/${id}`);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="mx-auto max-w-5xl space-y-8">
        <div className="flex items-center gap-2">
          <h1 className="mr-auto text-3xl font-semibold tracking-tight">Notebooks</h1>
          <Button onClick={() => void create()}>New notebook</Button>
        </div>
        {notebooks.length ? (
          <ul className="grid gap-4 sm:grid-cols-2">
            {notebooks.map((n) => (
              <li key={n.id}>
                <Link to={`/notebooks/${n.id}`} className="flex h-full min-h-32 flex-col gap-2 rounded-xl border bg-card p-5 transition-colors hover:border-primary/50 hover:bg-accent/30">
                  <span className="truncate font-semibold">{n.name}</span>
                  <span className="mt-auto pt-3 text-xs text-muted-foreground">
                    {fmtDate(n.active_at ?? n.updated_at)} · {n.sources ?? 0} source{n.sources === 1 ? '' : 's'}
                    {!!n.chats && ` · ${n.chats} chat${n.chats > 1 ? 's' : ''}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          !isPending && (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-12 text-center">
              <BookOpen className="size-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">Add your documents to a notebook, then ask questions about them.</p>
              <Button onClick={() => void create()}>Create your first notebook</Button>
            </div>
          )
        )}
      </div>
    </div>
  );
}
