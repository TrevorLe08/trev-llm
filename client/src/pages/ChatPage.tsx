import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useMatch, useParams, useSearchParams } from 'react-router';
import { BookOpen, Bot, FolderOpen, GitBranch, Globe, MessageSquare, PanelLeftOpen, PanelRightOpen, Pencil, Play, Undo2, X } from 'lucide-react';
import AgentProjectDialog from '@/components/agent/AgentProjectDialog.tsx';
import { cn } from '@/lib/utils';
import { agentSettings } from '@/lib/approval.ts';
import HelperChat, { HelperIcon, helperBusy, helperName, useHelpers } from '@/components/agent/HelperChat.tsx';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { closeDrawer, setArtifactFull, setArtifactWidth, setParamsWidth, sidebarVisible, toggleParams, useStore } from '@/state/store.ts';
import Drawer from '@/components/layout/Drawer.tsx';
import { applyConversationSettings, resume, send } from '@/state/chat.ts';
import { agentProjectsQuery, conversationQuery, notebooksQuery } from '@/api/queries.ts';
import ResizeHandle from '@/components/layout/ResizeHandle.tsx';
import { PANEL_MIN } from '@/components/layout/PanelHeader.tsx';
import ChatView from '@/components/chat/ChatView.tsx';
import InfoPanel from '@/components/chat/InfoPanel.tsx';
import RunPanel, { undoRun } from '@/components/agent/RunPanel.tsx';
import TrevPanel from '@/components/projects/TrevPanel.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { api } from '@/api/client.ts';
import { desktop, nativeBrowser } from '@/lib/native-browser.ts';
import { hasBrowserCall } from '@/lib/tool-label.ts';

// Model-facing: what Continue sends to an agent run that was stopped, or cut short by a server restart.
const CONTINUE = 'Continue the task from where you stopped.';

// / (new chat), /chat/:conversationId, /trevs/:projectId/chat/:conversationId and /notebooks/:notebookId/chat/:conversationId
// the chat column's least width beside a wide right panel: Agent needs more room (ApprovalPicker); Trev artifact split
// gives the artifact 60% of the place, or the width the user dragged (at least ARTIFACT_MIN), the chat column at least
// TREV_CHAT_WIDTH.
const CHAT_ROOM = 460;
const TREV_CHAT_WIDTH = 410;
const ARTIFACT_MIN = 480;

const MAX_HELPER_TABS = 2; // subagent tabs over the chat box before "+N"

export function ChatPage() {
  const { conversationId, notebookId } = useParams();
  const inNotebook = !!notebookId; // its panels are the notebook's (components/notebooks/Workspace.tsx)
  const narrow = useStore((s) => s.narrow);
  const showParams = useStore((s) => (s.narrow ? s.drawer === 'info' : s.showParams));
  const paramsWidth = useStore((s) => Math.max(s.paramsWidth, PANEL_MIN)); // a width saved before the least was raised
  const panelWide = useStore((s) => s.panelWide); // a file open wide in the run panel
  const left = useStore((s) => s.panelSide === 'left'); // the panel on the chat's left
  const sidebarWidth = useStore((s) => s.sidebarWidth);
  const artifactWidth = useStore((s) => s.artifactWidth);
  const winWidth = useSyncExternalStore((on) => (addEventListener('resize', on), () => removeEventListener('resize', on)), () => innerWidth); // for the panel's widest
  const inAgent = !!useMatch('/agent/*');
  const sidebarOpen = useStore(sidebarVisible); // always called: see Layout
  const artifactFocus = useStore((s) => s.artifactFocus);
  const sidebarGone = (inAgent || artifactFocus) && !sidebarOpen;
  // while a run waits on a background command it goes on by itself: asked again every few seconds, the reply it starts
  // shows up as `active` and is followed like any
  const { data } = useQuery({ ...conversationQuery(conversationId ?? ''), enabled: !!conversationId, refetchInterval: (q) => (q.state.data?.waiting ? 5000 : false) });
  const agentProject = useQuery({ ...agentProjectsQuery, enabled: !!data?.conversation.agent_project_id }).data?.find((p) => p.id === data?.conversation.agent_project_id);
  const [editingAgentProject, setEditingAgentProject] = useState(false);
  const notebook = useQuery({ ...notebooksQuery, enabled: !!data?.conversation.notebook_id }).data?.find((n) => n.id === data?.conversation.notebook_id);
  const applied = useRef<string | null>(null);
  // Restore that conversation's model/settings once when it is opened, not on every update while chatting.
  useEffect(() => {
    if (!conversationId) {
      applied.current = null;
      return;
    }
    if (!data || applied.current === data.conversation.id) return;
    applied.current = data.conversation.id;
    applyConversationSettings(data);
  }, [conversationId, data]);
  // The server is still writing a reply here (page was reloaded, or we came back): follow it.
  const active = data?.active;
  useEffect(() => {
    if (conversationId && active) void resume(conversationId, active);
  }, [conversationId, active]);

  // An agent run's helpers open as pages of their own: ?helper=<call id> is the one shown, `opened` the ones with a tab.
  const [params, setParams] = useSearchParams();
  const helpers = useHelpers(conversationId ?? '', data);
  const helperId = params.get('helper');
  const helper = helpers.find((c) => c.key === helperId);
  // the model of the reply that gave the helper its job (a reply being written: the run's model)
  const parentModel = helper && (data?.messages.find((m) => m.steps?.some((r) => r.calls.some((c) => c.id === helper.turns[0].id)))?.model ?? data?.conversation.model);
  // a file named in the chat (?file=, RunPanel's Files tab): the panel opens for it when it was hidden
  const fileAsked = !!params.get('file') || !!params.get('tab') || !!params.get('plan'); // ?tab=: a run panel tab asked for (the browser's menu); ?plan=: a plan opened from the chat
  const fullAsked = params.get('full') === '1';
  useEffect(() => {
    if ((fileAsked || fullAsked) && !showParams) toggleParams();
  }, [fileAsked, fullAsked]);
  useEffect(() => {
    if (!fullAsked) return;
    setArtifactFull(true);
    setParams((p) => (p.delete('full'), p), { replace: true });
  }, [fullAsked, setParams]);
  useEffect(() => () => void setArtifactFull(false), [conversationId]);
  // a Trev document the AI starts writing here: the panel opens to show it growing (TrevPanel's LiveDraft)
  const drafting = useStore((s) => (s.streaming?.conversationId === conversationId ? s.streaming?.phase?.draft?.path : undefined));
  useEffect(() => {
    if (drafting && !showParams) toggleParams();
  }, [drafting]);
  const [opened, setOpened] = useState<string[]>([]);
  useEffect(() => {
    if (helperId) setOpened((ids) => (ids.includes(helperId) ? ids : [...ids, helperId]));
  }, [helperId]);
  useEffect(() => {
    if (!data) return;
    const keys = new Set(helpers.map((h) => h.key));
    setOpened((ids) => (ids.every((id) => keys.has(id)) ? ids : ids.filter((id) => keys.has(id))));
    if (helperId && !keys.has(helperId)) setParams((p) => (p.delete('helper'), p), { replace: true });
  }, [data, helperId, helpers, setParams]);
  const tabs = helpers.filter((c) => opened.includes(c.key)); // another run's ids match none
  // a few tabs beside the Agent's: the one shown and the latest opened; the others wait in "+N" (they crowded the strip)
  const recent = [...opened].reverse().filter((k) => k !== helperId);
  const keep = new Set([helperId, ...recent].filter((k): k is string => !!k).slice(0, MAX_HELPER_TABS));
  const shownTabs = tabs.filter((c) => keep.has(c.key));
  const moreTabs = tabs.filter((c) => !keep.has(c.key));
  // The agent's browser: the run panel's Browser tab (RunPanel.tsx), shown with ?browser=live, the panel opening for it.
  // It never opens by itself: the user opens it, or allows the agent's browser_open (AskCard.tsx); a run using it unseen
  // puts a dot on the button.
  const browserAt = params.get('browser');
  const browserFull = browserAt === 'full'; // the panel over the chat's place too (BrowserView's expand, Ctrl+Shift+\)
  const browserShown = !!browserAt && !!data && data.conversation.agent_dir !== null; // the user can open one before the agent does
  const inTrev = !!conversationId && !!data?.conversation.project_id && data.conversation.agent_dir == null;
  const artifactFull = useStore((s) => s.artifactFull) && inTrev && showParams;
  const paneFull = browserFull || artifactFull;
  const trevFixedSplit = inTrev && panelWide && showParams;
  const browsing = useStore(
    (s) =>
      !!s.streaming &&
      s.streaming.conversationId === conversationId &&
      (s.streaming.rounds.some((r) => r.calls.some(hasBrowserCall)) ||
        !!data?.messages.some((m) => m.id !== s.streaming?.id && m.role === 'assistant' && m.steps?.some((r) => r.calls.some((c) => c.name === 'sub_agent' && c.sub?.mode === 'browser' && c.status === 'running')))),
  );
  const showBrowser = (at: string | null) => setParams((p) => (at ? p.set('browser', at) : p.delete('browser'), p), { replace: true });
  useEffect(() => {
    if (browserShown && !showParams) toggleParams();
  }, [browserShown]);
  const openHelper = (id: string | null) => setParams((p) => (id ? p.set('helper', id) : p.delete('helper'), p));
  const tabClass = 'flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md py-1 text-muted-foreground transition-colors hover:text-foreground';
  const tabOn = 'bg-muted font-medium text-foreground';

  const last = data?.messages.findLast((m) => m.role === 'assistant');
  const lastReply = last?.id;
  const busy = useStore((s) => s.streaming?.conversationId === conversationId);
  // an agent run in the desktop app: its browser is the app's own webview (lib/native-browser.ts), made before any run
  // opens it; while a run goes on the user's hands are off it, as they are off the streamed one
  const agentRun = !!data && data.conversation.agent_dir !== null;
  useEffect(() => void (agentRun && nativeBrowser()), [agentRun]);
  useEffect(() => {
    if (desktop && agentRun && conversationId) void api(`/conversations/${conversationId}/browser/input`, 'POST', { kind: busy ? 'hold' : 'release' }).catch(() => undefined);
  }, [busy, agentRun, conversationId]);
  // an agent run's right panel: its plan, files, commands and cost, with the chat's Info as one tab
  // hiding it puts the browser away too, or the panel would open again for it
  const hidePanel = () => (browserAt && showBrowser(null), toggleParams());
  // a Trev chat's: its files (opened in the panel), Info and the Trev's instructions as tabs (TrevPanel.tsx)
  const panel =
    conversationId && data && data.conversation.agent_dir !== null ? <RunPanel conversationId={conversationId} data={data} onClose={hidePanel} inset={left && sidebarGone && !narrow} />
    : conversationId && data?.conversation.project_id ? (
        <TrevPanel
          key={conversationId}
          conversationId={conversationId}
          projectId={data.conversation.project_id}
          onClose={toggleParams}
          insetLeft={sidebarGone && !narrow && (paneFull || left)}
        />
      )
    : <InfoPanel conversationId={conversationId} onClose={toggleParams} />;
  const ShowIcon = left ? PanelLeftOpen : PanelRightOpen;

  // an agent run's folder(s), helper tabs and run buttons sit in the strip over the chat box, after the provider
  const agentDirs = data?.conversation.agent_dirs?.length ? data.conversation.agent_dirs : data?.conversation.agent_dir ? [data.conversation.agent_dir] : [];
  const agentNotebooks = !!data && agentSettings(data.conversation.agent_json).notebooks;
  const agentBar = conversationId && data && data.conversation.agent_dir !== null && (
    <div className="ml-2.5 flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
      {/* one chip: the project (its page), the run's branch (the Git tab), and the pencil to edit the project, shown on
          hover or focus where there is a mouse */}
      <div className="group flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        <Link
          to={data.conversation.agent_project_id ? `/agent?project=${encodeURIComponent(data.conversation.agent_project_id)}` : '/agent'}
          className="flex min-w-0 shrink items-center gap-1.5 overflow-hidden hover:text-foreground"
          title={agentDirs.length ? agentDirs.join('\n') : agentNotebooks ? 'Agent run with notebooks' : 'Agent conversation with no folder'}
        >
          {agentDirs.length ? (
            <>
              <FolderOpen className="size-4 shrink-0" />
              <span className="truncate text-sm font-medium text-foreground">
                {data.conversation.agent_project_name || agentDirs[0].split(/[\\/]/).filter(Boolean).at(-1)}
              </span>
            </>
          ) : agentNotebooks ? (
            <>
              <BookOpen className="size-4 shrink-0" />
              <span className="text-sm font-medium text-foreground">Notebooks</span>
            </>
          ) : (
            <>
              <MessageSquare className="size-4 shrink-0" />
              <span className="text-sm font-medium text-foreground">Conversation</span>
            </>
          )}
        </Link>
        {agentProject && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="order-last size-6 shrink-0 text-muted-foreground group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground [@media(hover:hover)]:opacity-0"
            onClick={() => setEditingAgentProject(true)}
            aria-label="Edit project folders"
            title="Edit project folders and name"
          >
            <Pencil className="size-3.5" />
          </Button>
        )}
        {/* a run in worktrees: its branch, which opens the Git tab */}
        {!!data.conversation.agent_worktrees?.length && (
          <Link
            to="?tab=git"
            replace
            className="flex min-w-0 shrink-[2] items-center gap-1 rounded-full px-1.5 py-0.5 font-mono hover:bg-accent hover:text-foreground"
            title={`${data.conversation.agent_worktrees.map((w) => `${w.branch} (from ${w.base})\n${w.path}`).join('\n')}\nOpen the Git tab`}
            aria-label={`Branch ${data.conversation.agent_worktrees[0].branch}: open the Git tab`}
          >
            <GitBranch className="size-3.5 shrink-0" />
            {/* the name without its prefix (trev/): the tooltip has it whole */}
            <span className="truncate">{data.conversation.agent_worktrees[0].branch.split('/').at(-1)}</span>
          </Link>
        )}
      </div>
      {/* a helper's page was opened (the Helpers tab of the run panel): the agent's chat and each opened helper are tabs */}
      {tabs.length > 0 && (
        <div role="tablist" aria-label="The agent and its subagents" className="flex min-w-0 items-center gap-1 overflow-x-auto">
          <button role="tab" aria-selected={!helper} onClick={() => openHelper(null)} className={cn(tabClass, 'px-2.5', !helper && tabOn)}>
            <Bot className="size-3.5 shrink-0" /> Agent
          </button>
          {shownTabs.map((c) => (
            <div key={c.key} role="tab" aria-selected={helper?.key === c.key} className={cn(tabClass, 'pr-1 pl-2.5', helper?.key === c.key && tabOn)}>
              <button className="flex min-w-0 cursor-pointer items-center gap-1.5" onClick={() => openHelper(c.key)} title={helperName(c)}>
                {helperBusy(c) ? <Spinner kind="helper" className="size-3.5 shrink-0" /> : <HelperIcon call={c} className="size-3.5 shrink-0" />}
                <span className="max-w-36 truncate">{helperName(c)}</span>
              </button>
              <button
                className="cursor-pointer rounded p-0.5 hover:bg-foreground/10"
                aria-label={`Close ${helperName(c)}`}
                onClick={() => {
                  setOpened((ids) => ids.filter((id) => id !== c.key));
                  if (helper?.key === c.key) openHelper(null);
                }}
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
          {moreTabs.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger className={cn(tabClass, 'px-2')} title="More subagent tabs">
                {moreTabs.some(helperBusy) && <Spinner kind="helper" className="size-3.5 shrink-0" />}+{moreTabs.length}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-w-72">
                {moreTabs.map((c) => (
                  <DropdownMenuItem key={c.key} onSelect={() => openHelper(c.key)}>
                    {helperBusy(c) ? <Spinner kind="helper" className="size-3.5 shrink-0" /> : <HelperIcon call={c} className="size-3.5 shrink-0" />}
                    <span className="truncate">{helperName(c)}</span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setOpened((ids) => ids.filter((id) => keep.has(id)))}>
                  <X className="size-3.5" /> {moreTabs.length === 1 ? 'Close this tab' : `Close these ${moreTabs.length} tabs`}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        className={cn('relative size-7', browserShown && 'bg-muted text-foreground')}
        onClick={() => showBrowser(browserShown ? null : 'live')}
        title={browserShown ? 'Close the browser view' : browsing ? 'The agent is using the browser: see it' : 'A browser you and the agent both use'}
        aria-label={browsing && !browserShown ? 'Browser (the agent is using it)' : 'Browser'}
        aria-pressed={browserShown}
      >
        <Globe />
        {browsing && !browserShown && <span className="absolute top-1 right-1 size-1.5 animate-pulse rounded-full bg-red-500" />}
      </Button>
      {!busy && ['interrupted', 'stopped'].includes(last?.stats?.finishReason ?? '') && (
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => void send(conversationId, CONTINUE, [])} title={last?.stats?.finishReason === 'interrupted' ? 'The app restarted during this run: carry on from its last step' : 'Carry on from where you stopped it'}>
          <Play /> Continue
        </Button>
      )}
      {lastReply && agentDirs.length > 0 && (
        <Button variant="ghost" size="icon-sm" className="size-7" disabled={busy} onClick={() => void undoRun(conversationId, lastReply)} title="Undo last run: put back what it changed (the Files tab undoes older runs and single files)" aria-label="Undo last run">
          <Undo2 />
        </Button>
      )}
    </div>
  );

  return (
    <>
      {conversationId && notebook && !inNotebook && (
        <Link to={`/notebooks/${notebook.id}`} className="flex items-center gap-1.5 border-b px-4 py-1.5 text-xs text-muted-foreground hover:text-foreground" title="Open this chat's notebook and its sources">
          <BookOpen className="size-3.5" /> {notebook.name}
        </Link>
      )}
      {/* the panel on the chat's right, or its left (row-reversed: the same order of parts, drawn the other way) */}
      <div className={cn('relative flex min-h-0 flex-1', left && !narrow && 'flex-row-reverse')}>
        {!inNotebook && !showParams && (
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn('absolute top-3 z-20 bg-background/70 text-muted-foreground backdrop-blur-sm hover:bg-accent/80 hover:text-foreground', left && !narrow ? (sidebarGone ? 'left-12' : 'left-3') : 'right-3')}
            onClick={toggleParams}
            aria-label={agentRun ? 'Show run panel' : 'Show info panel'}
            title={agentRun ? 'Show run panel' : 'Show info panel'}
          >
            <ShowIcon />
          </Button>
        )}
        {/* the chat stays mounted under a helper's page, so it keeps its place and goes on following the run */}
        <div className={helper || (paneFull && !narrow) ? 'hidden' : 'contents'}>
          <ChatView conversationId={conversationId} strip={agentBar || undefined} />
        </div>
        {helper && !(paneFull && !narrow) && <HelperChat key={helper.key} helper={helper} parent={parentModel} conversationId={conversationId} onBack={() => openHelper(null)} />}
        {!inNotebook && !narrow && showParams && !paneFull && trevFixedSplit && (() => {
          const room = winWidth - (sidebarOpen ? sidebarWidth : 0);
          const max = Math.max(ARTIFACT_MIN, room - TREV_CHAT_WIDTH);
          const value = Math.min(max, Math.max(ARTIFACT_MIN, artifactWidth || room * 0.6)); // as the panel's width below
          return <ResizeHandle label="Artifact width" edge={left ? 'right' : 'left'} value={value} onChange={setArtifactWidth} min={ARTIFACT_MIN} max={max} reset={0} />;
        })()}
        {!inNotebook && !narrow && showParams && !paneFull && !trevFixedSplit && <ResizeHandle label="Info panel width" edge={left ? 'right' : 'left'} value={paramsWidth} onChange={setParamsWidth} min={PANEL_MIN} max={Math.max(560, winWidth - (sidebarOpen ? sidebarWidth : 0) - CHAT_ROOM)} reset={PANEL_MIN} />}
        {/* Stays mounted so closing can animate; inert while closed so it is out of the tab order. */}
        {!inNotebook && narrow && (
          <Drawer side={left ? 'left' : 'right'} open={showParams} onClose={closeDrawer} width={paramsWidth} label={agentRun ? 'Run panel' : 'Info panel'}>
            {panel}
          </Drawer>
        )}
        {/* wide while it reads a file or shows the browser; all the place with the browser or artifact expanded */}
        {!inNotebook && !narrow && (
          <div
            style={{
              width: !showParams
                ? 0
                : paneFull
                  ? undefined
                  : trevFixedSplit
                    ? `max(${ARTIFACT_MIN}px, min(${artifactWidth ? `${artifactWidth}px` : '60%'}, calc(100% - ${TREV_CHAT_WIDTH}px)))`
                    : panelWide || browserShown
                      ? `min(max(${paramsWidth}px, 60vw), calc(100% - ${CHAT_ROOM}px))`
                      : `min(${paramsWidth}px, max(${PANEL_MIN}px, calc(100% - ${CHAT_ROOM}px)))`,
            }}
            className={cn('panel-anim overflow-hidden', showParams && paneFull ? 'min-w-0 flex-1' : 'shrink-0')}
            inert={!showParams}
          >
            {panel}
          </div>
        )}
      </div>
      {agentProject && <AgentProjectDialog open={editingAgentProject} onOpenChange={setEditingAgentProject} project={agentProject} />}
    </>
  );
}
