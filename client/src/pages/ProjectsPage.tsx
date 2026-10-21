import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ArrowUpDown, Check, FolderOpen, Search, X } from 'lucide-react';
import { projectsQuery } from '@/api/queries.ts';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import NewProjectDialog from '@/components/projects/NewProjectDialog.tsx';

const SORTS = [
  ['activity', 'Recent activity'],
  ['name', 'Name'],
  ['created', 'Date created'],
] as const;
type Sort = (typeof SORTS)[number][0];

const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });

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
      <div className="mx-auto max-w-5xl space-y-8">
        <div className="flex items-center gap-2">
          <h1 className="mr-auto text-3xl font-semibold tracking-tight">Projects</h1>
          {searching ? (
            <div className="relative w-56">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input autoFocus className="pr-8 pl-8" placeholder="Search projects…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" />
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
            <Button variant="ghost" size="icon" aria-label="Search projects" title="Search" onClick={() => setSearching(true)}>
              <Search />
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Sort projects" title="Sort">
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
          <Button onClick={() => setCreating(true)}>New project</Button>
        </div>

        {shown.length ? (
          <ul className="grid gap-4 sm:grid-cols-2">
            {shown.map((p) => (
              <li key={p.id}>
                <Link to={`/projects/${p.id}`} className="flex h-full min-h-36 flex-col gap-2 rounded-xl border bg-card p-5 transition-colors hover:border-primary/50 hover:bg-accent/30">
                  <span className="truncate font-semibold">{p.name}</span>
                  {p.description && <span className="line-clamp-2 text-sm text-muted-foreground">{p.description}</span>}
                  <span className="mt-auto pt-3 text-xs text-muted-foreground">
                    {fmtDate(p.active_at ?? p.updated_at)}
                    {!!p.chats && ` · ${p.chats} chat${p.chats > 1 ? 's' : ''}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          !isPending && (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-12 text-center">
              <FolderOpen className="size-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{query ? 'No projects match your search.' : 'Group chats that share instructions and files into a project.'}</p>
              {!query && <Button onClick={() => setCreating(true)}>Create your first project</Button>}
            </div>
          )
        )}
      </div>
      <NewProjectDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
