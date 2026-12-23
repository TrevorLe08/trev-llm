import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Activity, BookOpen, BookPlus, Bot, Boxes, CircleHelp, Folder, FolderPlus, MessageSquare, Plug, Plus, Puzzle, Search, Settings, WandSparkles } from 'lucide-react';
import { conversationsQuery, notebooksQuery, projectsQuery } from '@/api/queries.ts';
import { boardsQuery } from '@/components/generation/boards.ts';
import { askNewBoard } from '@/state/generations.ts';
import { askNewNotebook } from '@/state/notebooks.ts';
import { chatPath } from '@/lib/paths.ts';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { EmojiImg } from '@/components/layout/EmojiPicker.tsx';
import { SECTIONS } from '@/components/help/sections.ts';
import { GUIDES } from '@/components/help/guides.ts';
import { useHelpLang } from '@/components/help/HelpLang.tsx';

type Kind = 'chat' | 'project' | 'notebook' | 'board' | 'help' | 'page' | 'action';
interface Item {
  key: string;
  kind: Kind;
  label: string;
  hint?: string;
  icon: ReactNode;
  run: () => void;
}
interface Section {
  kind: Kind;
  title?: string;
  items: Item[];
}

const TABS = [
  ['all', 'All'],
  ['chat', 'Chats'],
  ['project', 'Trevs'],
  ['notebook', 'Notebooks'],
  ['board', 'Generations'],
  ['help', 'Help'],
  ['page', 'Pages'],
] as const;
type Tab = (typeof TABS)[number][0];

const PAGES = [
  ['/trevs', Folder, 'Trevs'],
  ['/notebooks', BookOpen, 'Notebooks'],
  ['/generation', WandSparkles, 'Generation'],
  ['/agent', Bot, 'Agent'],
  ['/settings/providers', Boxes, 'Providers and models'],
  ['/models', Boxes, 'Roles'],
  ['/usage', Activity, 'Usage'],
  ['/tools/mcp', Plug, 'Tools · MCP'],
  ['/tools/skills', Puzzle, 'Tools · Skills'],
  ['/settings', Settings, 'Settings'],
  ['/help', CircleHelp, 'Help'],
] as const;

const RECENTS = 6; // chats and generations shown before anything is typed
const PER_SECTION = 6; // per kind on the "All" tab once a query is typed
const SECTION_TITLE: Record<Kind, string> = { chat: 'Chats', project: 'Trevs', notebook: 'Notebooks', board: 'Generations', help: 'Help', page: 'Pages', action: 'Actions' };

// Search palette: chats and agent runs (their titles and messages, searched by the server), projects, notebooks, generations, the Help
// guides (their titles and text, in both languages), pages, and quick actions.
export default function SearchDialog({ open, onOpenChange, onNewProject }: { open: boolean; onOpenChange: (open: boolean) => void; onNewProject: () => void }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const [lang] = useHelpLang();

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (open) return;
    setQ('');
    setDebounced('');
    setTab('all');
  }, [open]);
  useEffect(() => setActive(0), [q, debounced, tab]);

  // keepPreviousData: the list stays put while a new search loads instead of flashing empty
  const { data: chats = [] } = useQuery({ ...conversationsQuery(debounced), placeholderData: keepPreviousData, enabled: open });
  const { data: projects = [] } = useQuery({ ...projectsQuery, enabled: open });
  const { data: notebooks = [] } = useQuery({ ...notebooksQuery, enabled: open });
  const { data: boards = [] } = useQuery({ ...boardsQuery, enabled: open });

  const sections = useMemo((): Section[] => {
    const go = (to: string) => () => {
      onOpenChange(false);
      navigate(to);
    };
    const needle = q.trim().toLowerCase();
    const match = (s: string) => !needle || s.toLowerCase().includes(needle);
    const projectName = new Map(projects.map((p) => [p.id, p.name]));
    const notebookName = new Map(notebooks.map((n) => [n.id, n.name]));
    const actions: Item[] = [
      { key: 'a:chat', kind: 'action', label: 'New chat', icon: <Plus />, run: go('/') },
      { key: 'a:agent', kind: 'action', label: 'New agent task', icon: <Bot />, run: go('/agent') },
      {
        key: 'a:project',
        kind: 'action',
        label: 'New Trev',
        icon: <FolderPlus />,
        run: () => {
          onOpenChange(false);
          onNewProject();
        },
      },
      {
        key: 'a:notebook',
        kind: 'action',
        label: 'New notebook',
        icon: <BookPlus />,
        run: async () => {
          onOpenChange(false);
          const id = await askNewNotebook();
          if (id) navigate(`/notebooks/${id}`);
        },
      },
      {
        key: 'a:board',
        kind: 'action',
        label: 'New generation',
        icon: <WandSparkles />,
        run: async () => {
          onOpenChange(false);
          const id = await askNewBoard();
          if (id) navigate(`/generation/${id}`);
        },
      },
    ];
    const all: Record<Kind, Item[]> = {
      // the server already filtered the chats by `debounced`; until it catches up the previous list stays
      chat: chats.map((c) => ({
        key: `c:${c.id}`,
        kind: 'chat',
        label: c.title,
        // an agent run: named by its folder, or as one
        hint: c.agent_project_name || (c.agent_dir && c.agent_dir.split(/[\\/]/).filter(Boolean).at(-1)) || (c.agent_dir === '' && 'Agent') || (c.project_id && projectName.get(c.project_id)) || (c.notebook_id && notebookName.get(c.notebook_id)) || undefined,
        icon: c.agent_dir != null ? <Bot /> : <MessageSquare />,
        run: go(chatPath(c.id, c.project_id, c.notebook_id, c.agent_dir)),
      })),
      project: projects.filter((p) => match(p.name)).map((p) => ({ key: `p:${p.id}`, kind: 'project', label: p.name, icon: p.icon ? <EmojiImg emoji={p.icon} className="size-4" /> : <Folder />, run: go(`/trevs/${p.id}`) })),
      // a guide matches by its title or anything it says, in either language; shown in the language Help is read in
      help: SECTIONS.filter((h) => !needle || [h.title.vi, h.title.en, h.summary.vi, h.summary.en, GUIDES[h.id]?.vi ?? '', GUIDES[h.id]?.en ?? ''].some(match))
        .sort((x, y) => +[y.title.vi, y.title.en].some(match) - +[x.title.vi, x.title.en].some(match)) // a title that matches first
        .map((h) => ({
          key: `h:${h.id}`,
          kind: 'help',
          label: h.title[lang],
          hint: h.summary[lang],
          icon: <h.icon />,
          run: go(`/help/${h.id}`),
        })),
      notebook: notebooks.filter((n) => match(n.name)).map((n) => ({ key: `n:${n.id}`, kind: 'notebook', label: n.name, icon: n.icon ? <EmojiImg emoji={n.icon} className="size-4" /> : <BookOpen />, run: go(`/notebooks/${n.id}`) })),
      board: boards.filter((b) => match(b.name)).map((b) => ({ key: `b:${b.id}`, kind: 'board', label: b.name, hint: `${b.items ?? 0} item${b.items === 1 ? '' : 's'}`, icon: <WandSparkles />, run: go(`/generation/${b.id}`) })),
      page: PAGES.filter(([, , name]) => match(name)).map(([to, Icon, name]) => ({ key: `g:${to}`, kind: 'page', label: name, icon: <Icon />, run: go(to) })),
      action: actions.filter((a) => match(a.label)),
    };
    if (tab !== 'all') return [{ kind: tab, items: all[tab] }];
    if (!needle) {
      const at = new Map<string, number>([...chats.map((c) => [`c:${c.id}`, c.updated_at] as const), ...boards.map((b) => [`b:${b.id}`, b.updated_at] as const)]);
      return [
        { kind: 'chat', title: 'Recents', items: [...all.chat, ...all.board].sort((x, y) => at.get(y.key)! - at.get(x.key)!).slice(0, RECENTS) },
        { kind: 'action', items: all.action },
      ];
    }
    return (['chat', 'project', 'notebook', 'board', 'help', 'page', 'action'] as Kind[]).map((kind) => ({ kind, items: all[kind].slice(0, PER_SECTION) }));
  }, [q, tab, chats, projects, notebooks, boards, lang, navigate, onOpenChange, onNewProject]);

  const flat = sections.flatMap((s) => s.items);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, flat.length]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (flat.length) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      flat[active]?.run();
    } else if (e.key === 'Tab') {
      e.preventDefault(); // Tab / Shift+Tab step through the types
      const i = TABS.findIndex(([id]) => id === tab);
      setTab(TABS[(i + (e.shiftKey ? -1 : 1) + TABS.length) % TABS.length][0]);
    }
  };

  let index = -1;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[20%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl" onKeyDown={onKeyDown} aria-describedby={undefined}>
        <DialogTitle className="sr-only">Search</DialogTitle>
        <div className="flex items-center gap-2 px-4 pt-4">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search chats, agent runs, Trevs, notebooks, generations, Help…"
            aria-label="Search"
            className="min-w-0 flex-1 bg-transparent py-1 pr-6 text-base outline-hidden placeholder:text-muted-foreground"
          />
        </div>
        <div className="flex gap-1 overflow-x-auto border-b px-3 py-2" role="tablist" aria-label="Type">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn('cursor-pointer rounded-md px-2.5 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground', tab === id && 'bg-muted font-medium text-foreground')}
            >
              {label}
            </button>
          ))}
        </div>
        <div ref={listRef} className="max-h-[50dvh] min-h-24 overflow-y-auto p-2" role="listbox" aria-label="Results">
          {!flat.length && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No results</p>}
          {sections.map(
            (s) =>
              s.items.length > 0 && (
                <div key={s.kind} className="mb-1">
                  {tab === 'all' && <div className="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">{s.title ?? SECTION_TITLE[s.kind]}</div>}
                  {s.items.map((it) => {
                    const i = ++index;
                    return (
                      <button
                        key={it.key}
                        role="option"
                        aria-selected={i === active}
                        data-active={i === active}
                        onClick={it.run}
                        onMouseMove={() => i !== active && setActive(i)}
                        className={cn('flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left text-sm [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground', i === active && 'bg-muted')}
                      >
                        {it.icon}
                        <span className="max-w-[70%] shrink-0 truncate">{it.label}</span>
                        {it.hint && <span className="min-w-0 flex-1 truncate text-muted-foreground">· {it.hint}</span>}
                      </button>
                    );
                  })}
                </div>
              ),
          )}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t px-4 py-2 text-xs text-muted-foreground">
          <span>↑↓ move</span>
          <span>↵ open</span>
          <span>Tab change type</span>
          <span>Esc close</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
