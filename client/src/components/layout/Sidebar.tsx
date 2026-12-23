import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, NavLink, useLocation, useMatch, useNavigate } from 'react-router';
import { WandSparkles, Activity, BookOpen, ImageIcon, BookOpenText, BookPlus, Boxes, Check, CircleHelp, ChevronDown, ChevronUp, Code2, Lock, Folder, FolderInput, FolderOpen, FolderPlus, MessageSquare, Monitor, Moon, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Search, Settings, SlidersHorizontal, Sun, Trash2, Wrench } from 'lucide-react';
import { closeDrawer, setTheme, sidebarVisible, toggleFold, toggleSidebar, useStore, type Theme } from '@/state/store.ts';
import Drawer from '@/components/layout/Drawer.tsx';
import { deleteAgentProject, deleteConversation, deleteConversations, renameConversation } from '@/state/chat.ts';
import { moveConversation } from '@/state/projects.ts';
import { askNewNotebook } from '@/state/notebooks.ts';
import { EmojiImg } from '@/components/layout/EmojiPicker.tsx';
import { chatPath } from '@/lib/paths.ts';
import { comboOf, sameCombo } from '@/lib/hotkeys.ts';
import { useHotkeys } from '@/state/hotkeys.ts';
import type { AgentProject, ConvSummary, Project } from '@/types.ts';
import type { LucideIcon } from 'lucide-react';
import AgentProjectDialog from '@/components/agent/AgentProjectDialog.tsx';
import NewProjectDialog from '@/components/projects/NewProjectDialog.tsx';
import SearchDialog from '@/components/layout/SearchDialog.tsx';
import { agentProjectsQuery, authQuery, conversationsQuery, notebooksQuery, projectsQuery } from '@/api/queries.ts';
import { lockApp } from '@/state/privacy.ts';
import { setImageOn, useAppearance } from '@/state/appearance.ts';
import { Button, buttonVariants } from '@/components/ui/button';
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
import { APP_VERSION } from '@/lib/version.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import { UserAvatar } from '@/components/profile/Profile.tsx';

// Grouped under one "Manage" menu; Chat stays a direct link.
const MANAGE = [
  ['/models', Boxes, 'Roles'],
  ['/usage', Activity, 'Usage'],
  ['/tools', Wrench, 'Tools'],
  ['/settings', Settings, 'Settings'],
] as const;

const REPO = 'https://github.com/TrevorLe08/trev-llm';
// GitHub's mark (Octicons, MIT): lucide has no brand icons
const GitHubMark = () => (
  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
  </svg>
);

const MAX_NESTED = 5; // chats shown under a project or notebook in the sidebar; the rest are on its page

const navClass = ({ isActive }: { isActive: boolean }, extra = '') =>
  cn(buttonVariants({ variant: 'ghost', size: extra ? 'default' : 'icon' }), 'rounded-lg font-normal text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground dark:hover:bg-sidebar-accent', isActive && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground', extra);

const THEMES = [
  ['light', Sun, 'Light'],
  ['dark', Moon, 'Dark'],
  ['system', Monitor, 'System'],
] as const satisfies readonly (readonly [Theme, unknown, string])[];

// `rail`: the collapsed sidebar's icon-only button, menu opening to the right.
function ManageMenu({ rail }: { rail?: boolean }) {
  const { pathname } = useLocation();
  const active = (MANAGE.some(([to]) => pathname.startsWith(to)) || pathname.startsWith('/skills')) && pathname !== '/settings/profile';
  const theme = useStore((s) => s.theme);
  const dark = useStore((s) => s.dark);
  const lockOn = useQuery(authQuery).data?.enabled;
  const { hasImage, imageOn, video } = useAppearance();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(navClass({ isActive: active }, rail ? '' : 'w-full justify-start'), 'data-[state=open]:bg-sidebar-accent')} aria-label="Manage" title="Models, Usage, Tools, Settings">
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
        <DropdownMenuItem asChild>
          <a href={REPO} target="_blank" rel="noopener noreferrer" title={REPO} aria-label="GitHub (opens in a new tab)">
            <GitHubMark /> GitHub
          </a>
        </DropdownMenuItem>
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
        {hasImage && (
          // the picture stays saved: this only switches between it and the theme's own background
          <DropdownMenuItem onSelect={(e) => (e.preventDefault(), setImageOn(!imageOn))}>
            <ImageIcon /> {video ? 'Background video' : 'Background picture'}
            <Check className={cn('ml-auto', !imageOn && 'invisible')} />
          </DropdownMenuItem>
        )}
        {lockOn && (
          <DropdownMenuItem onSelect={() => void lockApp()}>
            <Lock /> Lock app
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <p className="px-2 py-1 text-xs text-muted-foreground tabular-nums">Version: {APP_VERSION}</p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// The open chat, plain (/chat/:id), in a project (/trevs/:projectId/chat/:id) or in a notebook.
function useOpenChatId() {
  const plain = useMatch('/chat/:conversationId');
  const inProject = useMatch('/trevs/:projectId/chat/:conversationId');
  const inNotebook = useMatch('/notebooks/:notebookId/chat/:conversationId');
  const run = useMatch('/agent/:conversationId');
  return (plain ?? inProject ?? inNotebook ?? run)?.params.conversationId;
}

// Whether the AI works on a chat now: the server says so (a run going on, another window), or this page streams it.
function useWorking() {
  const streamingId = useStore((s) => s.streaming?.conversationId);
  return (c: ConvSummary) => !!c.active || c.id === streamingId;
}
// The AI-at-work animation, wherever the sidebar shows it: on the chat, and on what holds it when the chat is out of
// sight (a folded Trev, notebook or section, the other mode's switch, the collapsed rail's icons).
const Working = ({ label }: { label: string }) => (
  <span role="status" aria-label={label} title={label} className="flex shrink-0">
    <Spinner kind="reply" className="size-4" />
  </span>
);

// One chat in the sidebar (top level or nested under its project or notebook), with its rename / move / delete menu.
// Only a plain chat can be moved into a project; a project or notebook chat stays where it is.
function ChatRow({ c, projects }: { c: ConvSummary; projects: Project[] }) {
  const currentId = useOpenChatId();
  const working = useWorking();
  const navigate = useNavigate();
  return (
    <li className={cn('group flex items-center rounded-lg text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground', c.id === currentId && 'bg-sidebar-accent font-medium text-sidebar-foreground')}>
      <Link to={chatPath(c.id, c.project_id, c.notebook_id, c.agent_dir)}className="flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1.5 text-sm" title={c.title} aria-current={c.id === currentId ? 'page' : undefined}>
        {working(c) && <Working label="AI is replying" />}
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
          {!c.project_id && !c.notebook_id && c.agent_dir == null && projects.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <FolderInput /> Move to Trev
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {projects.map((p) => (
                  <DropdownMenuItem
                    key={p.id}
                    onSelect={async () => {
                      const ok = await ask({
                        title: `Move to ${p.name}?`,
                        description: `"${c.title}" becomes a chat of this Trev for good: it cannot be taken out again.`,
                        confirm: 'Move',
                      });
                      if (ok === null || !(await moveConversation(c.id, p.id))) return;
                      if (c.id === currentId) navigate(chatPath(c.id, p.id), { replace: true });
                    }}
                  >
                    <Folder /> <span className="max-w-48 truncate">{p.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuItem
            variant="destructive"
            onSelect={async () => {
              const ok = await ask({ title: 'Delete chat?', description: `"${c.title}" will be deleted permanently.`, confirm: 'Delete', destructive: true });
              if (ok === null) return;
              if (c.id === currentId) navigate(c.agent_dir != null ? '/agent' : c.project_id ? `/trevs/${c.project_id}` : c.notebook_id ? `/notebooks/${c.notebook_id}` : '/');
              void deleteConversation(c.id);
            }}
          >
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

// Chevron that hides or shows a sidebar section.
function FoldToggle({ id, label, open }: { id: string; label: string; open: boolean }) {
  return (
    <button
      className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
      onClick={() => toggleFold(id)}
      aria-expanded={open}
      aria-label={`${open ? 'Hide' : 'Show'} ${label}`}
      title={open ? `Hide ${label}` : `Show ${label}`}
    >
      <ChevronDown className={cn('size-3.5 transition-transform', !open && '-rotate-90')} />
    </button>
  );
}

// A project or notebook in the sidebar: its icon shows or hides its newest chats, on a guide line like a tree.
// emoji: the one the user picked, shown instead of the icons.
function GroupRow({ fold, name, emoji, to, current, chats, projects, icons: [Closed, Opened] }: { fold: string; name: string; emoji: string; to: string; current: boolean; chats: ConvSummary[]; projects: Project[]; icons: [LucideIcon, LucideIcon] }) {
  const open = !useStore((s) => s.folded.includes(fold));
  const working = useWorking();
  const busy = chats.some(working);
  return (
    <li>
      <div className={cn('flex items-center rounded-lg transition-colors hover:bg-sidebar-accent', current && 'bg-sidebar-accent font-medium')}>
        {chats.length > 0 ? (
          <button
            className="ml-1 flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
            onClick={() => toggleFold(fold)}
            aria-expanded={open}
            aria-label={`${open ? 'Hide' : 'Show'} chats in ${name}`}
            title={open ? 'Hide chats' : 'Show chats'}
          >
            {emoji ? <EmojiImg emoji={emoji} className="size-4" /> : open ? <Opened className="size-4" /> : <Closed className="size-4" />}
          </button>
        ) : (
          <span className="mx-2.5 flex size-4 shrink-0 items-center justify-center text-muted-foreground">{emoji ? <EmojiImg emoji={emoji} className="size-4" /> : <Opened className="size-4" />}</span>
        )}
        <Link to={to} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 pr-2 text-sm" aria-current={current ? 'page' : undefined} title={name}>
          <span className="block min-w-0 flex-1 truncate">{name}</span>
          {busy && <Working label={`AI is replying in ${name}`} />}
        </Link>
      </div>
      {chats.length > 0 && open && (
        <ul className="ml-[1.1rem] space-y-0.5 border-l border-sidebar-border py-0.5 pl-1.5">
          {chats.slice(0, MAX_NESTED).map((c) => (
            <ChatRow key={c.id} c={c} projects={projects} />
          ))}
          {chats.length > MAX_NESTED && (
            <li>
              <Link to={to} className="block rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-sidebar-accent hover:text-foreground">
                View all {chats.length} chats
              </Link>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

// The Agent tab's sidebar: an Agent project (one or more folders) with its runs, newest first.
function AgentProjectGroup({
  project,
  runs,
  projects,
  onEdit,
}: {
  project: AgentProject;
  runs: ConvSummary[];
  projects: Project[];
  onEdit: (p: AgentProject) => void;
}) {
  const fold = `ap:${project.id}`;
  const open = !useStore((s) => s.folded.includes(fold));
  const currentId = useOpenChatId();
  const navigate = useNavigate();
  const busy = runs.some(useWorking());
  const remove = async () => {
    const ok = await ask({
      title: `Remove the ${project.name} project?`,
      description: `Its ${runs.length} task${runs.length === 1 ? '' : 's'} will be deleted permanently, with their undo history. The folder(s) on your computer stay as they are.`,
      confirm: 'Remove',
      destructive: true,
    });
    if (ok === null) return;
    if (runs.some((c) => c.id === currentId)) navigate('/agent');
    await deleteAgentProject(project.id);
  };
  return (
    <li>
      <div className="group/ws flex items-center gap-1 rounded-lg py-1 pr-1 pl-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent">
        <button className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left hover:text-foreground" onClick={() => toggleFold(fold)} aria-expanded={open} title={project.dirs.join('\n')}>
          <FolderOpen className="size-3.5 shrink-0" />
          <span className="truncate">{project.name}</span>
          {project.dirs.length > 1 && <span className="shrink-0 rounded bg-sidebar-accent px-1 text-[0.625rem] tabular-nums">{project.dirs.length}</span>}
          <ChevronDown className={cn('size-3.5 shrink-0 transition-transform', !open && '-rotate-90')} />
          {busy && !open && <Working label={`A task in ${project.name} is running`} />}
        </button>
        <Button variant="ghost" size="icon-xs" asChild className="opacity-0 group-hover/ws:opacity-100 focus-visible:opacity-100">
          <Link to={`/agent?project=${encodeURIComponent(project.id)}`} aria-label={`New task in ${project.name}`} title={`New task in ${project.name}`}>
            <Plus />
          </Link>
        </Button>
        <Button variant="ghost" size="icon-xs" className="opacity-0 group-hover/ws:opacity-100 focus-visible:opacity-100" onClick={() => onEdit(project)} aria-label={`Edit ${project.name}`} title="Edit project folders and name">
          <Pencil />
        </Button>
        <Button variant="ghost" size="icon-xs" className="opacity-0 group-hover/ws:opacity-100 hover:text-destructive focus-visible:opacity-100" onClick={() => void remove()} aria-label={`Remove ${project.name}`} title="Remove this project and its tasks (the folders stay)">
          <Trash2 />
        </Button>
      </div>
      {open && runs.length > 0 && (
        <ul className="mt-0.5 space-y-0.5">
          {runs.map((c) => (
            <ChatRow key={c.id} c={c} projects={projects} />
          ))}
        </ul>
      )}
    </li>
  );
}

// The Agent tab's sidebar: one workspace folder (or "Conversations": runs with no folder) with its runs, newest first; + starts a run there.
function WorkspaceGroup({ dir, runs, projects }: { dir: string; runs: ConvSummary[]; projects: Project[] }) {
  const fold = `ws:${dir}`;
  const open = !useStore((s) => s.folded.includes(fold));
  const name = dir ? (dir.split(/[\\/]/).filter(Boolean).at(-1) ?? dir) : 'Conversations';
  const currentId = useOpenChatId();
  const navigate = useNavigate();
  const busy = runs.some(useWorking());
  // a folder's tasks leave the app together; the folder and its files on the computer are not touched
  const remove = async () => {
    const ok = await ask({
      title: `Remove the ${name} workspace?`,
      description: `Its ${runs.length} task${runs.length === 1 ? '' : 's'} will be deleted permanently, with their undo history. The folder ${dir} and its files stay as they are.`,
      confirm: 'Remove',
      destructive: true,
    });
    if (ok === null) return;
    if (runs.some((c) => c.id === currentId)) navigate('/agent');
    await deleteConversations(runs.map((c) => c.id));
  };
  return (
    <li>
      <div className="group/ws flex items-center gap-1 rounded-lg py-1 pr-1 pl-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent">
        <button className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-left hover:text-foreground" onClick={() => toggleFold(fold)} aria-expanded={open} title={dir || 'Conversations or your notebooks'}>
          <span className="truncate">{name}</span>
          <ChevronDown className={cn('size-3.5 shrink-0 transition-transform', !open && '-rotate-90')} />
          {busy && !open && <Working label={`A task in ${name} is running`} />}
        </button>
        <Button variant="ghost" size="icon-xs" asChild className="opacity-0 group-hover/ws:opacity-100 focus-visible:opacity-100">
          <Link to={`/agent?dir=${encodeURIComponent(dir)}`} aria-label={`New task in ${name}`} title={`New task in ${name}`}>
            <Plus />
          </Link>
        </Button>
        {dir && (
          <Button variant="ghost" size="icon-xs" className="opacity-0 group-hover/ws:opacity-100 hover:text-destructive focus-visible:opacity-100" onClick={() => void remove()} aria-label={`Remove the ${name} workspace`} title="Remove this workspace and its tasks (the folder stays)">
            <Trash2 />
          </Button>
        )}
      </div>
      {open && (
        <ul className="mt-0.5 space-y-0.5">
          {runs.map((c) => (
            <ChatRow key={c.id} c={c} projects={projects} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function Sidebar() {
  const narrow = useStore((s) => s.narrow);
  const showSidebar = useStore(sidebarVisible);
  const width = useStore((s) => s.sidebarWidth);
  // Agent runs and focused Trev artifacts: collapsed, the sidebar leaves no rail, for the room; the top-left corner has
  // the button that opens it again (Layout.tsx)
  // both hooks every render: `a || useStore(…)` skipped one on the agent's page, and React crashed on the hooks' order
  const onAgent = !!useMatch('/agent/*');
  const artifactFocus = useStore((s) => s.artifactFocus);
  const roomy = onAgent || artifactFocus;
  const currentId = useOpenChatId();
  const currentProject = useMatch('/trevs/:projectId')?.params.projectId;
  const currentNotebook = useMatch('/notebooks/:notebookId')?.params.notebookId;
  const inNotebooks = !!useMatch('/notebooks/*'); // a notebook's chats light up "Notebooks", not "Chat"
  const onChat = !!useMatch('/') || (!!currentId && !inNotebooks); // new chat (/) or an open one
  const navigate = useNavigate();
  const [searching, setSearching] = useState(false);
  // The app's global shortcuts (listed, and changed, in Help → Keyboard shortcuts: lib/hotkeys.ts). A key a place
  // already used (Ctrl+B / Ctrl+K in a note) has its default prevented there, and is left to it.
  const agentNow = useRef(false);
  const hotkeys = useHotkeys();
  const hotkeysNow = useRef(hotkeys);
  hotkeysNow.current = hotkeys;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const combo = comboOf(e);
      if (!combo) return;
      const k = hotkeysNow.current;
      const go = (run: () => void) => (e.preventDefault(), run());
      if (sameCombo(combo, k.search)) go(() => setSearching(true));
      else if (sameCombo(combo, k.sidebar)) go(toggleSidebar);
      else if (sameCombo(combo, k.newChat)) go(() => navigate(agentNow.current ? '/agent' : '/'));
      else if (sameCombo(combo, k.toChat)) go(() => navigate('/'));
      else if (sameCombo(combo, k.toAgent)) go(() => navigate('/agent'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);
  const { data: all = [] } = useQuery(conversationsQuery(''));
  const { data: projects = [] } = useQuery(projectsQuery);
  const { data: agentProjects = [] } = useQuery(agentProjectsQuery);
  const { data: notebooks = [] } = useQuery(notebooksQuery);
  // Chats in a project or notebook are listed on its page; the search finds them too.
  const list = all.filter((c) => !c.project_id && !c.notebook_id && c.agent_dir == null); // agent runs are on the Agent tab
  // on the Agent tab the sidebar lists Agent projects and runs instead of Trevs, notebooks and chats
  const agentMode = !!useMatch('/agent/*');
  agentNow.current = agentMode; // for the new-chat shortcut, whose listener is set up once
  const agentProjectMap = new Map(agentProjects.map((p) => [p.id, p]));
  const projectRuns = new Map<string, ConvSummary[]>();
  const workspaces = new Map<string, ConvSummary[]>(); // unlinked legacy folder runs and '' ("Conversations")
  for (const c of all) {
    if (c.agent_dir == null) continue;
    if (c.agent_project_id && agentProjectMap.has(c.agent_project_id)) {
      projectRuns.set(c.agent_project_id, [...(projectRuns.get(c.agent_project_id) ?? []), c]);
    } else {
      workspaces.set(c.agent_dir, [...(workspaces.get(c.agent_dir) ?? []), c]);
    }
  }
  // an agent run waiting for the user (a call to allow, a question): a dot on the Agent link
  const agentWaits = all.some((c) => c.waiting);
  // where the AI works now, for the places that show it when the chat itself is out of sight
  const working = useWorking();
  const trevsBusy = all.some((c) => c.agent_dir == null && !!c.project_id && working(c));
  const notebooksBusy = all.some((c) => c.agent_dir == null && !!c.notebook_id && working(c));
  const chatsBusy = list.some(working);
  const agentBusy = all.some((c) => c.agent_dir != null && working(c));
  const waitDot = agentWaits && <span className="absolute top-1 right-1 size-2 rounded-full bg-amber-500" aria-hidden />;
  const [creating, setCreating] = useState(false);
  const [creatingAgentProject, setCreatingAgentProject] = useState(false);
  const [editingAgentProject, setEditingAgentProject] = useState<AgentProject | null>(null);
  const searchDialog = <SearchDialog open={searching} onOpenChange={setSearching} onNewProject={() => setCreating(true)} />;
  const folded = useStore((s) => s.folded);
  const projectsOpen = !folded.includes('projects');
  const notebooksOpen = !folded.includes('notebooks');
  const newNotebook = async () => {
    const id = await askNewNotebook();
    if (id) navigate(`/notebooks/${id}`);
  };
  const chatsOpen = !folded.includes('chats');
  const userName = useStore((s) => s.profile.name);

  const dialogs = (
    <>
      {searchDialog}
      <NewProjectDialog open={creating} onOpenChange={setCreating} />
      <AgentProjectDialog
        open={creatingAgentProject || !!editingAgentProject}
        onOpenChange={(v) => {
          if (!v) {
            setCreatingAgentProject(false);
            setEditingAgentProject(null);
          }
        }}
        project={editingAgentProject}
        onSaved={(p) => {
          if (!editingAgentProject) navigate(`/agent?project=${encodeURIComponent(p.id)}`);
        }}
      />
    </>
  );
  // Collapsed: a thin icon rail so navigation and "new chat" stay one click away.
  const rail = (
      <aside style={{ width: 56 }} className="flex h-full flex-col items-center gap-1 border-r border-sidebar-border bg-sidebar py-3 text-sidebar-foreground">
        <Link to="/" className="mb-1 text-xl leading-none" aria-label="Trev LLM" title="Trev LLM">
          <img src="/logo/logo.png" alt="logo"  width="24"/>
        </Link>
        <Button variant="ghost" size="icon" onClick={toggleSidebar} aria-label="Open sidebar" title="Open sidebar">
          <PanelLeftOpen />
        </Button>
        <Button size="icon" asChild>
          <Link to="/" aria-label="New chat" title="New chat">
            <Plus />
          </Link>
        </Button>
        <Button variant="ghost" size="icon" onClick={() => setSearching(true)} aria-label="Search" title={`Search (${hotkeys.search.join('+')})`}>
          <Search />
        </Button>
        <nav className="mt-auto flex flex-col gap-1">
          {/* an icon whose chats have the AI at work shows its animation instead */}
          <NavLink to="/" className={() => navClass({ isActive: onChat })} aria-label="Chat" title="Chat">
            {chatsBusy || trevsBusy ? <Working label="Chat: the AI is replying" /> : <MessageSquare />}
          </NavLink>
          <NavLink to="/notebooks" className={navClass} aria-label="Notebooks" title="Notebooks">
            {notebooksBusy ? <Working label="Notebooks: the AI is replying" /> : <BookOpen />}
          </NavLink>
          <NavLink to="/generation" className={navClass} aria-label="Generation" title="Generation: make pictures and videos">
            <WandSparkles />
          </NavLink>
          <NavLink to="/agent" className={(s) => cn(navClass(s), 'relative')} aria-label={agentWaits ? 'Code: a run is waiting for you' : 'Code'} title={agentWaits ? 'Code: a run is waiting for you' : 'Code'}>
            {agentBusy ? <Working label="Code: a run is going on" /> : <Code2 />}
            {waitDot}
          </NavLink>
          <NavLink to="/help" className={navClass} aria-label="Help" title="Help">
            <CircleHelp />
          </NavLink>
          <ManageMenu rail />
        </nav>
      </aside>
  );

  const panel = (
    <aside style={{ width: narrow ? '100%' : width }} className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="space-y-0.5 p-2 pt-3">
        <div className="flex items-center gap-1 pb-2 pl-2">
          <Link to="/" className="flex min-w-0 flex-1 items-center gap-2 text-[0.9375rem] font-semibold tracking-[-0.01em]">
            <img src="/logo/logo.png" alt="" width="22" height="22" />
            <span className="truncate">Trev LLM</span>
          </Link>
          {/* Chat (Trevs, notebooks, chats) or Code (the agent and its runs): what the sidebar and New button are for */}
          <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-sidebar-accent/60 p-0.5" role="group" aria-label="Mode">
            {(
              [
                ['/', MessageSquare, `Chat: Trevs, notebooks and chats (${hotkeys.toChat.join('+')})`, !agentMode, chatsBusy || trevsBusy || notebooksBusy],
                ['/agent', Code2, agentWaits ? `Code: a run is waiting for you (${hotkeys.toAgent.join('+')})` : `Code: the agent and its runs (${hotkeys.toAgent.join('+')})`, agentMode, agentBusy],
              ] as const
            ).map(([to, Icon, label, on, busy]) => (
              <Link
                key={to}
                to={to}
                aria-label={label}
                title={label}
                aria-current={on ? 'page' : undefined}
                className={cn('relative flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground [&_svg]:size-4', on && 'bg-background text-foreground shadow-xs')}
              >
                {/* the other mode's chats at work: its animation in place of the icon (this mode's show in the list) */}
                {busy && !on ? <Working label={to === '/agent' ? 'A run is going on' : 'The AI is replying in a chat'} /> : <Icon />}
                {to === '/agent' && agentWaits && <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-amber-500" aria-hidden />}
              </Link>
            ))}
          </div>
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:bg-sidebar-accent" onClick={toggleSidebar} aria-label="Collapse sidebar" title="Collapse sidebar">
            <PanelLeftClose />
          </Button>
        </div>
        <Button asChild className="mb-1.5 w-full rounded-lg">
          <Link to={agentMode ? '/agent' : '/'}>
            <Plus /> {agentMode ? 'New task' : 'New chat'}
          </Link>
        </Button>
        <button
          onClick={() => setSearching(true)}
          className="group flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-sidebar-border px-2 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
          aria-label="Search"
          title={`Search (${hotkeys.search.join('+')})`}
        >
          <Search className="size-4 mx-0.5" />
          <span className="flex-1 text-left">Search</span>
          <kbd className="rounded border border-sidebar-border px-1 font-sans text-[0.6875rem] text-muted-foreground">Ctrl K</kbd>
        </button>
        {!agentMode && (
          <NavLink to="/generation" className={({ isActive }) => cn('flex h-9 items-center gap-2.5 rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground', isActive && 'bg-sidebar-accent text-foreground')}>
            <WandSparkles className="mx-0.5 size-4" /> Generation
          </NavLink>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {agentMode ? (
          <div className="space-y-2 px-2 pt-2 pb-2">
            <div className="flex items-center justify-between px-1 text-xs font-medium text-muted-foreground">
              <span>Projects</span>
              <Button variant="ghost" size="icon-xs" onClick={() => setCreatingAgentProject(true)} aria-label="Create Project" title="Create Project">
                <FolderPlus />
              </Button>
            </div>
            <ul className="space-y-2">
              {agentProjects.map((p) => (
                <AgentProjectGroup key={p.id} project={p} runs={projectRuns.get(p.id) ?? []} projects={projects} onEdit={setEditingAgentProject} />
              ))}
              {/* runs with no folder ("Conversations") come last, under the projects */}
              {[...workspaces].sort(([a], [b]) => +!a - +!b).map(([dir, runs]) => (
                <WorkspaceGroup key={dir} dir={dir} runs={runs} projects={projects} />
              ))}
              {!agentProjects.length && !workspaces.size && <li className="px-2 py-4 text-center text-sm text-muted-foreground">No projects or runs yet</li>}
            </ul>
          </div>
        ) : (
        <>
        <>
          <div className="flex items-center justify-between px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
            <span className="flex min-w-0 items-center gap-0.5">
              <FoldToggle id="projects" label="Trevs" open={projectsOpen} />
              <Link to="/trevs" className="hover:text-foreground" title="All Trevs">
                Trevs
              </Link>
              {trevsBusy && !projectsOpen && <Working label="The AI is replying in a Trev" />}
            </span>
            <Button variant="ghost" size="icon-xs" onClick={() => setCreating(true)} aria-label="New Trev" title="New Trev">
              <FolderPlus />
            </Button>
          </div>
          {projectsOpen && (
          <ul className="mb-3 space-y-0.5 px-2">
            {projects.map((p) => (
              <GroupRow
                key={p.id}
                fold={`project:${p.id}`}
                name={p.name}
                emoji={p.icon}
                to={`/trevs/${p.id}`}
                current={p.id === currentProject}
                chats={all.filter((c) => c.project_id === p.id && c.agent_dir == null)}
                projects={projects}
                icons={[Folder, FolderOpen]}
              />
            ))}
            {!projects.length && (
              <li>
                <button className="w-full rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-sidebar-accent" onClick={() => setCreating(true)}>
                  New Trev
                </button>
              </li>
            )}
          </ul>
          )}
        </>
      <div className="flex items-center justify-between px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
        <span className="flex min-w-0 items-center gap-0.5">
          <FoldToggle id="notebooks" label="notebooks" open={notebooksOpen} />
          <Link to="/notebooks" className="hover:text-foreground" title="All notebooks">
            Notebooks
          </Link>
          {notebooksBusy && !notebooksOpen && <Working label="The AI is replying in a notebook" />}
        </span>
        <Button variant="ghost" size="icon-xs" onClick={() => void newNotebook()} aria-label="New notebook" title="New notebook">
          <BookPlus />
        </Button>
      </div>
      {notebooksOpen && (
        <ul className="mb-3 space-y-0.5 px-2">
          {notebooks.map((n) => (
            <GroupRow
              key={n.id}
              fold={`notebook:${n.id}`}
              name={n.name}
              emoji={n.icon}
              to={`/notebooks/${n.id}`}
              current={n.id === currentNotebook}
              chats={all.filter((c) => c.notebook_id === n.id && c.agent_dir == null)}
              projects={projects}
              icons={[BookOpen, BookOpenText]}
            />
          ))}
          {!notebooks.length && (
            <li>
              <button className="w-full rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-sidebar-accent" onClick={() => void newNotebook()}>
                New notebook
              </button>
            </li>
          )}
        </ul>
      )}
      <div className="flex items-center px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
        <FoldToggle id="chats" label="chats" open={chatsOpen} />
        Chats
        {chatsBusy && !chatsOpen && <span className="ml-1.5"><Working label="The AI is replying in a chat" /></span>}
      </div>
      {chatsOpen && (
      <ul className="space-y-0.5 px-2 pb-2">
        {list.map((c) => (
          <ChatRow key={c.id} c={c} projects={projects} />
        ))}
        {!list.length && <li className="px-2 py-4 text-center text-sm text-muted-foreground">No chats yet</li>}
      </ul>
      )}
        </>
        )}
      </div>
      <nav className="space-y-0.5 border-t border-sidebar-border p-2 [&>a]:h-9 [&>button]:h-9">
        <NavLink to="/help" className={(s) => navClass(s, 'w-full justify-start')}>
          <CircleHelp /> Help
        </NavLink>
        <ManageMenu />
        <NavLink to="/settings/profile" className={(s) => navClass(s, 'w-full justify-start px-3')} title="Your profile">
          <UserAvatar className="-mx-0.5 size-5 text-[0.625rem]" /> <span className="truncate">{userName || 'Profile'}</span>
        </NavLink>
      </nav>
    </aside>
  );

  // Narrow: the rail stays, the sidebar opens over the page.
  if (narrow)
    return (
      <>
        {!roomy && <div className="shrink-0">{rail}</div>}
        <Drawer side="left" open={showSidebar} onClose={closeDrawer} width={width} label="Sidebar">
          {panel}
        </Drawer>
        {dialogs}
      </>
    );
  // Wide: the shell animates its width (see .panel-anim); the content inside keeps its own width and is clipped meanwhile.
  return (
    <div style={{ width: showSidebar ? width : roomy ? 0 : 56 }} className="panel-anim shrink-0 overflow-hidden">
      {showSidebar ? panel : !roomy && rail}
      {dialogs}
    </div>
  );
}
