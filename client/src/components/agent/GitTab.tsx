import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { ExternalLink, GitBranch, GitCommitHorizontal, GitMerge, GitPullRequest, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { guard } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import type { WorktreeStatus } from '@/types.ts';

const fmt = (n: number) => n.toLocaleString('en');

// An agent run's Git tab, when it works in worktrees (Run settings → Worktree; server agent/worktree.ts): the branch of
// each, what changed since its base, and Commit, Push and Create PR, which only the user starts.
export default function GitTab({ conversationId, busy, multi }: { conversationId: string; busy: boolean; multi: boolean }) {
  const key = ['git', conversationId];
  const { data, isPending } = useQuery({ queryKey: key, queryFn: () => api<{ worktrees: WorktreeStatus[] }>(`/conversations/${conversationId}/git`), refetchInterval: busy ? 5000 : false });
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  if (isPending) return <Spinner className="mx-auto mt-8 size-5" />;
  if (!data?.worktrees.length) return <p className="py-12 text-center text-muted-foreground">No git repository in this run&apos;s folders.</p>;
  return (
    <div className="space-y-4">
      {data.worktrees.map((w, i) => (
        <Worktree key={w.path} conversationId={conversationId} root={i} w={w} busy={busy} multi={multi} onDone={refresh} />
      ))}
    </div>
  );
}

function Worktree({ conversationId, root, w, busy, multi, onDone }: { conversationId: string; root: number; w: WorktreeStatus; busy: boolean; multi: boolean; onDone: () => void }) {
  const [, setParams] = useSearchParams();
  const [doing, setDoing] = useState<'' | 'message' | 'commit' | 'squash' | 'push' | 'pr'>('');
  const [box, setBox] = useState<'commit' | 'squash'>('commit'); // what the message box is for
  const [message, setMessage] = useState<string | null>(null); // the message box, open when not null
  const act = async (what: typeof doing, fn: () => Promise<unknown>) => {
    setDoing(what);
    await guard(fn);
    setDoing('');
    onDone();
  };
  // the box opens with a message the title model wrote: for what is not committed, or for the whole branch (squash)
  const start = (kind: typeof box) =>
    act('message', async () => {
      const m = (await api<{ message: string }>(`/conversations/${conversationId}/git/message?root=${root}${kind === 'squash' ? '&of=branch' : ''}`)).message;
      setBox(kind);
      setMessage(m);
    });
  const commit = () =>
    act(box, async () => {
      await api(`/conversations/${conversationId}/git/${box}`, 'POST', { root, message });
      setMessage(null);
      toast.success(box === 'squash' ? `Squashed into ${w.base}` : 'Committed');
    });
  const pushIt = () => act('push', async () => (await api(`/conversations/${conversationId}/git/push`, 'POST', { root }), toast.success(`Pushed ${w.branch}`)));
  const pr = () =>
    act('pr', async () => {
      const out = await api<{ url: string } | { open: string }>(`/conversations/${conversationId}/git/pr`, 'POST', { root });
      if ('open' in out) window.open(out.open, '_blank', 'noopener,noreferrer');
      else toast.success('Pull request opened', { action: { label: 'View', onClick: () => window.open(out.url, '_blank', 'noopener,noreferrer') } });
    });

  if (w.missing) return <p className="rounded-lg border px-3 py-2 text-muted-foreground">The worktree of {w.branch} is gone ({w.path}).</p>;
  // the Files tab lists paths from the project folder, which may be a subfolder of the worktree
  const inside = w.work.slice(w.path.length + 1).replace(/\\/g, '/');
  const rootName = w.work.split(/[\\/]/).filter(Boolean).at(-1);
  const open = (p: string) => {
    const rel = inside ? (p.startsWith(`${inside}/`) ? p.slice(inside.length + 1) : null) : p;
    if (rel !== null) setParams((q) => (q.set('file', multi ? `${rootName}/${rel}` : rel), q), { replace: true });
  };
  const pushed = w.unpushed === 0;
  const isRepo = w.kind === 'repo';
  const defaultBase = w.base ? w.base.replace(/^origin\//, '') : '';
  const canPush = !w.detached && !pushed && (isRepo ? (w.unpushed !== null ? w.unpushed > 0 : w.commits > 0) : w.commits > 0);
  const canPr = !w.detached && w.github && w.commits > 0 && (!isRepo || (!!defaultBase && w.branch !== defaultBase));
  return (
    <section className="space-y-3" aria-label={`Branch ${w.branch}`}>
      <div className="rounded-lg border bg-background px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2" title={w.path}>
          <GitBranch className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-mono text-[13px] font-medium">{w.detached ? `detached at ${w.branch}` : w.branch}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {isRepo ? `working tree${w.base ? ` · tracking ${w.base}` : ''}` : <>from <span className="font-mono">{w.base}</span></>}
          {(!isRepo || w.commits > 0) && ` · ${w.commits} commit${w.commits === 1 ? '' : 's'}`}
          {w.uncommitted > 0 && ` · ${w.uncommitted} not committed`}
          {w.unpushed === null ? (isRepo ? ' · no upstream' : ' · not pushed') : w.unpushed > 0 ? ` · ${w.unpushed} not pushed` : ' · pushed'}
        </p>
        <p className="mt-1.5 text-sm tabular-nums">
          <span className="text-green-600 dark:text-green-400">+{fmt(w.added)}</span> <span className="text-red-600 dark:text-red-400">−{fmt(w.removed)}</span>
          <span className="text-xs text-muted-foreground">
            {' '}
            in {w.files.length} file{w.files.length === 1 ? '' : 's'}
          </span>
        </p>
      </div>

      {message !== null ? (
        <div className="space-y-2">
          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} aria-label="Commit message" className="text-sm" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setMessage(null)}>
              Cancel
            </Button>
            <Button size="sm" disabled={!message.trim() || !!doing || busy} onClick={() => void commit()} title={busy ? 'Wait for the run to finish' : undefined}>
              {doing === box ? <Spinner className="size-4" /> : box === 'squash' ? <GitMerge /> : <GitCommitHorizontal />} {box === 'squash' ? `Squash into ${w.base}` : 'Commit all'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {w.uncommitted > 0 && (
            <Button variant="outline" size="sm" disabled={!!doing || busy} onClick={() => void start('commit')} title={busy ? 'Wait for the run to finish' : isRepo ? 'Commit all working tree changes' : 'Commit every change in the worktree'}>
              {doing === 'message' ? <Spinner className="size-4" /> : <GitCommitHorizontal />} Commit
            </Button>
          )}
          {/* a branch not pushed yet, all committed: one commit on top of its base, which moves to it */}
          {!isRepo && w.commits > 0 && w.local && w.unpushed === null && w.uncommitted === 0 && (
            <Button variant="outline" size="sm" disabled={!!doing || busy} onClick={() => void start('squash')} title={`Rebase on ${w.base}, make the commits one, and move ${w.base} to it`}>
              {doing === 'message' && box === 'squash' ? <Spinner className="size-4" /> : <GitMerge />} Squash into {w.base}
            </Button>
          )}
          {canPush && (
            <Button variant="outline" size="sm" disabled={!!doing} onClick={() => void pushIt()} title={`git push -u origin ${w.branch}`}>
              {doing === 'push' ? <Spinner className="size-4" /> : <Upload />} Push
            </Button>
          )}
          {w.pr ? (
            <Button variant="outline" size="sm" asChild>
              <a href={w.pr} target="_blank" rel="noopener noreferrer">
                <ExternalLink /> View PR
              </a>
            </Button>
          ) : (
            canPr && (
              <Button size="sm" disabled={!!doing} onClick={() => void pr()} title={w.gh ? `gh pr create into ${defaultBase}` : "GitHub CLI is not signed in: pushes, then opens GitHub's page for the pull request"}>
                {doing === 'pr' ? <Spinner className="size-4" /> : <GitPullRequest />} Create PR
              </Button>
            )
          )}
        </div>
      )}
      {w.github && !w.gh && !w.pr && canPr && <p className="text-xs text-muted-foreground">GitHub CLI unavailable: Create PR opens the page on GitHub.</p>}

      {w.files.length > 0 && (
        <ul className="divide-y rounded-lg border bg-background" aria-label="Changed files">
          {w.files.map((f) => (
            <li key={f.path}>
              <button type="button" onClick={() => open(f.path)} className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:bg-accent/50">
                <span className="min-w-0 flex-1 truncate font-mono text-xs" title={f.path}>
                  {f.path}
                </span>
                {f.binary ? (
                  <span className="text-xs text-muted-foreground">binary</span>
                ) : (
                  <span className="shrink-0 text-xs tabular-nums">
                    <span className="text-green-600 dark:text-green-400">+{fmt(f.added)}</span> <span className="text-red-600 dark:text-red-400">−{fmt(f.removed)}</span>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
