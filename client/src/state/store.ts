import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { toast } from 'sonner';
import type { CostBreakdown, Effort, Params, Round, Stats } from '@/types.ts';

export interface ArtifactDraft {
  path: string;
  text: string;
  op?: 'create' | 'edit' | 'replace';
  section?: string;
}

// UI state and the live stream only; anything that comes from the server is a query (see queries.ts).
export interface Streaming {
  conversationId: string;
  id: string; // assistant message being written
  reasoning: string;
  rounds: Round[]; // text + tool calls per model turn; a reply without tools has one round
  model?: string; // the model Auto picked for this reply
  effort?: Effort; // the level it answers at, as that model takes it (Auto: maybe the decision model's pick)
  startedAt: number;
  phase?: { label: string; key?: string; at: number; draft?: ArtifactDraft; waiting?: 'sub' | 'bg'; bgId?: string; tasks?: number }; // what it waits on before tokens flow (loading model, upstream…); draft: a Trev artifact being written/edited
  ctx?: Stats; // the window as the server last reported it during this reply ('context' event)
  live: number; // estimated tokens streamed / tool results since that report
  spent?: {
    prompt: number;
    cached: number;
    out: number;
    usd: number;
    savedUsd?: number;
    breakdown?: CostBreakdown;
    lastPrompt?: number;
    lastCached?: number;
    at?: number;
    cacheDropped?: boolean;
  }; // the run's tokens and cost so far ('spent' event)
  pending?: string[]; // said to the agent run (Ctrl+Enter) and not read by it yet: shown at once, under the reply
}

export const MAX_QUEUED = 5; // messages waiting for a chat's run to end

interface State {
  showParams: boolean;
  showSidebar: boolean;
  folded: string[]; // parts the user hid: sidebar 'projects', 'chats', `project:<id>` (its chats); chat panel `info:<section>`
  toolsEnabled: boolean;
  overview: boolean; // a notebook chat answers from the prepared summaries of whole sources
  searchFirst: boolean; // a notebook chat sends no passages up front: the AI searches the sources with its tools
  shareProfile: boolean; // send profile name + bio to the model
  shareWithCloud: boolean; // also send the profile to cloud models (off: local models only)
  skipCloudFileConfirm: boolean; // skip confirmation when sending files/images to a cloud provider
  locked: boolean; // the server answered "app locked": show the lock screen
  effort: Effort | ''; // reasoning picked in the chat box for chats (effortOf: up to high)
  boardEffort: Effort; // …for a generation's agent: high, as the prompt decides how good the picture is
  agentEffort: Effort | ''; // the same for agent runs (up to ultra)
  sidebarWidth: number;
  paramsWidth: number;
  artifactWidth: number; // a Trev artifact's width the user dragged; 0 = 60% of the place (ChatPage.tsx)
  panelWide: boolean; // a file is read in the right panel made wide (agent/FilesTab.tsx); not kept
  artifactFull: boolean; // Trev artifact expanded over the chat column too (not kept)
  artifactFocus: boolean; // a Trev artifact is open: sidebar collapses out of the way (not kept)
  sidebarPeek: boolean; // user toggled the sidebar back open while artifactFocus is on (not kept)
  panelSide: 'left' | 'right'; // which side of the chat the info / run panel sits on
  fileView: FileView; // how the run panel's Files tab shows a file (agent/FilesTab.tsx)
  notebookPanels: NotebookPanels; // the side panels of a notebook's own screen
  theme: Theme;
  dark: boolean; // what is shown: the theme, or the OS setting for 'system'
  textSize: number; // the page's root font size in % of 16px (Settings → Personalization); rem text and spacing follow it
  providerId: string;
  model: string;
  // Prompt/params saved in this browser before they moved to per-model settings on the server; uploaded once, then cleared.
  legacy: { systemPrompt: string; params: Params } | null;
  profile: Profile;
  style: Style;
  notify: boolean; // a notification when an agent run ends or needs the user while they look elsewhere (lib/notify.ts)
  notifySound: boolean; // and a short tone with it
  showPet: boolean; // show Trev the banana cat mascot sitting on the chat bar
  intelligentUi: boolean; // the AI may answer with interactive blocks (components/ui-intelligent); its format costs tokens
  streaming: Streaming | null;
  queued: Record<string, string[]>; // per chat: messages that go out one by one once its run ends (Enter while it works; not kept)
  narrow: boolean; // a window of half a PC screen or an iPad: side panels open over the page instead of beside it
  drawer: DrawerId | null; // narrow: the one panel open over the page (not kept; showSidebar & co. stay the wide choices)
  taskTemplates: { name: string; text: string }[]; // agent tasks kept to give again (the chat box's + menu)
  tests: Record<string, TestResult>; // key: `${providerId}:${model}`, kept for this session only
}

// Kept in this browser only; avatar is a small data URL.
export interface Profile {
  name: string;
  avatar: string;
  email: string;
  bio: string;
}

// How the AI should write (Settings → Personalization); sent with every message, 'default' adds nothing.
export type Level = 'default' | 'more' | 'less';
export type Tone = 'default' | 'professional' | 'friendly' | 'candid' | 'quirky' | 'efficient' | 'nerdy' | 'cynical';
export interface Style {
  tone: Tone;
  warmth: Level;
  enthusiasm: Level;
  emoji: Level;
  visual: Level;
  headers: Level;
}
export const DEFAULT_STYLE: Style = { tone: 'default', warmth: 'default', enthusiasm: 'default', emoji: 'default', visual: 'default', headers: 'default' };

// A notebook's own screen has Sources on the left and Studio on the right, each with a width and a shown/hidden switch.
export interface NotebookPanels {
  left: number;
  right: number;
  showLeft: boolean;
  showRight: boolean;
}

export type TestResult = { status: 'busy' } | { status: 'ok'; ms: number; reply: string } | { status: 'error'; ms: number; error: string };

export type Theme = 'light' | 'dark' | 'system';
const OS_DARK = matchMedia('(prefers-color-scheme: dark)');
const resolveDark = (t: Theme) => (t === 'system' ? OS_DARK.matches : t === 'dark');
const NARROW = matchMedia('(max-width: 1024px)'); // css px, whatever the text size

// tree: the folder's tree beside an open file (at: auto puts it on the panel's outer edge); pastEnd: room after the last line
export interface FileView {
  wrap: boolean;
  tabSize: number;
  guides: boolean;
  whitespace: boolean;
  pastEnd: boolean;
  tree: boolean;
  treeAt: 'auto' | 'left' | 'right';
}
const FILE_VIEW: FileView = { wrap: true, tabSize: 4, guides: true, whitespace: false, pastEnd: false, tree: false, treeAt: 'auto' };

export const useStore = create<State>()(
  persist(
    (): State => ({
      showParams: true,
      showSidebar: true,
      folded: [],
      toolsEnabled: true,
      overview: false,
      searchFirst: false,
      shareProfile: true,
      shareWithCloud: false,
      skipCloudFileConfirm: false,
      locked: false,
      effort: '',
      boardEffort: 'high',
      agentEffort: '',
      sidebarWidth: 256,
      paramsWidth: 340, // PanelHeader's PANEL_MIN
      artifactWidth: 0,
      panelWide: false,
      artifactFull: false,
      artifactFocus: false,
      sidebarPeek: false,
      panelSide: 'right',
      fileView: FILE_VIEW,
      notebookPanels: { left: 320, right: 360, showLeft: true, showRight: true },
      theme: 'system',
      dark: OS_DARK.matches,
      textSize: 112.5, // index.css's own default
      providerId: '9router',
      model: '',
      legacy: null,
      profile: { name: '', avatar: '', email: '', bio: '' },
      style: DEFAULT_STYLE,
      intelligentUi: true,
      notify: true,
      notifySound: true,
      showPet: true,
      streaming: null,
      queued: {},
      narrow: NARROW.matches,
      drawer: null,
      taskTemplates: [],
      tests: {},
    }),
    {
      name: 'web-genai',
      version: 3,
      partialize: ({ showParams, showSidebar, folded, toolsEnabled, overview, searchFirst, shareProfile, shareWithCloud, skipCloudFileConfirm, effort, boardEffort, agentEffort, sidebarWidth, paramsWidth, artifactWidth, panelSide, fileView, notebookPanels, theme, textSize, providerId, model, legacy, profile, style, intelligentUi, taskTemplates, notify, notifySound, showPet }) =>
        ({ showParams, showSidebar, folded, toolsEnabled, overview, searchFirst, shareProfile, shareWithCloud, skipCloudFileConfirm, effort, boardEffort, agentEffort, sidebarWidth, paramsWidth, artifactWidth, panelSide, fileView, notebookPanels, theme, textSize, providerId, model, legacy, profile, style, intelligentUi, taskTemplates, notify, notifySound, showPet }),
      // v0 kept one global system prompt + params here; keep them aside until useLegacySettings() moves them to the server.
      // Before v2 a light/dark choice was stored as `dark`. Before v3 Personalization had its own custom instructions:
      // they join the default system prompt too.
      migrate: (old, version) => {
        const { systemPrompt = '', params = {}, dark, ...rest } = old as Record<string, unknown> & { systemPrompt?: string; params?: Params; dark?: boolean };
        const { instructions = '', ...style } = (rest.style ?? {}) as Partial<Style> & { instructions?: string };
        const had = version === 0 && (systemPrompt.trim() || Object.keys(params).length);
        const moved = [had ? systemPrompt.trim() : '', instructions.trim()].filter(Boolean).join('\n\n');
        const theme = (rest.theme as Theme | undefined) ?? (dark === undefined ? 'system' : dark ? 'dark' : 'light');
        const legacy = had || moved ? { systemPrompt: moved, params: had ? params : {} } : (rest.legacy ?? null);
        return { ...rest, ...(rest.style ? { style } : {}), theme, legacy } as unknown as State;
      },
    },
  ),
);

export const set = useStore.setState;
export const get = useStore.getState;
set({ dark: resolveDark(get().theme) }); // localStorage is read synchronously, so the saved theme is already here

// Runs an action and shows its error as a toast instead of throwing.
export async function guard<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    showError((e as Error).message);
  }
}

export const showError = (message: string | Error) => void toast.error(message instanceof Error ? message.message : String(message));
export type DrawerId = 'sidebar' | 'info' | 'sources' | 'studio';
export const closeDrawer = () => set({ drawer: null });
const toggleDrawer = (d: DrawerId) => set((s) => ({ drawer: s.drawer === d ? null : d }));
export const toggleParams = () => (get().narrow ? toggleDrawer('info') : set((s) => ({ showParams: !s.showParams })));
export const saveProfile = (profile: Profile) => set({ profile });
export const setStyle = (patch: Partial<Style>) => set((s) => ({ style: { ...s.style, ...patch } }));
export const setIntelligentUi = (intelligentUi: boolean) => set({ intelligentUi });
export const setNotify = (notify: boolean) => set({ notify });
export const setNotifySound = (notifySound: boolean) => set({ notifySound });
export const setShowPet = (showPet: boolean) => set({ showPet });
export const toggleShowPet = () => set((s) => ({ showPet: !s.showPet }));
// a template of the same name is replaced
export const saveTaskTemplate = (name: string, text: string) => set((s) => ({ taskTemplates: [...s.taskTemplates.filter((t) => t.name !== name), { name, text }].sort((a, b) => a.name.localeCompare(b.name)) }));
export const dropTaskTemplate = (name: string) => set((s) => ({ taskTemplates: s.taskTemplates.filter((t) => t.name !== name) }));
export const toggleFold = (key: string) => set((s) => ({ folded: s.folded.includes(key) ? s.folded.filter((k) => k !== key) : [...s.folded, key] }));
export const sidebarVisible = (s: State) => (s.narrow ? s.drawer === 'sidebar' : s.artifactFocus ? s.sidebarPeek : s.showSidebar);
export const toggleSidebar = () =>
  get().narrow
    ? toggleDrawer('sidebar')
    : get().artifactFocus
      ? set((s) => ({ sidebarPeek: !s.sidebarPeek }))
      : set((s) => ({ showSidebar: !s.showSidebar }));
export const setSidebarWidth = (sidebarWidth: number) => set({ sidebarWidth });
export const setParamsWidth = (paramsWidth: number) => set({ paramsWidth });
export const setArtifactWidth = (artifactWidth: number) => set({ artifactWidth });
export const setPanelWide = (panelWide: boolean) => set({ panelWide });
export const setArtifactFull = (artifactFull: boolean) => set({ artifactFull });
export const setArtifactFocus = (artifactFocus: boolean) => set({ artifactFocus, sidebarPeek: false });
export const setPanelSide = (panelSide: 'left' | 'right') => set({ panelSide });
// fields added later come in with their default (an older saved fileView lacks them)
export const setFileView = (v: Partial<FileView>) => set((s) => ({ fileView: { ...FILE_VIEW, ...s.fileView, ...v } }));
export const setNotebookPanels = (patch: Partial<NotebookPanels>) => set((s) => ({ notebookPanels: { ...s.notebookPanels, ...patch } }));
export const toggleNotebookPanel = (side: 'left' | 'right') =>
  get().narrow ? toggleDrawer(side === 'left' ? 'sources' : 'studio') : set((s) => ({ notebookPanels: { ...s.notebookPanels, [side === 'left' ? 'showLeft' : 'showRight']: !s.notebookPanels[side === 'left' ? 'showLeft' : 'showRight'] } }));
export const setTheme = (theme: Theme) => set({ theme, dark: resolveDark(theme) });
OS_DARK.addEventListener('change', () => get().theme === 'system' && set({ dark: OS_DARK.matches }));
NARROW.addEventListener('change', () => set({ narrow: NARROW.matches, drawer: null }));
const applyTextSize = (pct: number) => void (document.documentElement.style.fontSize = `${pct}%`);
applyTextSize(get().textSize); // before the first render, so the page does not jump
export const setTextSize = (textSize: number) => {
  applyTextSize(textSize);
  set({ textSize });
};
// '': none picked; for a chat with Auto that is the decision model's pick (server models/decision.ts), else Medium
export const setEffort = (effort: Effort | '', agent: boolean) => set(agent ? { agentEffort: effort } : { effort });
export const setBoardEffort = (boardEffort: Effort) => set({ boardEffort });
export const toggleShareProfile = () => set((s) => ({ shareProfile: !s.shareProfile }));
export const setShareWithCloud = (shareWithCloud: boolean) => set({ shareWithCloud });
export const setSkipCloudFileConfirm = (skipCloudFileConfirm: boolean) => set({ skipCloudFileConfirm });
export const toggleTools = () => set((s) => ({ toolsEnabled: !s.toolsEnabled }));
export const toggleOverview = () => set((s) => ({ overview: !s.overview }));
export const toggleSearchFirst = () => set((s) => ({ searchFirst: !s.searchFirst }));
