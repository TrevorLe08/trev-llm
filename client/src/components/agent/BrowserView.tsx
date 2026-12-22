import { ArrowLeft, ArrowRight, Camera, Check, Copy, Eraser, ExternalLink, Globe, Maximize2, Minimize2, MonitorSmartphone, MoreHorizontal, Plus, RotateCw, Server, Square, SquareTerminal, X } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { downloadBlob } from '@/lib/study-export.ts';
import { useStore } from '@/state/store.ts';
import { folderKey, stop } from '@/state/chat.ts';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useCovered, useNativePlace } from '@/lib/native-browser.ts';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { argsOf, browserBusy, flattenBrowserCalls, toolAction } from '@/lib/tool-label.ts';
import { cn } from '@/lib/utils';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import type { ConvView, ToolCall } from '@/types.ts';

// The page an agent run works on (server agent/browser.ts), as a browser both the user and the agent use: its address,
// the page live, and what the agent is doing.

// Every browser step of a run (direct or delegated to a browser subagent), including the reply being written.
export function useBrowserSteps(conversationId: string, data?: ConvView) {
  const streaming = useStore((s) => (s.streaming?.conversationId === conversationId ? s.streaming : null));
  const rounds = (data?.messages ?? []).filter((m) => m.role === 'assistant').flatMap((m) => (streaming?.id === m.id ? streaming.rounds : (m.steps ?? [])));
  if (streaming && !data?.messages.some((m) => m.id === streaming.id)) rounds.push(...streaming.rounds);
  return flattenBrowserCalls(rounds.flatMap((r) => r.calls));
}

const label = (c: ToolCall) => {
  const a = toolAction(c);
  return a.verb.endsWith('·') ? a.target : `${a.verb} ${a.target}`.trim();
};

type Tab = { id: number; url: string; title: string; label?: string }; // label: its desktop webview
// pointer: where the agent's pointer is, as parts of the window (size, in pixels); none until it has moved
// native: the desktop app's own webview, laid over the page's place (lib/native-browser.ts), not pictures
// frame: the window's size picked to try the page at (the Viewport menu, or the agent's browser_open with a size); none: the view's
type Frame = { width: number; height: number } | null;
type PageState =
  | { open: false; frame?: Frame }
  | { open: true; n: number; url: string; title: string; tab?: number; tabs: Tab[]; refused?: string; pointer?: [number, number]; size: [number, number]; native?: boolean; profile?: 'native' | 'kept' | 'temp'; locked?: boolean; frame?: Frame };
type Input =
  | { kind: 'open'; url: string }
  | { kind: 'back' | 'forward' | 'reload' }
  | { kind: 'mouse'; type: 'down' | 'up' | 'move'; x: number; y: number; button?: string; count?: number }
  | { kind: 'look'; dx: number; dy: number }
  | { kind: 'lockbutton'; type: 'down' | 'up'; button?: string }
  | { kind: 'unlock' }
  | { kind: 'wheel'; x: number; y: number; dx: number; dy: number; locked?: boolean }
  | { kind: 'key'; type: 'down' | 'up'; key: string }
  | { kind: 'text'; text: string }
  | { kind: 'size'; width: number; height: number; scale: number }
  | { kind: 'tab'; action: 'new' | 'switch' | 'close'; id?: number }
  | { kind: 'thinking'; on: boolean; color: string; bg: string; fg: string }
  | { kind: 'clear' }
  | { kind: 'frame'; width?: number; height?: number };
const BUTTONS = ['left', 'middle', 'right'];
const pageKey = (id: string) => ['browser', id];
// the window's size to try a page at (the view's frame takes it, and the page's window follows the frame); none: the view's
const DEVICES = [
  { id: 'responsive', label: 'Responsive' },
  { id: 'mobile', label: 'Mobile', size: [375, 812] },
  { id: 'mobile-landscape', label: 'Mobile landscape', size: [812, 375] }, // a phone turned sideways, for games
  { id: 'tablet', label: 'Tablet', size: [768, 1024] },
  { id: 'desktop', label: 'Desktop', size: [1280, 800] },
] as const;
type Device = (typeof DEVICES)[number]['id'];

// One after another, as the user did them: a click's down and up never cross. Moves and wheel turns that come while
// one is on its way wait as one (the latest place, the turns added up), so a fast hand never builds a backlog.
let queue = Promise.resolve();
let sending = 0;
let held: { conversationId: string; i: Input } | null = null;
let lockListener: ((conversationId: string) => void) | null = null;
const merges = (i: Input) => (i.kind === 'mouse' && i.type === 'move') || i.kind === 'wheel' || i.kind === 'look';
function sendInput(conversationId: string, i: Input) {
  if (merges(i) && sending) {
    const h = held?.conversationId === conversationId && held.i.kind === i.kind ? held.i : null;
    if (held && !h) post(held.conversationId, held.i); // another kind waiting: it goes first
    const merged =
      h?.kind === 'wheel' && i.kind === 'wheel'
        ? { ...i, dx: h.dx + i.dx, dy: h.dy + i.dy, locked: i.locked ?? h.locked }
        : h?.kind === 'look' && i.kind === 'look'
          ? { kind: 'look' as const, dx: h.dx + i.dx, dy: h.dy + i.dy }
          : i;
    held = { conversationId, i: merged };
    return queue;
  }
  if (held) post(held.conversationId, held.i);
  return post(conversationId, i);
}
function post(conversationId: string, i: Input) {
  if (held?.i === i) held = null;
  sending++;
  queue = queue
    .then(async () => {
      const r = await api<{ locked?: boolean }>(`/conversations/${conversationId}/browser/input`, 'POST', i);
      if (r?.locked) lockListener?.(conversationId);
    })
    .catch((e: Error) => void toast.error(e.message))
    .finally(() => {
      sending--;
      if (!sending && held) post(held.conversationId, held.i);
      if (!['mouse', 'look', 'lockbutton', 'key', 'size', 'wheel', 'thinking'].includes(i.kind)) void queryClient.invalidateQueries({ queryKey: pageKey(conversationId) });
    });
  return queue;
}

// Open an address or a file of the folder in the run's browser (the address bar, the Files tab).
export const openPage = (conversationId: string, url: string) => sendInput(conversationId, { kind: 'open', url });

// A command the agent left running in the folder (run_command with background, server agent/background.ts); url: the
// address it says it serves on, while it runs.
export interface BgJob {
  id: string;
  command: string;
  code: number | string | null; // null: still running
  startedAt: number;
  endedAt: number | null;
  out: string; // the end of what it printed
  url: string | null;
}
// Checked every 2 s while one runs or the agent works (it may start one); shared by the Commands tab and the New tab page.
export const useBackground = (conversationId: string, busy: boolean, enabled = true) =>
  useQuery({
    queryKey: [...folderKey(conversationId), 'background'],
    queryFn: () => api<BgJob[]>(`/conversations/${conversationId}/background`),
    enabled,
    refetchInterval: (q) => (busy || q.state.data?.some((j) => j.code === null) ? 2000 : false),
  });

// The dev servers running for the folder, as the Servers list of Claude's app: one opens in the run's browser, Stop ends it.
export function ServerList({ conversationId, jobs, busy, className }: { conversationId: string; jobs: BgJob[]; busy: boolean; className?: string }) {
  const [, setParams] = useSearchParams();
  const servers = jobs.filter((j) => j.code === null && j.url);
  if (!servers.length) return null;
  return (
    <ul className={cn('w-full space-y-1.5', className)} aria-label="Servers">
      {servers.map((j) => {
        const port = /:(\d+)/.exec(j.url!.replace(/^https?:\/\//, ''))?.[1];
        return (
          <li key={j.id} className="flex items-center gap-1 rounded-xl border bg-card pr-1.5 text-sm">
            <button
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-l-xl py-2.5 pl-3 text-left hover:bg-accent/50 disabled:cursor-default disabled:hover:bg-transparent"
              disabled={busy}
              onClick={() => {
                setParams((p) => (p.get('browser') || p.set('browser', 'live'), p), { replace: true }); // the browser shown, expanded or not
                void openPage(conversationId, j.url!);
              }}
              title={busy ? 'The agent is using the browser' : `Open ${j.url} in the browser`}
            >
              <Server className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate font-mono text-xs" title={j.command}>
                {j.command}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{port ? `:${port}` : j.url}</span>
            </button>
            <button
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-red-500 hover:bg-red-500/15"
              onClick={() =>
                void api(`/conversations/${conversationId}/background/${j.id}/stop`, 'POST')
                  .catch((e: Error) => toast.error(e.message))
                  .then(() => queryClient.invalidateQueries({ queryKey: [...folderKey(conversationId), 'background'] }))
              }
              aria-label={`Stop ${j.command}`}
              title="Stop the server"
            >
              <Square className="size-3 fill-current" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// The page the run's browser shows, live, its window as big as the view: the user clicks, types, scrolls and opens
// addresses in it as in a browser, on the same page the agent works on (its pointer drawn in it), but not while a run
// goes on: then the page is the agent's. A browser closed is an empty view, not its last picture.
// panel: the side panel's menu and close button, at the end of the tab strip; inset: room for the app's sidebar button
// expanded: the view takes the chat's place too (ChatPage, ?browser=full)
export default function BrowserView({ conversationId, steps, busy, onClose, expanded = false, onExpand, panel, inset = false }: { conversationId: string; steps: ToolCall[]; busy: boolean; onClose: () => void; expanded?: boolean; onExpand?: () => void; panel?: ReactNode; inset?: boolean }) {
  const [, setParams] = useSearchParams();
  const step = steps.at(-1);
  const working = !!step && browserBusy(step);
  // the run goes on after its last browser step: the model is thinking about what it saw (or doing something else)
  const thinking = busy && !!step && !working;
  const jobs = useBackground(conversationId, busy).data ?? []; // its dev servers, for the New tab page
  // where the page is now, whoever moved it; a new browser (n) is a new stream
  const state = useQuery({ queryKey: pageKey(conversationId), queryFn: () => api<PageState>(`/conversations/${conversationId}/browser/page`), refetchInterval: 1000 }).data;
  // the size the page is tried at, kept by the server so the agent's browser_open with a size shows here too
  const frameSize = state?.frame ? ([state.frame.width, state.frame.height] as const) : null;
  const device: Device | null = frameSize ? (DEVICES.find((d) => 'size' in d && d.size[0] === frameSize[0] && d.size[1] === frameSize[1])?.id ?? null) : 'responsive';
  const frameLabel = device ? DEVICES.find((d) => d.id === device)!.label : `${frameSize![0]}×${frameSize![1]}`;
  const live = state?.open ? state : null;
  const refused = live?.refused;
  useEffect(() => void (refused && toast(refused)), [refused]); // a link the user clicked that leaves this computer
  const page = live ? { title: live.title, url: live.url } : null;
  const blank = (u?: string) => !u || u.startsWith('about:blank'); // a new tab (the desktop's: about:blank#tab): no address, the New tab page
  // with no browser, the address the agent is opening, if it is
  const url = live ? (blank(live.url) ? '' : live.url) : working && step ? String(argsOf(step).url ?? '') : '';
  const address = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null); // the address being typed
  const alt = page ? `The page ${page.title}` : 'The page';
  const send = (i: Input) => void sendInput(conversationId, i);
  const mine = !!live && !busy; // the user's hands on the page
  // the desktop webview: on the page's place while a page shows and nothing of the app covers it; meanwhile a still
  // picture of it stands there, so the place never flashes empty
  const native = !!live?.native;
  const overlay = !native || blank(live?.url); // the app draws over the page: no desktop webview there
  const spot = useRef<HTMLDivElement>(null);
  const covered = useCovered(spot, native);
  const [still, setStill] = useState<{ src: string; ready: boolean } | null>(null);
  useEffect(() => setStill(covered ? { src: `/api/conversations/${conversationId}/browser/still?t=${Date.now()}`, ready: false } : null), [covered, conversationId]);
  const showRef = useRef(false);
  showRef.current = native && !blank(live?.url) && !(covered && still?.ready);
  const labelRef = useRef<string | undefined>(undefined);
  labelRef.current = live?.tabs.find((t) => t.id === live.tab)?.label;
  useNativePlace(
    spot,
    native,
    useCallback(() => labelRef.current, []),
    useCallback(() => showRef.current, []),
  );
  // "Thinking" drawn in the page, in a bubble that rides the agent's pointer, in the app's colours (server agent/browser.ts
  // think): the desktop webview and the headless picture alike, so it never lags behind the pointer
  const pageOpen = !!live && !blank(live.url);
  useEffect(() => {
    if (!pageOpen) return;
    const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
    send({ kind: 'thinking', on: thinking, color: css('--primary'), bg: css('--popover'), fg: css('--popover-foreground') });
  }, [pageOpen, thinking, live?.n]);

  // the page's window takes the view's size, as a browser's does (the server keeps it for a browser not open yet)
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const ro = new ResizeObserver(([e]) => {
      clearTimeout(timer);
      const { width, height } = e.contentRect;
      if (width >= 320 && height >= 240) timer = setTimeout(() => send({ kind: 'size', width: Math.round(width), height: Math.round(Math.min(2000, height)), scale: devicePixelRatio }), 200);
    });
    ro.observe(box.current!);
    return () => (clearTimeout(timer), ro.disconnect());
    // a new browser (n) gets the size again: one the agent opened before the view did
  }, [conversationId, live?.n]);

  const img = useRef<HTMLImageElement>(null);
  const [clientLocked, setClientLocked] = useState(false);
  const [showEscHint, setShowEscHint] = useState(false);
  const wasLockedRef = useRef(false);
  const pageLocked = !!live?.locked;
  useEffect(() => {
    const onChange = () => {
      const on = !!img.current && document.pointerLockElement === img.current;
      setClientLocked(on);
      if (on && !wasLockedRef.current) setShowEscHint(true);
      // whatever pageLocked says: it is asked for only now and then, so a quick Esc came before it and left the page locked
      if (!on && wasLockedRef.current) send({ kind: 'unlock' });
      wasLockedRef.current = on;
    };
    document.addEventListener('pointerlockchange', onChange);
    return () => document.removeEventListener('pointerlockchange', onChange);
  }, [conversationId]);
  useEffect(() => {
    if (!showEscHint) return;
    const t = setTimeout(() => setShowEscHint(false), 2000);
    return () => clearTimeout(t);
  }, [showEscHint]);
  useEffect(() => {
    lockListener = (id) => {
      if (id === conversationId && img.current && document.pointerLockElement !== img.current) {
        void Promise.resolve(img.current.requestPointerLock()).catch(() => undefined);
      }
    };
    return () => {
      if (lockListener) lockListener = null;
    };
  }, [conversationId]);
  useEffect(() => {
    if ((!pageLocked || !mine) && img.current && document.pointerLockElement === img.current) {
      document.exitPointerLock();
    }
  }, [pageLocked, mine]);
  const at = (e: { clientX: number; clientY: number }) => {
    // the picture inside the box (object-contain), which has bands beside it until the window has the view's size
    const el = img.current!;
    const r = el.getBoundingClientRect();
    const k = Math.min(r.width / (el.naturalWidth || r.width), r.height / (el.naturalHeight || r.height));
    const [w, h] = [(el.naturalWidth || r.width) * k, (el.naturalHeight || r.height) * k];
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { x: clamp((e.clientX - r.left - (r.width - w) / 2) / w), y: clamp((e.clientY - r.top - (r.height - h) / 2) / h) };
  };
  // pointer events carry no click count: a second press soon after and near the first is a double click
  const last = useRef({ t: 0, x: 0, y: 0, count: 1 });
  const held = useRef(new Map<string, string>()); // keys down (by code) with the name sent, to let go of the same one
  const bar = 'flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground';
  const pageUrl = live && /^https?:/.test(live.url) ? live.url : ''; // a page of the web or a local server, not a file
  const saveShot = async () => {
    try {
      const res = await fetch(`/api/conversations/${conversationId}/browser/still?clean=1&t=${Date.now()}`);
      if (!res.ok) return void toast.error('No picture of the page to save');
      const name = (live?.title || 'page').slice(0, 60);
      const saved = await downloadBlob(`${name} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.jpg`, await res.blob());
      if (saved) toast.success('Screenshot saved');
    } catch {
      toast.error('Could not capture screenshot');
    }
  };
  // Ctrl+Shift+\ expands the view and puts the chat back, as the browser pane of Claude's app
  useEffect(() => {
    if (!onExpand) return;
    const key = (e: KeyboardEvent) => e.ctrlKey && e.shiftKey && e.code === 'Backslash' && (e.preventDefault(), onExpand());
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [onExpand]);
  const nav = 'flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent [&_svg]:size-4';

  // the page of a new tab, or of no browser yet: the app's logo without its colours, and the folder's dev servers
  const newTab = (
    <div className="flex size-full flex-col items-center justify-center gap-2 overflow-y-auto p-8 text-center text-sm text-muted-foreground">
      <img src="/logo/logo.png" alt="" draggable={false} className="mb-2 size-16 opacity-60 grayscale select-none" />
      <span className="text-base font-medium text-foreground">Browse with Trev</span>
      <p className="max-w-xs">Type an address or a file of the folder, or ask the agent to open a page with /browser.</p>
      <ServerList conversationId={conversationId} jobs={jobs} busy={busy} className="mt-4 max-w-md" />
    </div>
  );

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-background">
      {/* the tab strip, as a browser's: each tab with its close button (the last one closed shuts the browser), and + */}
      <div className={cn('flex h-10 shrink-0 items-end gap-1 border-b bg-muted/60 px-2', inset && 'h-12 pl-12')}>
        <div role="tablist" aria-label="Tabs" className="flex min-w-0 items-end gap-1 overflow-x-auto">
          {(live?.tabs.length ? live.tabs : [{ id: 0, url: page?.url ?? '', title: page?.title ?? '' }]).map((t) => {
            const on = live ? t.id === live.tab : true;
            return (
              <div key={t.id} role="tab" aria-selected={on} className={cn('group flex h-8 w-44 min-w-24 shrink items-center gap-2 rounded-t-lg pr-1 pl-3 text-xs', on ? 'border border-b-0 bg-background' : 'text-muted-foreground hover:bg-background/60')}>
                <button className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 disabled:cursor-default" disabled={!mine || on} onClick={() => send({ kind: 'tab', action: 'switch', id: t.id })} title={t.url}>
                  {on && working ? <Spinner kind="tool" className="size-3.5 shrink-0" /> : <Globe className="size-3.5 shrink-0 text-muted-foreground" />}
                  <span className={cn('truncate', on && 'font-medium')}>{blank(t.url) ? 'New tab' : t.title || t.url}</span>
                </button>
                {/* the last tab closed (or the New tab of a browser not started) closes the browser and its view */}
                <button
                  className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-foreground/10 disabled:invisible"
                  disabled={!!live && !mine}
                  onClick={() => {
                    if (live) send({ kind: 'tab', action: 'close', id: t.id });
                    if (!live || live.tabs.length <= 1) onClose();
                  }}
                  aria-label={`Close the tab ${blank(t.url) ? 'New tab' : t.title}`}
                  title={!live || live.tabs.length <= 1 ? 'Close the browser' : 'Close the tab'}
                >
                  <X className="size-3" />
                </button>
              </div>
            );
          })}
        </div>
        <button
          className="mb-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground disabled:cursor-default disabled:opacity-40"
          disabled={busy}
          onClick={() => {
            send({ kind: 'tab', action: 'new' });
            address.current?.focus();
          }}
          aria-label="New tab"
          title="New tab"
        >
          <Plus className="size-4" />
        </button>
        {busy && (
          <span className="mb-2 ml-2 flex shrink-0 items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
            <span className="size-1.5 animate-pulse rounded-full bg-current" /> Live
          </span>
        )}
        <div className="mb-1 ml-auto flex shrink-0 items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger className={bar} aria-label="More" title="More">
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem disabled={!pageUrl} onSelect={() => window.open(pageUrl, '_blank', 'noopener')}>
                <ExternalLink /> Open in your browser
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!pageUrl} onSelect={() => void navigator.clipboard.writeText(pageUrl).then(() => toast('Link copied'))}>
                <Copy /> Copy link
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!live || blank(live.url)} onSelect={() => void saveShot()}>
                <Camera /> Save screenshot
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <MonitorSmartphone className="size-4 text-muted-foreground" /> Viewport <span className="ml-auto pl-3 text-xs text-muted-foreground">{frameLabel}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {DEVICES.map((d) => (
                    <DropdownMenuItem key={d.id} onSelect={() => send({ kind: 'frame', ...('size' in d && { width: d.size[0], height: d.size[1] }) })}>
                      <Check className={cn(device !== d.id && 'invisible')} /> {d.label}
                      {'size' in d && <span className="ml-auto pl-3 text-xs text-muted-foreground tabular-nums">{d.size.join('×')}</span>}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem onSelect={() => setParams((p) => (p.set('tab', 'commands'), p))}>
                <SquareTerminal /> Show dev server logs
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {live && live.profile && live.profile !== 'native' && (
                <DropdownMenuItem
                  disabled
                  title={live.profile === 'temp' ? 'Sign-ins are lost when this browser closes. Settings → Storage can keep them.' : undefined}
                >
                  <Globe /> {live.profile === 'kept' ? 'Saved sign-ins (kept profile)' : 'Temporary profile'}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem variant="destructive" disabled={!pageUrl || busy} onSelect={() => void sendInput(conversationId, { kind: 'clear' }).then(() => toast(`Cleared the cookies and stored data of ${new URL(pageUrl).host}`))}>
                <Eraser /> Clear browsing data
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {onExpand && (
            <button className={bar} onClick={onExpand} aria-label={expanded ? 'Put the chat back' : 'Expand the browser'} title={expanded ? 'Put the chat back (Ctrl+Shift+\\)' : 'Expand the browser over the chat (Ctrl+Shift+\\)'} aria-pressed={expanded}>
              {expanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </button>
          )}
          {panel}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 border-b px-2 py-1.5">
        <button className={nav} disabled={!mine} onClick={() => send({ kind: 'back' })} aria-label="Back" title="Back">
          <ArrowLeft />
        </button>
        <button className={nav} disabled={!mine} onClick={() => send({ kind: 'forward' })} aria-label="Forward" title="Forward">
          <ArrowRight />
        </button>
        <button className={nav} disabled={!mine} onClick={() => send({ kind: 'reload' })} aria-label="Reload" title="Reload">
          <RotateCw />
        </button>
        <form
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted px-3 text-sm focus-within:ring-2 focus-within:ring-ring"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft?.trim()) send({ kind: 'open', url: draft.trim() });
            (document.activeElement as HTMLElement | null)?.blur();
          }}
        >
          <Globe className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={address}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-default"
            value={draft ?? url}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => (setDraft(url), e.target.select())}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
            placeholder="localhost:5173, https://…, or a file of the folder (index.html)"
            aria-label="Address"
            title={url}
            spellCheck={false}
          />
        </form>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-muted/30">
      {/* the page's frame: the view's whole place, or a device's size inside it (never bigger than the place) */}
      <div ref={box} className={cn('relative flex items-center justify-center overflow-hidden', frameSize ? 'rounded-lg border bg-background shadow-sm' : 'size-full')} style={frameSize ? { width: `min(${frameSize[0]}px, 100%)`, height: `min(${frameSize[1]}px, 100%)` } : undefined}>
        {live && blank(live.url) ? (
          newTab
        ) : native ? (
          // the desktop webview's place; the still picture shows while the app covers it
          <div ref={spot} className="relative size-full">
            {labelRef.current?.startsWith('agent-pop-') ? (
              // a tab the page opened (a sign-in, a link to a new tab): the desktop app shows it in a window of its own
              <div className="flex size-full items-center justify-center p-6 text-center text-sm text-muted-foreground">This tab is open in a window of its own, above the app, as the page asked. Close it there, or pick another tab here.</div>
            ) : (
              still && <img src={still.src} alt={alt} onLoad={() => setStill((v) => v && { ...v, ready: true })} className="absolute inset-0 size-full object-cover" />
            )}
          </div>
        ) : live && !mine ? (
          <img src={`/api/conversations/${conversationId}/browser?n=${live.n}`} alt={alt} draggable={false} className="block size-full object-contain select-none" title="The agent is using the page: press Stop to take over" />
        ) : live ? (
          <img
            ref={img}
            src={`/api/conversations/${conversationId}/browser?n=${live.n}`}
            alt={alt}
            tabIndex={0}
            draggable={false}
            className="block size-full cursor-default object-contain outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onPointerDown={(e) => {
              e.preventDefault(); // no picture drag, no text selected around it
              e.currentTarget.focus();
              if (clientLocked) {
                send({ kind: 'lockbutton', type: 'down', button: BUTTONS[e.button] ?? 'left' });
                return;
              }
              // one or the other: capturing the pointer while it is being locked throws, and the press was never sent
              if (pageLocked) void Promise.resolve(e.currentTarget.requestPointerLock()).catch(() => undefined);
              else e.currentTarget.setPointerCapture(e.pointerId);
              const l = last.current;
              const count = performance.now() - l.t < 500 && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 6 ? Math.min(3, l.count + 1) : 1;
              last.current = { t: performance.now(), x: e.clientX, y: e.clientY, count };
              send({ kind: 'mouse', type: 'down', ...at(e), button: BUTTONS[e.button] ?? 'left', count });
            }}
            onPointerUp={(e) => {
              if (clientLocked) send({ kind: 'lockbutton', type: 'up', button: BUTTONS[e.button] ?? 'left' });
              else send({ kind: 'mouse', type: 'up', ...at(e), button: BUTTONS[e.button] ?? 'left', count: last.current.count });
            }}
            onPointerMove={(e) => {
              if (clientLocked) send({ kind: 'look', dx: e.movementX, dy: e.movementY });
              else send({ kind: 'mouse', type: 'move', ...at(e) });
            }}
            onWheel={(e) => {
              if (clientLocked) send({ kind: 'wheel', x: 0.5, y: 0.5, dx: e.deltaX, dy: e.deltaY, locked: true });
              else send({ kind: 'wheel', ...at(e), dx: e.deltaX, dy: e.deltaY });
            }}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return; // the paste event brings the text
              e.preventDefault();
              e.stopPropagation(); // the app's own shortcuts do not run while the page has the keys
              if (e.nativeEvent.isComposing) return;
              held.current.set(e.code || e.key, e.key);
              send({ kind: 'key', type: 'down', key: e.key });
            }}
            onKeyUp={(e) => {
              e.preventDefault();
              const key = held.current.get(e.code || e.key);
              if (!key) return;
              held.current.delete(e.code || e.key);
              send({ kind: 'key', type: 'up', key });
            }}
            // keys still down when the view loses focus (Alt+Tab) are let go of, or the page would keep them held
            onBlur={() => {
              held.current.forEach((key) => send({ kind: 'key', type: 'up', key }));
              held.current.clear();
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text');
              if (text) send({ kind: 'text', text });
            }}
          />
        ) : working ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-sm text-muted-foreground">
            <Spinner kind="tool" className="size-6" />
            Opening the page…
          </div>
        ) : (
          newTab
        )}
        {/* what it does now, or thinks: at the top, wrapped, never cut by the edge */}
        {/* the desktop webview gets "Thinking" and Stop drawn on the page itself (server agent/browser.ts): no bar above it */}
        {/* "Thinking" at the top only with no page to draw it on (a new tab); a page has it by the pointer */}
        {mine && pageLocked && !clientLocked && overlay && (
          <div className="pointer-events-none absolute inset-x-4 top-3 z-10 flex justify-center">
            <span className="max-w-96 rounded-md bg-popover/95 px-2.5 py-1 text-xs font-medium text-popover-foreground shadow-lg ring-1 ring-foreground/10">
              Click the page to control the game · Esc releases the mouse
            </span>
          </div>
        )}
        {mine && clientLocked && showEscHint && overlay && (
          <div className="pointer-events-none absolute inset-x-4 top-3 z-10 flex justify-center">
            <span className="rounded-md bg-popover/90 px-2.5 py-1 text-xs font-medium text-popover-foreground shadow-lg ring-1 ring-foreground/10">
              Esc releases the mouse
            </span>
          </div>
        )}
        {(working || (thinking && blank(live?.url))) && overlay && (
          <div className="pointer-events-none absolute inset-x-4 top-3 z-10 flex justify-center">
            {thinking ? <Thinking /> : <Pill>{step && label(step)}</Pill>}
          </div>
        )}
        {busy && overlay && (
          <button
            className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-lg hover:bg-red-700"
            onClick={() => void stop()}
            title="Stop the agent run"
          >
            <Square className="size-3.5 fill-current" /> Stop
          </button>
        )}
      </div>
      </div>
    </div>
  );
}

// "Thinking" with its animation: the word only, not what the model thinks.
const Thinking = ({ className }: { className?: string }) => (
  <span className={cn('flex max-w-96 items-center gap-2 rounded-lg bg-popover/95 px-2.5 py-1.5 text-xs text-popover-foreground shadow-lg ring-1 ring-foreground/10', className)} role="status">
    <Spinner kind="think" className="size-4 text-primary" />
    <span className="thinking-shimmer font-medium">Thinking</span>
  </span>
);

// The label of the step being done, in the theme's colours as "Thinking".
const Pill = ({ children, className }: { children: ReactNode; className?: string }) => (
  <span className={cn('flex max-w-96 items-center gap-1.5 rounded-md bg-popover/95 px-2 py-1 text-xs font-medium text-popover-foreground shadow-lg ring-1 ring-foreground/10', className)}>
    <Spinner kind="tool" className="size-3 shrink-0" />
    <span className="line-clamp-2 min-w-0">{children}</span>
  </span>
);
