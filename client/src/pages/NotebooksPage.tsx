import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { BookOpen, Plus } from 'lucide-react';
import { notebooksQuery } from '@/api/queries.ts';
import { askNewNotebook, deleteNotebook, renameNotebook, setNotebookIcon } from '@/state/notebooks.ts';
import { Button } from '@/components/ui/button';
import { ask } from '@/components/layout/AskDialog.tsx';
import { CARD_GRID, OverviewCard, fmtDate } from '@/components/layout/OverviewCard.tsx';

export default function NotebooksPage() {
  const { data: notebooks = [], isPending } = useQuery(notebooksQuery);
  const navigate = useNavigate();
  const create = async () => {
    const id = await askNewNotebook();
    if (id) navigate(`/notebooks/${id}`);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="mx-auto max-w-7xl space-y-8">
        <div className="flex items-center gap-2">
          <h1 className="mr-auto text-3xl font-semibold tracking-tight">Notebooks</h1>
          <Button className="rounded-full" onClick={() => void create()}>
            <Plus /> New notebook
          </Button>
        </div>
        {notebooks.length ? (
          <ul className={CARD_GRID}>
            {notebooks.map((n) => (
              <OverviewCard
                key={n.id}
                id={n.id}
                to={`/notebooks/${n.id}`}
                icon={BookOpen}
                emoji={n.icon}
                onEmoji={(e) => void setNotebookIcon(n.id, e)}
                title={n.name}
                meta={`${fmtDate(n.active_at ?? n.updated_at)} · ${n.sources ?? 0} source${n.sources === 1 ? '' : 's'}${n.chats ? ` · ${n.chats} chat${n.chats > 1 ? 's' : ''}` : ''}`}
                onRename={async () => {
                  const name = await ask({ title: 'Rename notebook', input: n.name, confirm: 'Rename' });
                  if (name?.trim()) void renameNotebook(n.id, name.trim());
                }}
                onDelete={async () => {
                  const ok = await ask({
                    title: 'Delete notebook?',
                    description: `"${n.name}"${n.chats ? ` and its ${n.chats} chat${n.chats > 1 ? 's' : ''}` : ''} will be deleted permanently. Files a project or another notebook also uses are kept.`,
                    confirm: 'Delete',
                    destructive: true,
                  });
                  if (ok !== null) void deleteNotebook(n.id);
                }}
              />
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
