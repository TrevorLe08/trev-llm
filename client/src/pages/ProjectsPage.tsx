import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, Check, FolderOpen, Plus, Search, X } from 'lucide-react';
import { projectsQuery } from '@/api/queries.ts';
import { deleteProject, updateProject } from '@/state/projects.ts';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import NewProjectDialog from '@/components/projects/NewProjectDialog.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import { CARD_GRID, OverviewCard, fmtDate } from '@/components/layout/OverviewCard.tsx';

const SORTS = [
  ['activity', 'Recent activity'],
  ['name', 'Name'],
  ['created', 'Date created'],
] as const;
type Sort = (typeof SORTS)[number][0];

export default function ProjectsPage() {
  const { data: projects = [], isPending } = useQuery(projectsQuery);
  const [creating, setCreating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('activity');

  const query = q.trim().toLowerCase();
  const shown = projects
    .filter((p) => !query || p.name.toLowerCase().includes(query) || p.description.toLowerCase().includes(query))
    .sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name) : sort === 'created' ? b.created_at - a.created_at : (b.active_at ?? b.updated_at) - (a.active_at ?? a.updated_at),
    );

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="mx-auto max-w-6xl space-y-8">
        <div className="flex items-center gap-2">
          <div className="mr-auto">
            <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">Trevs</h1>
            <p className="mt-1 text-sm text-muted-foreground">Chats that share the same instructions and files.</p>
          </div>
          {searching ? (
            <div className="relative w-56">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input autoFocus className="pr-8 pl-8" placeholder="Search Trevs…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search Trevs" />
              <Button
                variant="ghost"
                size="icon-xs"
                className="absolute top-1/2 right-1.5 -translate-y-1/2"
                aria-label="Close search"
                onClick={() => {
                  setQ('');
                  setSearching(false);
                }}
              >
                <X />
              </Button>
            </div>
          ) : (
            <Button variant="ghost" size="icon" aria-label="Search Trevs" title="Search" onClick={() => setSearching(true)}>
              <Search />
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Sort Trevs" title="Sort">
                <ArrowUpDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {SORTS.map(([id, label]) => (
                <DropdownMenuItem key={id} onSelect={() => setSort(id)}>
                  <Check className={cn(id !== sort && 'invisible')} /> {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button onClick={() => setCreating(true)}>
            <Plus /> New Trev
          </Button>
        </div>

        {shown.length ? (
          <ul className={CARD_GRID}>
            {shown.map((p) => (
              <OverviewCard
                key={p.id}
                id={p.id}
                to={`/trevs/${p.id}`}
                icon={FolderOpen}
                emoji={p.icon}
                onEmoji={(e) => void updateProject(p.id, { icon: e })}
                title={p.name}
                note={p.description}
                meta={`${fmtDate(p.active_at ?? p.updated_at)}${p.chats ? ` · ${p.chats} chat${p.chats > 1 ? 's' : ''}` : ''}`}
                onRename={async () => {
                  const name = await ask({ title: 'Rename Trev', input: p.name, confirm: 'Rename' });
                  if (name?.trim()) void updateProject(p.id, { name: name.trim() });
                }}
                onDelete={async () => {
                  const ok = await ask({
                    title: 'Delete Trev?',
                    description: `"${p.name}"${p.chats ? ` and its ${p.chats} chat${p.chats > 1 ? 's' : ''}` : ''} will be deleted permanently.`,
                    confirm: 'Delete',
                    destructive: true,
                  });
                  if (ok !== null) void deleteProject(p.id);
                }}
              />
            ))}
          </ul>
        ) : (
          !isPending && (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-12 text-center">
              <FolderOpen className="size-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{query ? 'No Trevs match your search.' : 'Group chats that share instructions and files into a Trev.'}</p>
              {!query && <Button onClick={() => setCreating(true)}>Create your first Trev</Button>}
            </div>
          )
        )}
      </div>
      <NewProjectDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
