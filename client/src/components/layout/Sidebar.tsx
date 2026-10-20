import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, NavLink, useLocation, useMatch, useNavigate } from 'react-router';
import { Boxes, Check, ChevronUp, Loader2, MessageSquare, Monitor, Moon, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Plug, Plus, Puzzle, Search, Settings, SlidersHorizontal, Sun, Trash2 } from 'lucide-react';
import { setTheme, toggleSidebar, useStore, type Theme } from '@/state/store.ts';
import { deleteConversation, renameConversation } from '@/state/chat.ts';
import { conversationsQuery } from '@/api/queries.ts';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { ask } from '@/components/layout/AskDialog.tsx';
import { UserAvatar } from '@/components/profile/Profile.tsx';

// Grouped under one "Manage" menu; Chat stays a direct link.
const MANAGE = [
  ['/models', Boxes, 'Models'],
  ['/mcp', Plug, 'MCP'],
  ['/skills', Puzzle, 'Skills'],
  ['/settings', Settings, 'Settings'],
] as const;

const navClass = ({ isActive }: { isActive: boolean }, extra = '') =>
  cn(buttonVariants({ variant: 'ghost', size: extra ? 'default' : 'icon' }), 'hover:bg-sidebar-accent', isActive && 'bg-sidebar-accent text-sidebar-accent-foreground', extra);

const THEMES = [
  ['light', Sun, 'Light'],
  ['dark', Moon, 'Dark'],
  ['system', Monitor, 'System'],
] as const satisfies readonly (readonly [Theme, unknown, string])[];

// `rail`: the collapsed sidebar's icon-only button, menu opening to the right.
function ManageMenu({ rail }: { rail?: boolean }) {
  const { pathname } = useLocation();
  const active = MANAGE.some(([to]) => pathname.startsWith(to)) && pathname !== '/settings/profile';
  const theme = useStore((s) => s.theme);
  const dark = useStore((s) => s.dark);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(navClass({ isActive: active }, rail ? '' : 'w-full justify-start'), 'data-[state=open]:bg-sidebar-accent')} aria-label="Manage" title="Models, MCP, Skills, Settings">
        <SlidersHorizontal />
        {!rail && (
          <>
            Manage <ChevronUp className="ml-auto text-muted-foreground" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={rail ? 'right' : 'top'} align={rail ? 'end' : 'start'} className={rail ? 'w-44' : 'w-(--radix-dropdown-menu-trigger-width)'}>
        {MANAGE.map(([to, Icon, text]) => (
          <DropdownMenuItem key={to} asChild className="aria-[current=page]:bg-accent">
            <NavLink to={to}>
              <Icon /> {text}
            </NavLink>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            {dark ? <Moon /> : <Sun />} Theme
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {THEMES.map(([id, Icon, text]) => (
              <DropdownMenuItem key={id} onSelect={() => setTheme(id)}>
                <Icon /> {text}
                <Check className={cn('ml-auto', id !== theme && 'invisible')} />
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function Sidebar() {
  const showSidebar = useStore((s) => s.showSidebar);
  const width = useStore((s) => s.sidebarWidth);
  const currentId = useMatch('/chat/:conversationId')?.params.conversationId;
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  // keepPreviousData: the list stays put while a new search loads instead of flashing empty
  const { data: list = [] } = useQuery({ ...conversationsQuery(search), placeholderData: keepPreviousData });
  const streamingId = useStore((s) => s.streaming?.conversationId);
  const userName = useStore((s) => s.profile.name);

  // Collapsed: a thin icon rail so navigation and "new chat" stay one click away.
  if (!showSidebar)
    return (
      // the shell animates its width (see .panel-anim); the content inside keeps its own width and is clipped meanwhile
      <div style={{ width: 56 }} className="panel-anim shrink-0 overflow-hidden">
      <aside className="flex h-full w-14 flex-col items-center gap-1 border-r border-sidebar-border bg-sidebar py-3 text-sidebar-foreground">
        <Button variant="ghost" size="icon" onClick={toggleSidebar} aria-label="Open sidebar" title="Open sidebar">
          <PanelLeftOpen />
        </Button>
        <Button size="icon" asChild>
          <Link to="/chat" aria-label="New chat" title="New chat">
            <Plus />
          </Link>
        </Button>
        <nav className="mt-auto flex flex-col gap-1">
          <NavLink to="/chat" className={(s) => navClass(s)} aria-label="Chat" title="Chat">
            <MessageSquare />
          </NavLink>
          <ManageMenu rail />
        </nav>
      </aside>
      </div>
    );

  return (
    <div style={{ width }} className="panel-anim shrink-0 overflow-hidden">
    <aside style={{ width }} className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="space-y-2 p-3">
        <div className="flex gap-1">
          <Button asChild className="min-w-0 flex-1">
            <Link to="/chat">
              <Plus /> New chat
            </Link>
          </Button>
          <Button variant="ghost" size="icon" onClick={toggleSidebar} aria-label="Collapse sidebar" title="Collapse sidebar">
            <PanelLeftClose />
          </Button>
        </div>
        <div className="relative">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search chats…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search chats" />
        </div>
      </div>
      <div className="px-4 pb-1 text-xs font-medium text-muted-foreground">Chats</div>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2">
        {list.map((c) => (
          <li key={c.id} className={cn('group flex items-center rounded-md hover:bg-sidebar-accent', c.id === currentId && 'bg-sidebar-accent')}>
            <Link to={`/chat/${c.id}`} className="flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1.5 text-sm" title={c.title} aria-current={c.id === currentId ? 'page' : undefined}>
              {(c.active || c.id === streamingId) && <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" aria-label="AI is replying" />}
              <span className="truncate">{c.title}</span>
            </Link>
            {/* modal={false}: a modal menu closing while the ask dialog opens leaves the page unclickable */}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="mr-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                  aria-label={`Options for ${c.title}`}
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              {/* keep focus in the ask dialog instead of returning it to the menu button */}
              <DropdownMenuContent align="start" onCloseAutoFocus={(e) => e.preventDefault()}>
                <DropdownMenuItem
                  onSelect={async () => {
                    const title = await ask({ title: 'Rename chat', input: c.title, confirm: 'Save' });
                    if (title) void renameConversation(c.id, title);
                  }}
                >
                  <Pencil /> Rename
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={async () => {
                    const ok = await ask({ title: 'Delete chat?', description: `"${c.title}" will be deleted permanently.`, confirm: 'Delete', destructive: true });
                    if (ok === null) return;
                    if (c.id === currentId) navigate('/chat');
                    void deleteConversation(c.id);
                  }}
                >
                  <Trash2 /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
        {!list.length && <li className="px-2 py-4 text-center text-sm text-muted-foreground">{search ? 'No results' : 'No chats yet'}</li>}
      </ul>
      <nav className="space-y-0.5 border-t border-sidebar-border p-2">
        <NavLink to="/chat" className={(s) => navClass(s, 'w-full justify-start')}>
          <MessageSquare /> Chat
        </NavLink>
        <ManageMenu />
        <NavLink to="/settings/profile" className={(s) => navClass(s, 'w-full justify-start px-3')} title="Your profile">
          <UserAvatar className="-mx-0.5 size-5 text-[10px]" /> <span className="truncate">{userName || 'Profile'}</span>
        </NavLink>
      </nav>
    </aside>
    </div>
  );
}
