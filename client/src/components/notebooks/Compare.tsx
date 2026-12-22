import { Fragment, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Clock, Columns3, Download, NotebookPen, Play, Plus, RotateCcw, Scale, Sparkles, X } from 'lucide-react';
import { api } from '@/api/client.ts';
import { notebookQuery, queryClient, studioQuery } from '@/api/queries.ts';
import type { CompareContent, GroupKind, NotebookView, StudioOutput } from '@/types.ts';
import { guard } from '@/state/store.ts';
import { csv, downloadBlob, mdTable } from '@/lib/study-export.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { Rich } from '@/components/ui-intelligent/Tex.tsx';
import { Source } from '@/components/notebooks/StudyViews.tsx';
import { LANGUAGES, MoreOptions, SourcePicker } from '@/components/notebooks/StudioDialogs.tsx';

// Compare table (server chat/compare.ts): one row per source, one column per question. The dialog that starts one, and
// the table with its Run all, columns, added sources, exports and Save as note.
export const MAX_ROWS = 20; // server chat/compare.ts MAX_ROWS
const [MIN_COLS, MAX_COLS] = [2, 8];
const TRIAL = 3; // rows read first (server: TRIAL)
type Col = { id?: string; name: string };
const QUESTION_HINTS = ['What does each chapter teach, and how do they build on each other?', 'What must I know from each source for the final exam?', 'How do these sources differ on the same topic (e.g. how memory is organised)?'];
// what Studio checked before anything is sent: the model in the top bar, local only, a cloud send (Studio.tsx)
export type Who = { providerId: string; model: string; conversationId?: string };

function ColumnsEditor({ cols, onChange }: { cols: Col[]; onChange: (cols: Col[]) => void }) {
  return (
    <div className="space-y-2">
      {cols.map((c, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="w-4 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{i + 1}</span>
          <Input value={c.name} maxLength={300} placeholder="A question to ask each source" aria-label={`Column ${i + 1}`} onChange={(e) => onChange(cols.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
          <Button variant="ghost" size="icon-sm" disabled={cols.length <= MIN_COLS} aria-label={`Remove column ${i + 1}`} onClick={() => onChange(cols.filter((_, k) => k !== i))}>
            <X />
          </Button>
        </div>
      ))}
      {cols.length < MAX_COLS && (
        <Button variant="outline" size="sm" onClick={() => onChange([...cols, { name: '' }])}>
          <Plus /> Add column
        </Button>
      )}
    </div>
  );
}
const filled = (cols: Col[]) => cols.filter((c) => c.name.trim()).map((c) => ({ ...c, name: c.name.trim() }));

export function CompareDialog({ notebookId, sources, ready, onClose }: { notebookId: string; sources: NotebookView['sources']; ready: () => Promise<Who | null>; onClose: () => void }) {
  const [question, setQuestion] = useState('');
  const [cols, setCols] = useState<Col[]>([{ name: '' }, { name: '' }]);
  const [picked, setPicked] = useState(() => sources.filter((s) => s.selected).map((s) => s.id));
  const [language, setLanguage] = useState('auto');
  const [busy, setBusy] = useState<'suggest' | 'create' | null>(null);
  const names = filled(cols);
  const suggest = async () => {
    const who = await ready();
    if (!who) return;
    setBusy('suggest');
    const r = await guard(() => api<{ columns: string[] }>(`/notebooks/${notebookId}/studio/columns`, 'POST', { ...who, question: question.trim(), sources: picked }));
    setBusy(null);
    if (r) setCols(r.columns.map((name) => ({ name })));
  };
  const create = async () => {
    const who = await ready();
    if (!who) return;
    setBusy('create');
    const body = { ...who, question: question.trim(), columns: names.map((c) => c.name), sources: picked, language: language === 'auto' ? undefined : language };
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/compare`, 'POST', body));
    if (!list) return setBusy(null);
    queryClient.setQueryData(studioQuery(notebookId).queryKey, list);
    onClose();
  };
  const tooMany = picked.length > MAX_ROWS;
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="gap-5 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-lime-500/15 text-lime-600">
              <Columns3 className="size-4" />
            </span>
            Compare table
          </DialogTitle>
        </DialogHeader>
        <p className="-mt-2 text-sm text-muted-foreground">One row per source, one column per question. Each source is read on its own, and every answer shows the passage it came from.</p>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="compare-question" className="text-sm font-medium">
              Research question <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <SourcePicker sources={sources} picked={picked} onChange={setPicked} />
          </div>
          {tooMany && <p className="text-xs text-destructive">At most {MAX_ROWS} sources in one table.</p>}
          <textarea
            id="compare-question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={2000}
            rows={4}
            placeholder={['What the table should help you answer. Things to try', ...QUESTION_HINTS.map((h) => `   • ${h}`)].join('\n')}
            className="w-full resize-none rounded-lg border bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Columns</p>
            <Button variant="outline" size="sm" disabled={!!busy || !picked.length || tooMany} onClick={() => void suggest()} title="The model reads the question and a summary of each source, and suggests columns you can change">
              {busy === 'suggest' ? <Spinner kind="make" className="size-4" /> : <Sparkles />} Suggest columns
            </Button>
          </div>
          <ColumnsEditor cols={cols} onChange={setCols} />
        </div>
        <MoreOptions summary={LANGUAGES.find(([v]) => v === language)?.[1] ?? ''}>
          <div className="space-y-2">
            <p className="text-sm font-medium">Language</p>
            <Select value={language} onValueChange={setLanguage}>
              <SelectTrigger className="w-56" aria-label="Language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LANGUAGES.map(([v, label]) => (
                  <SelectItem key={v} value={v}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </MoreOptions>
        <DialogFooter className="items-center border-t pt-4 sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {!picked.length ? 'Pick at least one source.' : names.length < MIN_COLS ? `Write at least ${MIN_COLS} columns.` : `Reads ${Math.min(TRIAL, picked.length)} of ${picked.length} sources first, so you can check the columns; then Run all.`}
          </p>
          <Button onClick={() => void create()} disabled={!!busy || !picked.length || tooMany || names.length < MIN_COLS}>
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// N2: how the sources' answers in one column sit together (server chat/compare.ts reconcileColumn)
const GROUPS: Record<GroupKind, { label: string; className: string }> = {
  agree: { label: 'Agree', className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' },
  differ: { label: 'May conflict: check both passages', className: 'bg-red-500/15 text-red-700 dark:text-red-400' },
  scope: { label: 'Different conditions', className: 'bg-amber-500/15 text-amber-700 dark:text-amber-400' },
  single: { label: 'Only one source', className: 'bg-muted text-muted-foreground' },
};

function Groups({ c, col, busy, onAgain, onClose }: { c: CompareContent; col: { id: string; name: string }; busy: boolean; onAgain: () => void; onClose: () => void }) {
  const groups = c.reconcile?.[col.id]?.groups ?? [];
  return (
    <section className="space-y-3 rounded-xl border p-3" aria-label={`How the answers to ${col.name} compare`}>
      <div className="flex items-center gap-2">
        <Scale className="size-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{col.name}</p>
        <Button variant="outline" size="sm" disabled={busy} onClick={onAgain} title="Sorts the checked answers again">
          {busy ? <Spinner kind="make" className="size-4" /> : <RotateCcw />} Again
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
      {groups.map((g, i) => {
        const rows = g.rows.flatMap((id) => {
          const r = c.rows.find((x) => x.sourceId === id);
          const cell = r?.cells[col.id];
          return r && cell?.value ? [{ r, cell }] : [];
        });
        return (
          <div key={i} className="space-y-2">
            <p className="text-sm">
              <span className={cn('mr-2 rounded-full px-2 py-0.5 text-xs font-medium', GROUPS[g.kind].className)}>{GROUPS[g.kind].label}</span>
              <Rich text={g.reason} />
            </p>
            {/* differ: the passages side by side, to see the clash in the sources' own words */}
            <div className={cn('grid gap-2', g.kind === 'differ' && rows.length > 1 && 'sm:grid-cols-2')}>
              {rows.map(({ r, cell }) => (
                <div key={r.sourceId} className="space-y-1">
                  <p className="text-sm">
                    <span className="font-medium">{r.name}:</span> <Rich text={cell.value} />
                  </p>
                  {g.kind === 'differ' && <Source c={cell} />}
                </div>
              ))}
            </div>
          </div>
        );
      })}
      <p className="text-xs text-muted-foreground">Sorted by the model from the checked answers and their passages only (⚠ answers are left out). Open an answer in the table to read its passage.</p>
    </section>
  );
}

export function CompareTable({ notebookId, o }: { notebookId: string; o: StudioOutput }) {
  const c = o.content as unknown as CompareContent;
  const { data: nb } = useQuery(notebookQuery(notebookId));
  const [open, setOpen] = useState<{ row: string; col: string } | null>(null);
  const [editing, setEditing] = useState<Col[] | null>(null);
  const [adding, setAdding] = useState<string[]>([]);
  const [shownGroups, setShownGroups] = useState<string | null>(null); // a column id
  const [sorting, setSorting] = useState<string | null>(null);
  const busy = o.status === 'running' || !!sorting;
  const left = c.rows.filter((r) => r.status !== 'done').length;
  const present = new Set(nb?.sources.map((s) => s.id));
  const candidates = nb?.sources.filter((s) => !c.rows.some((r) => r.sourceId === s.id)) ?? [];
  const room = MAX_ROWS - c.rows.length;

  const act = async (body: object) => {
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}/compare`, 'POST', body));
    if (list) queryClient.setQueryData(studioQuery(notebookId).queryKey, list);
    return !!list;
  };
  const note = async () => {
    const v = await guard(() => api<NotebookView & { noteId: string }>(`/notebooks/${notebookId}/studio/${o.id}/note`, 'POST', {}));
    if (!v) return;
    queryClient.setQueryData(notebookQuery(notebookId).queryKey, v);
    toast.success('Saved as a note. It is not ticked, so chats do not read it as a source.');
  };
  const cellText = (rowStatus: string, v?: string) => v || (rowStatus === 'done' ? '—' : '');
  const exportCsv = () =>
    downloadBlob(
      `${o.title}.csv`,
      new Blob(
        [
          csv([
            ['Source', ...c.columns.flatMap((col) => [col.name, `${col.name}: passage`])],
            ...c.rows.map((r) => [
              r.name,
              ...c.columns.flatMap((col) => {
                const x = r.cells[col.id];
                return [cellText(r.status, x?.value), x?.value ? `${x.quote}${x.page ? ` (page ${x.page})` : ''}${x.verified ? '' : x.picture ? ' [read from the picture of the page]' : ' [not found in the source]'}` : ''];
              }),
            ]),
          ]),
        ],
        { type: 'text/csv;charset=utf-8' },
      ),
    );
  const exportMd = () => {
    const table = mdTable([['Source', ...c.columns.map((col) => col.name)], ...c.rows.map((r) => [r.name, ...c.columns.map((col) => cellText(r.status, r.cells[col.id]?.value))])]);
    downloadBlob(`${o.title}.md`, new Blob([`# ${o.title}\n\n${c.question ? `${c.question}\n\n` : ''}${table}\n`], { type: 'text/markdown;charset=utf-8' }));
  };
  const checked = (col: string) => c.rows.filter((r) => r.status === 'done' && r.cells[col]?.value && r.cells[col].verified).length;
  const reconcile = async (col: string) => {
    setSorting(col);
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}/reconcile`, 'POST', { column: col }));
    setSorting(null);
    if (!list) return;
    queryClient.setQueryData(studioQuery(notebookId).queryKey, list);
    setShownGroups(col);
  };
  const groupsCol = c.columns.find((col) => col.id === shownGroups && c.reconcile?.[col.id]);
  const toggle = (row: string, col: string) => setOpen(open?.row === row && open.col === col ? null : { row, col });
  const onKey = (e: KeyboardEvent, row: string, col: string) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle(row, col));

  return (
    <div className="space-y-3">
      {c.question && <p className="text-sm text-muted-foreground">{c.question}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {left > 0 && (
          <Button size="sm" disabled={busy} onClick={() => void act({ action: 'all' })} title="Reads the rows not read yet, and the ones that failed">
            <Play /> Run all ({left} left)
          </Button>
        )}
        <Button variant="outline" size="sm" disabled={busy} onClick={() => setEditing(c.columns.map((col) => ({ ...col })))}>
          <Columns3 /> Columns
        </Button>
        {candidates.length > 0 && room > 0 && (
          <span className="flex items-center gap-1.5">
            <SourcePicker sources={candidates} picked={adding} onChange={(ids) => setAdding(ids.slice(0, room))} />
            <Button variant="outline" size="sm" disabled={busy || !adding.length} onClick={() => void act({ action: 'add', sources: adding }).then((ok) => ok && setAdding([]))}>
              <Plus /> Add
            </Button>
          </span>
        )}
        <span className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv}>
            <Download /> CSV
          </Button>
          <Button variant="outline" size="sm" onClick={exportMd}>
            <Download /> Markdown
          </Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void note()}>
            <NotebookPen /> Save as note
          </Button>
        </span>
      </div>
      {busy && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner kind="make" className="size-3.5" /> {o.progress || 'Reading…'}
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/60">
            <tr>
              <th className="px-3 py-2 font-medium">Source</th>
              {c.columns.map((col) => (
                <th key={col.id} className="min-w-48 px-3 py-2 font-medium">
                  <span className="flex items-start gap-1">
                    <span className="flex-1">{col.name}</span>
                    <Button
                      variant={shownGroups === col.id ? 'secondary' : 'ghost'}
                      size="icon-xs"
                      className="-my-0.5 shrink-0"
                      disabled={sorting === col.id || (!c.reconcile?.[col.id] && (busy || checked(col.id) < 2))}
                      aria-label={`Compare the answers to ${col.name}`}
                      title={c.reconcile?.[col.id] ? 'Show where the answers agree and differ' : checked(col.id) < 2 ? 'Needs at least 2 checked answers' : 'Sort the answers: agree, differ, different conditions, only one source'}
                      onClick={() => (c.reconcile?.[col.id] ? setShownGroups(shownGroups === col.id ? null : col.id) : void reconcile(col.id))}
                    >
                      {sorting === col.id ? <Spinner kind="make" className="size-3.5" /> : <Scale />}
                    </Button>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {c.rows.map((r) => {
              const gone = nb && !present.has(r.sourceId);
              const shown = open?.row === r.sourceId ? r.cells[open.col] : undefined;
              return (
                <Fragment key={r.sourceId}>
                  <tr className="border-t align-top">
                    <td className="max-w-56 px-3 py-2">
                      <span className="flex items-start gap-1.5 font-medium break-words">
                        {r.status === 'running' ? (
                          <Spinner kind="make" className="mt-0.5 size-3.5 shrink-0" />
                        ) : r.status === 'pending' ? (
                          <Clock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-label="Not read yet" />
                        ) : r.status === 'error' ? (
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-label="Failed" />
                        ) : null}
                        {r.name}
                      </span>
                      {gone && <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">Removed from the notebook</p>}
                      {r.status === 'error' && <p className="mt-0.5 text-xs text-destructive">{r.error}</p>}
                      {r.status === 'error' && !gone && (
                        <Button variant="outline" size="sm" className="mt-1 h-6 px-2 text-xs" disabled={busy} onClick={() => void act({ action: 'row', sourceId: r.sourceId })}>
                          <RotateCcw /> Try again
                        </Button>
                      )}
                    </td>
                    {c.columns.map((col) => {
                      const x = r.cells[col.id];
                      const isOpen = open?.row === r.sourceId && open.col === col.id;
                      return x?.value ? (
                        <td
                          key={col.id}
                          tabIndex={0}
                          aria-expanded={isOpen}
                          title={x.verified ? `${x.source}${x.page ? `, page ${x.page}` : ''}` : x.picture ? `Read from the picture of page ${x.page}: check it there` : 'The passage was not found in the source: check it'}
                          className={cn('cursor-pointer px-3 py-2 transition-colors outline-none hover:bg-accent/40 focus-visible:bg-accent/40', isOpen && 'bg-muted/40')}
                          onClick={() => toggle(r.sourceId, col.id)}
                          onKeyDown={(e) => onKey(e, r.sourceId, col.id)}
                        >
                          {!x.verified && <AlertTriangle className="mr-1.5 inline size-3.5 -translate-y-px text-amber-600 dark:text-amber-400" aria-label="Not verified" />}
                          <Rich text={x.value} />
                        </td>
                      ) : (
                        <td key={col.id} className="px-3 py-2 text-muted-foreground">
                          {cellText(r.status, x?.value)}
                        </td>
                      );
                    })}
                  </tr>
                  {shown?.value && (
                    <tr className="bg-muted/40">
                      <td colSpan={c.columns.length + 1} className="px-3 pb-3">
                        <p className="mb-1 text-xs font-medium">{c.columns.find((col) => col.id === open!.col)?.name}</p>
                        <Source c={shown} picture={shown.picture} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {groupsCol && <Groups c={c} col={groupsCol} busy={busy} onAgain={() => void reconcile(groupsCol.id)} onClose={() => setShownGroups(null)} />}
      <p className="text-xs text-muted-foreground">Click an answer to see the passage it came from. ⚠ marks one whose passage was not found in the source: check it before trusting it. — means the source does not say.</p>
      {editing && (
        <Dialog open onOpenChange={(v) => !v && setEditing(null)}>
          <DialogContent className="gap-4 sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Columns</DialogTitle>
            </DialogHeader>
            <p className="-mt-1 text-sm text-muted-foreground">A new or reworded column is asked of the rows already read; the others keep their answers.</p>
            <ColumnsEditor cols={editing} onChange={setEditing} />
            <DialogFooter>
              <Button disabled={filled(editing).length < MIN_COLS} onClick={() => void act({ action: 'columns', columns: filled(editing) }).then((ok) => ok && setEditing(null))}>
                Save
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
