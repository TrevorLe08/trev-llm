import { z } from 'zod';
import { getSetting, setSetting } from '../core/settings.ts';
import { QUOTA } from '../models/model-errors.ts';
import { get as fetchPage, searchResults } from '../agent/web.ts';
import { connect, getServer, listServers, resultText } from './mcp.ts';
import type { ToolResult } from './index.ts';

// Web search through several engines (plan N4). The model sees one web_search tool and picks the kind of search; the
// server picks the engine: the first in the person's order that is on, not out of quota, not refused and under its daily
// limit, and moves on to the next when one fails. Built in: DuckDuckGo's page (no key); the rest are tools of MCP
// servers the person added (Tavily, Exa, Brave…). An MCP tool in a list is left out of the tools the model calls itself
// (hide), so it cannot go around this. What each engine did lately is kept in memory and in the database.
export const SEARCH_KINDS = ['web', 'news', 'academic'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
const MAX_OUT = 12_000; // characters of one result, as web_fetch
const DDG = process.env.DDG_URL ?? 'https://html.duckduckgo.com/html/'; // tests point it at a page of their own

export const Engine = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ddg'), id: z.literal('ddg'), enabled: z.boolean().default(true), daily: z.number().int().min(1).max(100_000).nullable().default(null) }),
  z.object({
    type: z.literal('mcp'),
    id: z.string().min(1).max(200), // `${server}:${tool}`
    server: z.string().min(1).max(100),
    tool: z.string().min(1).max(100),
    param: z.string().trim().min(1).max(60), // the argument the query goes in
    enabled: z.boolean().default(true),
    daily: z.number().int().min(1).max(100_000).nullable().default(null),
    hide: z.boolean().default(true),
  }),
]);
export type Engine = z.infer<typeof Engine>;
const List = z.array(Engine).max(20).refine((l) => new Set(l.map((e) => e.id)).size === l.length, 'An engine is in this list twice');
export const SearchConfig = z.object({ web: List, news: List, academic: List });
export type SearchConfig = z.infer<typeof SearchConfig>;
const DEFAULT: SearchConfig = { web: [{ type: 'ddg', id: 'ddg', enabled: true, daily: null }], news: [], academic: [] };

// quota: out until `until` (tomorrow, or what Retry-After said); auth: its key was refused, skipped until the list is saved again
type State = { mark?: 'quota' | 'auth'; until?: number; why?: string; day?: string; count?: number };
let states: Record<string, State> | null = null;
const stateOf = (id: string) => ((states ??= JSON.parse(getSetting('search_state') ?? '{}') as Record<string, State>)[id] ??= {});
const keep = () => setSetting('search_state', JSON.stringify(states ?? {}));
const today = () => new Date().toLocaleDateString('en-CA'); // the local date, as the daily limits count
const tomorrow = () => new Date(new Date().setHours(24, 0, 0, 0)).getTime();
const used = (s: State) => (s.day === today() ? (s.count ?? 0) : 0);

export const searchConfig = (): SearchConfig => {
  const saved = SearchConfig.safeParse(JSON.parse(getSetting('search_engines') ?? 'null'));
  return saved.success ? saved.data : DEFAULT;
};
// Saved by the person: a refused key or a used-up plan is taken as fixed (tried again; the day's counts stay), and the
// MCP tools it names must exist.
export function saveSearchConfig(c: SearchConfig) {
  for (const e of Object.values(c).flat()) if (e.type === 'mcp' && !getServer(e.server)) throw Object.assign(new Error(`No MCP server ${e.server}`), { status: 400 });
  setSetting('search_engines', JSON.stringify(c));
  for (const e of Object.values(c).flat()) Object.assign(stateOf(e.id), { mark: undefined, until: undefined, why: undefined });
  keep();
}
// The MCP tools the model does not call itself: `${server}:${tool}`
export const hiddenSearchTools = () => new Set(Object.values(searchConfig()).flat().flatMap((e) => (e.type === 'mcp' && e.hide ? [e.id] : [])));
export const searchKinds = () => SEARCH_KINDS.filter((k) => searchConfig()[k].some((e) => e.enabled));

export function engineName(e: Engine) {
  if (e.type === 'ddg') return 'DuckDuckGo';
  return `${getServer(e.server)?.name ?? 'a removed MCP server'} / ${e.tool}`;
}

// For the settings page: each engine's state as a short line.
export function engineStatus(e: Engine) {
  const s = stateOf(e.id);
  if (s.mark === 'auth') return { level: 'bad' as const, label: 'Key refused', why: s.why };
  if (s.mark === 'quota' && (s.until ?? 0) > Date.now()) return { level: 'bad' as const, label: s.until! >= tomorrow() - 1000 ? 'Out until tomorrow' : `Out until ${new Date(s.until!).toLocaleTimeString()}`, why: s.why };
  const n = used(s);
  return { level: e.daily && n >= e.daily ? ('bad' as const) : ('ok' as const), label: e.daily ? `${n}/${e.daily} today` : `${n} today` };
}

class Fail extends Error {
  // passing: what it says is not about a key or a plan (DuckDuckGo's block page), so nothing is marked
  constructor(message: string, public status?: number, public retryAfter?: number, public passing = false) {
    super(message);
  }
}
const AUTH = /\b(401|403)\b|unauthori[sz]ed|forbidden|invalid.{0,20}(api.?key|token|credential)|api.?key.{0,20}(invalid|missing|required|wrong)/i;
// What a failure means for the engine: out of quota (skipped until tomorrow or Retry-After), refused (until the person
// fixes it), or passing (tried again next time).
function mark(e: Engine, err: Fail | Error) {
  const s = stateOf(e.id);
  const status = err instanceof Fail ? err.status : undefined;
  const msg = err.message.slice(0, 300);
  if (err instanceof Fail && err.passing) return `failed (${msg})`;
  if (status === 402 || status === 429 || QUOTA.test(msg)) {
    const after = err instanceof Fail ? err.retryAfter : undefined;
    Object.assign(s, { mark: 'quota', until: after ? Date.now() + after * 1000 : tomorrow(), why: msg });
    keep();
    return after ? `out of quota for ${after}s` : 'out of quota until tomorrow';
  }
  if (status === 401 || status === 403 || AUTH.test(msg)) {
    Object.assign(s, { mark: 'auth', until: undefined, why: msg });
    keep();
    return 'its key was refused';
  }
  return `failed (${msg.split('\n')[0].slice(0, 120)})`;
}

// One engine's answer as the model reads it, and how many results it has (an MCP tool's text is taken whole: 1 if any).
async function ask(e: Engine, query: string, signal: AbortSignal): Promise<{ text: string; count: number }> {
  if (e.type === 'ddg') {
    const { res, data } = await fetchPage(new URL(`${DDG}?q=${encodeURIComponent(query)}`), signal);
    // its 403 is a block of programs, not a key: only a 429 says to wait
    if (!res.ok) throw new Fail(`DuckDuckGo answered ${res.status}`, res.status === 429 ? 429 : undefined, Number(res.headers.get('retry-after')) || undefined, res.status !== 429);
    const found = searchResults(data.toString('utf8'));
    // its page with nothing to read: blocked (a check that it is a person) more often than a search with no results
    if (!found.length) throw new Fail('no results could be read from its page (blocked, or nothing found)', undefined, undefined, true);
    return { text: found.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`).join('\n'), count: found.length };
  }
  const row = getServer(e.server);
  if (!row?.enabled) throw new Fail('its MCP server is off or removed');
  const { client } = await connect(row);
  const r = await client.callTool({ name: e.tool, arguments: { [e.param]: query } }, undefined, { signal, timeout: 60_000 });
  const text = (resultText(r.content) || (r.structuredContent ? JSON.stringify(r.structuredContent) : '')).trim();
  if (r.isError) throw new Fail(text || 'the tool answered with an error');
  return { text: text.length > MAX_OUT ? `${text.slice(0, MAX_OUT)}\n…[cut]` : text, count: text ? 1 : 0 };
}

export async function webSearch(query: string, kind: SearchKind, signal: AbortSignal): Promise<ToolResult> {
  const list = searchConfig()[kind].filter((e) => e.enabled);
  if (!list.length) return { ok: false, text: `No search engine is on for ${kind} search: the user can add one in Tools → Web search.` };
  const notes: string[] = []; // why each engine before the one that answered did not
  let empty = 0;
  for (const e of list) {
    const name = engineName(e);
    const s = stateOf(e.id);
    if (s.mark === 'auth') {
      notes.push(`${name}: its key was refused`);
      continue;
    }
    if (s.mark === 'quota' && (s.until ?? 0) > Date.now()) {
      notes.push(`${name}: out of quota until ${new Date(s.until!).toLocaleString()}`);
      continue;
    }
    if (e.daily && used(s) >= e.daily) {
      notes.push(`${name}: its daily limit of ${e.daily} is used`);
      continue;
    }
    Object.assign(s, { day: today(), count: used(s) + 1 }, s.mark === 'quota' ? { mark: undefined, until: undefined, why: undefined } : {});
    keep();
    try {
      const out = await ask(e, query, signal);
      if (!out.count) {
        notes.push(`${name}: nothing found`);
        if (++empty >= 2) break; // tried one more: the next ones would likely find nothing too, at a cost
        continue;
      }
      return { ok: true, text: `Searched with ${name}${notes.length ? ` (${notes.join('; ')})` : ''}.\n\n${out.text}` };
    } catch (err) {
      if (signal.aborted) throw err;
      notes.push(`${name}: ${mark(e, err as Error)}`);
    }
  }
  return { ok: false, text: `The search gave nothing for "${query}". ${notes.join('; ')}.` };
}

// The MCP tools that could be search engines, for the settings page: every tool of each server that is on, search-like
// names first, with the argument the query would go in guessed from its input schema.
const QUERY_PARAMS = ['query', 'q', 'search_query', 'searchQuery', 'search_term', 'text', 'prompt'];
export async function searchCandidates() {
  const out: { server: string; serverName: string; tool: string; description: string; param: string }[] = [];
  await Promise.all(
    listServers()
      .filter((r) => r.enabled)
      .map(async (r) => {
        try {
          const { tools } = await connect(r);
          for (const t of tools) {
            const props = Object.keys((t.inputSchema?.properties as Record<string, unknown> | undefined) ?? {});
            const param = QUERY_PARAMS.find((p) => props.includes(p)) ?? (t.inputSchema?.required as string[] | undefined)?.[0] ?? props[0] ?? 'query';
            out.push({ server: r.id, serverName: r.name, tool: t.name, description: (t.description ?? '').slice(0, 200), param });
          }
        } catch {
          // not connected: its tools are not offered
        }
      }),
  );
  const searchy = (c: (typeof out)[number]) => (/search|find|query|lookup/i.test(`${c.tool} ${c.description}`) ? 0 : 1);
  return out.sort((a, b) => searchy(a) - searchy(b) || a.serverName.localeCompare(b.serverName));
}
