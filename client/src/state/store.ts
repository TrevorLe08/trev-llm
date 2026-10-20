import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { toast } from 'sonner';
import type { Effort, Params, Round } from '@/types.ts';

// UI state and the live stream only; anything that comes from the server is a query (see queries.ts).
interface Streaming {
  conversationId: string;
  id: string; // assistant message being written
  reasoning: string;
  rounds: Round[]; // text + tool calls per model turn; a reply without tools has one round
  model?: string; // the model Auto picked for this reply
  startedAt: number;
  phase?: { label: string; key?: string; at: number }; // what it waits on before tokens flow (loading model, upstream…)
}

interface State {
  showParams: boolean;
  showSidebar: boolean;
  toolsEnabled: boolean;
  shareProfile: boolean; // send profile name + bio to the model
  effort: Effort | ''; // reasoning picked in the chat box; '' = the model's settings
  sidebarWidth: number;
  paramsWidth: number;
  theme: Theme;
  dark: boolean; // what is shown: the theme, or the OS setting for 'system'
  providerId: string;
  model: string;
  // Prompt/params saved in this browser before they moved to per-model settings on the server; uploaded once, then cleared.
  legacy: { systemPrompt: string; params: Params } | null;
  profile: Profile;
  streaming: Streaming | null;
  tests: Record<string, TestResult>; // key: `${providerId}:${model}`, kept for this session only
}

// Kept in this browser only; avatar is a small data URL.
export interface Profile {
  name: string;
  avatar: string;
  email: string;
  bio: string;
}

export type TestResult = { status: 'busy' } | { status: 'ok'; ms: number; reply: string } | { status: 'error'; ms: number; error: string };

export type Theme = 'light' | 'dark' | 'system';
const OS_DARK = matchMedia('(prefers-color-scheme: dark)');
const resolveDark = (t: Theme) => (t === 'system' ? OS_DARK.matches : t === 'dark');

export const useStore = create<State>()(
  persist(
    (): State => ({
      showParams: true,
      showSidebar: true,
      toolsEnabled: true,
      shareProfile: true,
      effort: '',
      sidebarWidth: 256,
      paramsWidth: 320,
      theme: 'system',
      dark: OS_DARK.matches,
      providerId: 'lmstudio',
      model: '',
      legacy: null,
      profile: { name: '', avatar: '', email: '', bio: '' },
      streaming: null,
      tests: {},
    }),
    {
      name: 'web-genai',
      version: 2,
      partialize: ({ showParams, showSidebar, toolsEnabled, shareProfile, effort, sidebarWidth, paramsWidth, theme, providerId, model, legacy, profile }) =>
        ({ showParams, showSidebar, toolsEnabled, shareProfile, effort, sidebarWidth, paramsWidth, theme, providerId, model, legacy, profile }),
      // v0 kept one global system prompt + params here; keep them aside until useLegacySettings() moves them to the server.
      // Before v2 a light/dark choice was stored as `dark`.
      migrate: (old, version) => {
        const { systemPrompt = '', params = {}, dark, ...rest } = old as Record<string, unknown> & { systemPrompt?: string; params?: Params; dark?: boolean };
        const had = version === 0 && (systemPrompt.trim() || Object.keys(params).length);
        const theme = (rest.theme as Theme | undefined) ?? (dark === undefined ? 'system' : dark ? 'dark' : 'light');
        return { ...rest, theme, legacy: had ? { systemPrompt, params } : (rest.legacy ?? null) } as unknown as State;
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

export const showError = (message: string) => void toast.error(message);
export const toggleParams = () => set((s) => ({ showParams: !s.showParams }));
export const saveProfile = (profile: Profile) => set({ profile });
export const toggleSidebar = () => set((s) => ({ showSidebar: !s.showSidebar }));
export const setSidebarWidth = (sidebarWidth: number) => set({ sidebarWidth });
export const setParamsWidth = (paramsWidth: number) => set({ paramsWidth });
export const setTheme = (theme: Theme) => set({ theme, dark: resolveDark(theme) });
OS_DARK.addEventListener('change', () => get().theme === 'system' && set({ dark: OS_DARK.matches }));
export const setEffort = (effort: Effort | '') => set({ effort });
export const toggleShareProfile = () => set((s) => ({ shareProfile: !s.shareProfile }));
export const toggleTools = () => set((s) => ({ toolsEnabled: !s.toolsEnabled }));
