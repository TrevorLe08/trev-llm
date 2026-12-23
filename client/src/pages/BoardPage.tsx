import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowDownUp, ArrowLeft, Check, ChevronDown, Film, FolderPlus, ImageIcon, LayoutGrid, Pencil, Search, UserRound } from 'lucide-react';
import { api } from '@/api/client.ts';
import { addPictures, arrange, boardQuery, EMPTY, fitAspect, KINDS, kindOf, makersQuery, refreshBoard, sendMake, shortId, SORTS, stacks, topOf, type BoardFolder, type BoardItem, type Draft, type Options, type Show, type Sort } from '@/components/generation/boards.ts';
import AgentPanel from '@/components/generation/AgentPanel.tsx';
import Card from '@/components/generation/Card.tsx';
import { FolderRow } from '@/components/generation/Folders.tsx';
import ItemView from '@/components/generation/ItemView.tsx';
import MakeBox, { useOptions } from '@/components/generation/MakeBox.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import { compose, composeAway } from '@/components/ui-intelligent/compose.ts';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { guard } from '@/state/store.ts';

const SHOWS = [
  ['all', LayoutGrid, 'Everything'],
  ['image', ImageIcon, 'Pictures'],
  ['character', UserRound, 'Characters'],
  ['video', Film, 'Videos'],
] as const;
const TOOL = 'flex h-7 w-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground';
const EMPTY_TEXT: Record<Show, string> = {
  all: 'Describe something below, or drop a picture on the box to start from it.',
  image: 'No pictures yet.',
  character: 'No characters yet. Make one with + → New character, or open a picture and keep it as a character. Then write @name in a prompt.',
  video: 'No videos yet. Open a picture and choose Make video.',
};

const SORT_KEY = 'generation-sort';
const savedSort = (): Sort => {
  const s = localStorage.getItem(SORT_KEY);
  return s && s in SORTS ? (s as Sort) : 'newest';
};

const dayOf = (ms: number) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(ms).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
};

export default function BoardPage() {
  const id = useParams().boardId!;
  const { data, error } = useQuery(boardQuery(id));
  const { data: makers } = useQuery(makersQuery);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [options, setOptions] = useOptions();
  const [show, setShow] = useState<Show>('all');
  const [sort, setSort] = useState(savedSort);
  const [find, setFind] = useState('');
  const [finding, setFinding] = useState(false);
  // the opened item is in the address, so the browser's Back closes it
  const [params, setParams] = useSearchParams();
  const setOpen = useCallback((id: string | null) => setParams((p) => (id ? p.set('item', id) : p.delete('item'), p), { replace: !id || new URLSearchParams(location.search).has('item') }), [setParams]); // one step back, however many were looked at
  const items = data?.items ?? [];
  // the agent's panel: ?chat= says which of its chats, the latest one without it, 'new' for the next
  const chat = params.get('chat');
  const agent = options.agent || !!chat;
  const setAgent = (on: boolean) => {
    setOptions({ ...options, agent: on });
    if (!on) setParams((p) => (p.delete('chat'), p), { replace: true });
  };
  const open = items.find((i) => i.id === params.get('item'));
  // its box takes the words once it is there; the open item goes along by itself (Composer)
  const openAgent = (text: string) => (composeAway(open ? text.replace(shortId(open), '').trimStart() : text), setDraft(EMPTY), setAgent(true));
  // a new version of the open item, asked of the agent: show it, and the next message is about it
  const versions = open ? items.filter((i) => i.root_id === open.root_id) : [];
  const last = versions.at(-1);
  const seen = useRef({ root: '', n: 0 });
  useEffect(() => {
    const was = seen.current;
    seen.current = { root: last?.root_id ?? '', n: versions.length };
    if (last && was.root === last.root_id && versions.length > was.n) setOpen(last.id);
  }, [last, versions.length, setOpen]);
  // the open folder is in the address too; the server is told, so what is made (by the agent as well) goes there
  const folders = data?.folders ?? [];
  const folder = folders.find((f) => f.id === params.get('folder'));
  const setFolder = (f: string | null) => setParams((p) => (f ? p.set('folder', f) : p.delete('folder'), p));
  const loaded = !!data;
  useEffect(() => {
    if (loaded) void api(`/boards/${id}`, 'PATCH', { openFolder: folder?.id ?? null }).catch(() => {});
  }, [id, loaded, folder?.id]);
  // the board shows what is in no folder; a search or a filter there looks in the folders too
  const top = !folder && show === 'all' && !find.trim();
  const here = folder ? items.filter((i) => i.folder_id === folder.id) : top ? items.filter((i) => !i.folder_id) : items;
  const cards = arrange(stacks(here, show, find), sort);
  const groups = new Map<string, BoardItem[][]>();
  for (const v of cards) {
    const name = sort === 'name' ? '' : sort === 'kind' ? KINDS[kindOf(v)] : dayOf((sort === 'changed' ? v.at(-1)! : v[0]).created_at); // by name: one list
    groups.set(name, [...(groups.get(name) ?? []), v]);
  }

  const make = async (o: Options, d: Draft) => {
    const made = await sendMake(id, o, d);
    await refreshBoard(id);
    return made;
  };
  const add = async (files: File[]) => (await addPictures(id, files)).map((i) => i.id);
  // these fill the box, the agent's while it is open: nothing is made (or paid for) until it is sent
  const start = (kind: 'image' | 'video', d: Draft, aspect?: string) => {
    if (open) setOpen(null);
    setOptions({ ...options, kind, count: kind === 'video' ? 1 : options.count, aspect: fitAspect(aspect ?? options.aspect, makers?.aspects[kind] ?? [options.aspect]) });
    setDraft(d);
  };
  const reuse = (i: BoardItem) => agent ? compose(i.prompt) : start(i.kind, { prompt: i.prompt, refs: i.refs.filter((r) => items.some((x) => x.id === r)) }, i.options.aspect);
  const again = (i: BoardItem) =>
    guard(async () => {
      const [made] = await make({ ...options, ...i.options, kind: i.kind, count: 1 }, { prompt: i.prompt, refs: i.refs });
      setOpen(made.id);
    });
  const character = async (i: BoardItem) => {
    const name = i.character ? '' : await ask({ title: 'Keep as a character', description: 'Write @name in a prompt to draw them again.', input: '', confirm: 'Keep' });
    if (name !== null) void guard(async () => (await api(`/boards/items/${i.id}`, 'PATCH', { character: name.trim() || null }), refreshBoard(id)));
  };
  const remove = async (i: BoardItem) => {
    const running = i.status === 'running';
    const versions = items.filter((v) => v.root_id === i.root_id && v.id !== i.id);
    const what = versions.length ? 'this version' : `this ${i.kind === 'video' ? 'video' : 'picture'}`;
    // one that was not made has nothing to lose
    const ok = i.status === 'error' ? '' : await ask({ title: running ? 'Stop making this?' : `Delete ${what}?`, description: running ? 'The provider may still bill it.' : 'It is deleted permanently.', confirm: running ? 'Stop' : 'Delete', destructive: true });
    if (ok === null) return;
    void guard(async () => {
      await api(`/boards/items/${i.id}`, 'DELETE');
      if (open?.id === i.id) setOpen(versions.at(-1)?.id ?? null);
      await refreshBoard(id);
    });
  };
  const rename = async () => {
    const name = await ask({ title: folder ? 'Rename folder' : 'Rename generation', input: folder?.name ?? data!.board.name, confirm: 'Rename' });
    if (name?.trim()) void guard(async () => (await api(folder ? `/boards/folders/${folder.id}` : `/boards/${id}`, 'PATCH', { name: name.trim() }), refreshBoard(id)));
  };
  const newFolder = async () => {
    const name = await ask({ title: 'New folder', input: '', confirm: 'Create' });
    if (!name?.trim()) return;
    const f = await guard(() => api<BoardFolder>(`/boards/${id}/folders`, 'POST', { name: name.trim() }));
    if (f) await refreshBoard(id);
    return f?.id;
  };
  const move = async (i: BoardItem, to: string | null) => {
    const f = to === 'new' ? await newFolder() : to;
    if (f !== undefined) void guard(async () => (await api(`/boards/items/${i.id}`, 'PATCH', { folder: f }), refreshBoard(id)));
  };
  const removeFolder = async (f: BoardFolder) => {
    const ok = await ask({ title: `Delete the folder "${f.name}"?`, description: 'What is in it stays, back on the board.', confirm: 'Delete', destructive: true });
    if (ok !== null) void guard(async () => (await api(`/boards/folders/${f.id}`, 'DELETE'), refreshBoard(id)));
  };

  if (error)
    return (
      <div className="m-auto space-y-3 text-center text-sm text-muted-foreground">
        <p>{error.message}</p>
        <Button asChild variant="outline">
          <Link to="/generation">All generations</Link>
        </Button>
      </div>
    );
  return (
    <div className="@container relative flex min-h-0 flex-1">
      <div className="relative flex min-w-0 flex-1 flex-col">
        <header inert={!!open} className="flex flex-wrap items-center gap-2 px-4 py-3">
          <div className="flex min-w-0 flex-1 basis-40 items-center gap-1">
            <Button asChild={!folder} variant="ghost" size="icon-sm" {...(folder && { onClick: () => setFolder(null), 'aria-label': 'Back to the board', title: 'Back to the board' })}>
              {folder ? (
                <ArrowLeft />
              ) : (
                <Link to="/generation" aria-label="All generations" title="All generations">
                  <ArrowLeft />
                </Link>
              )}
            </Button>
            {folder && (
              <button type="button" onClick={() => setFolder(null)} className="min-w-0 cursor-pointer truncate text-muted-foreground hover:text-foreground">
                {data?.board.name}
              </button>
            )}
            {folder && <span aria-hidden className="mx-1 text-muted-foreground">/</span>}
            <button type="button" onClick={() => void rename()} disabled={!data} className="group flex min-w-0 cursor-pointer items-center gap-2 font-medium" title="Rename">
              <h1 className="truncate">{folder?.name ?? data?.board.name ?? ''}</h1>
              <Pencil className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
            </button>
          </div>
          <div className="flex h-9 items-center gap-0.5 rounded-xl bg-muted p-1">
            <button type="button" aria-expanded={finding} aria-label="Search prompts" title="Search prompts" onClick={() => (setFinding(!finding), setFind(''))} className={TOOL}>
              <Search className="size-4" />
            </button>
            {finding && <input type="search" autoFocus value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (setFinding(false), setFind(''))} placeholder="Search prompts" aria-label="Search prompts" className="w-40 animate-in bg-transparent px-1 text-sm outline-none fade-in" />}
            <span aria-hidden className="mx-1 h-4 w-px bg-border" />
            <div role="group" aria-label="Show" className="flex gap-0.5">
              {SHOWS.map(([v, Icon, label]) => (
                <button key={v} type="button" aria-pressed={show === v} aria-label={label} title={label} onClick={() => setShow(v)} className={cn(TOOL, show === v && 'bg-foreground/15 text-foreground')}>
                  <Icon className="size-4" />
                </button>
              ))}
            </div>
            <span aria-hidden className="mx-1 h-4 w-px bg-border" />
            <DropdownMenu>
              <DropdownMenuTrigger aria-label={`Sort: ${SORTS[sort]}`} title={`Sort: ${SORTS[sort]}`} className={cn(TOOL, sort !== 'newest' && 'text-foreground')}>
                <ArrowDownUp className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-40">
                {(Object.keys(SORTS) as Sort[]).map((s) => (
                  <DropdownMenuItem key={s} onSelect={() => (setSort(s), localStorage.setItem(SORT_KEY, s))}>
                    {SORTS[s]} {s === sort && <Check className="ml-auto" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {!folder && (
              <button type="button" onClick={() => void newFolder()} aria-label="New folder" title="New folder" className={TOOL}>
                <FolderPlus className="size-4" />
              </button>
            )}
          </div>
          <span className="flex-1 max-md:hidden" />
        </header>
        <div inert={!!open} className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pt-1 pb-52" style={agent ? { paddingBottom: '1.5rem' } : undefined}>
          {top && folders.length > 0 && <FolderRow folders={folders} items={items} onOpen={setFolder} onDropItem={(i, f) => void move(items.find((x) => x.id === i)!, f)} onRemove={(f) => void removeFolder(f)} />}
          {[...groups].map(([name, list]) => (
            <details key={name} open className="group/s">
              <summary className={cn('mb-3 flex cursor-pointer list-none items-center gap-2 rounded-md text-sm text-muted-foreground outline-none after:h-px after:flex-1 after:bg-border hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50', !name && 'hidden')}>
                <ChevronDown className="size-4 -rotate-90 transition-transform group-open/s:rotate-0" />
                <h2>{name}</h2>
                <span className="text-xs tabular-nums opacity-70">{list.length}</span>
              </summary>
              <ul className="flex flex-wrap gap-3">
                {list.map((v) => (
                  <Card key={v[0].root_id} versions={v} folders={folders} onMove={(i, f) => void move(i, f)} onOpen={() => setOpen(topOf(v).id)} onReuse={reuse} onVideo={(i) => agent ? compose(`Make a video from ${shortId(i)}: `) : start('video', { prompt: '', refs: [i.id] }, i.options.aspect)} onRemove={(i) => void remove(i)} />
                ))}
              </ul>
            </details>
          ))}
          {data && !cards.length && !(top && folders.length) && <p className="mx-auto max-w-sm pt-[18vh] text-center text-sm text-balance text-muted-foreground">{find.trim() ? 'Nothing here matches that.' : folder && show === 'all' ? 'Nothing in this folder yet. What you make while it is open goes in it, or drag cards onto it from the board.' : agent && show === 'all' ? 'What the agent makes shows here.' : EMPTY_TEXT[show]}</p>}
        </div>
        {!agent && <div inert={!!open} className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-linear-to-t from-background to-transparent p-4 pt-10">
          <div className="pointer-events-auto w-full max-w-2xl">
            <MakeBox items={items} draft={draft} setDraft={setDraft} options={options} setOptions={setOptions} onAdd={add} onMake={async (o) => (await make(o, draft), setDraft(EMPTY))} onAgent={openAgent} />
          </div>
        </div>}
        {open && (
          <ItemView
            item={open}
            items={items}
            folders={folders}
            onMove={(i, f) => void move(i, f)}
            cards={cards}
            options={options}
            onAgent={agent ? undefined : openAgent}
            onOpen={setOpen}
            onAdd={add}
            onMake={async (o, d) => setOpen((await make(o, d))[0].id)}
            onReuse={reuse}
            onReference={agent ? undefined : (i) => start('image', { prompt: '', refs: [i.id] })}
            onAgain={(i) => void again(i)}
            onCharacter={(i) => void character(i)}
            onRemove={(i) => void remove(i)}
          />
        )}
      </div>
      {agent && data && (
        <AgentPanel
          boardId={id}
          notes={data.board.notes ?? ''}
          items={items}
          chats={data.chats}
          chatId={chat === 'new' ? undefined : (chat ?? data.chats[0]?.id)}
          makers={makers}
          onChat={(c) => setParams((p) => (p.set('chat', c ?? 'new'), p), { replace: true })}
          onOff={() => setAgent(false)}
        />
      )}
    </div>
  );
}
