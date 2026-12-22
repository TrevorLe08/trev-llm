import { z } from 'zod';
import { getSetting, setSetting } from '../core/settings.ts';
import { QUOTA } from '../models/model-errors.ts';
import { get as fetchPage, searchResults } from '../agent/web.ts';
import { connect, getServer, listServers, resultText } from './mcp.ts';
import type { ToolResult } from './index.ts';
import { ACADEMIC, ACADEMIC_NAME, ADAPTERS, NEEDS, ON_FIRST, byline, merge, pirate, spacer, type AcademicId, type Paper } from './academic.ts';

// Web search through several engines (plan N4). The model sees one web_search tool and picks the kind of search; the
// server picks the engine: the first in the person's order that is on, not out of quota, not refused and under its daily
// limit, and moves on to the next when one fails. Built in: DuckDuckGo's page (no key); the rest are tools of MCP
// servers the person added (Tavily, Exa, Brave…). An MCP tool in a list is left out of the tools the model calls itself
// (hide), so it cannot go around this. What each engine did lately is kept in memory and in the database.
export const SEARCH_KINDS = ['web', 'news', 'academic'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];
const MAX_OUT = 12_000; // characters of one result, as web_fetch
const DDG = process.env.DDG_URL ?? 'https://html.duckduckgo.com/html/'; // tests point it at a page of their own
// DuckDuckGo turns a program away after a few searches at once: one at a time, 1.5 s apart, and left alone for 10
// minutes once it does. shortcut: the gap and the wait are guesses from 12/2026; lengthen them if it still blocks
const ddgTurn = spacer(Number(process.env.DDG_GAP_MS ?? 1500));
const DDG_BLOCK_S = 600;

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
  // a built-in academic engine (plan N6, tools/academic.ts)
  z.object({ type: z.literal('academic'), id: z.enum(ACADEMIC), enabled: z.boolean().default(true), daily: z.number().int().min(1).max(100_000).nullable().default(null) }),
]);
export type Engine = z.infer<typeof Engine>;
const List = z.array(Engine).max(20).refine((l) => new Set(l.map((e) => e.id)).size === l.length, 'An engine is in this list twice');
export const SearchConfig = z.object({ web: List, news: List, academic: List });
export type SearchConfig = z.infer<typeof SearchConfig>;
const BUILT_IN = ACADEMIC.map((id) => ({ type: 'academic' as const, id, enabled: ON_FIRST[id], daily: null }));
const DEFAULT: SearchConfig = { web: [{ type: 'ddg', id: 'ddg', enabled: true, daily: null }], news: [], academic: BUILT_IN };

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
  if (!saved.success) return DEFAULT;
  // a list saved before an engine was built in gets it at the end
  const academic = saved.data.academic;
  return { ...saved.data, academic: [...academic, ...BUILT_IN.filter((b) => !academic.some((e) => e.id === b.id))] };
};
// What the academic engines need from the person, kept apart from the list (the client only learns whether a key is set):
// keys (Semantic Scholar's is optional, OpenAlex's required) and the email Crossref and Unpaywall are asked with.
export const academicKeys = () => JSON.parse(getSetting('search_keys') ?? '{}') as Partial<Record<AcademicId, string>>;
export const academicEmail = () => getSetting('academic_email') ?? '';
export function saveAcademic(b: { email?: string; key?: { id: AcademicId; value: string } }) {
  if (b.email !== undefined) setSetting('academic_email', b.email || null);
  if (b.key) setSetting('search_keys', JSON.stringify({ ...academicKeys(), [b.key.id]: b.key.value || undefined }));
  // a new key or email may be what a refused engine was missing
  for (const id of ACADEMIC) Object.assign(stateOf(id), { mark: undefined, until: undefined, why: undefined });
  keep();
}
// what an engine still needs before it is asked, as the settings page and the router say it
export function missing(e: Engine) {
  if (e.type !== 'academic') return null;
  const need = NEEDS[e.id];
  if (need === 'key' && !academicKeys()[e.id]) return 'needs an API key';
  if (need === 'email' && !academicEmail()) return 'needs your email';
  return null;
}
// Saved by the person: a refused key or a used-up plan is taken as fixed (tried again; the day's counts stay), and the
// MCP tools it names must exist.
export function saveSearchConfig(c: SearchConfig) {
  for (const e of Object.values(c).flat()) if (e.type === 'mcp' && !getServer(e.server)) throw Object.assign(new Error(`No MCP server ${e.server}`), { status: 400 });
  if ([...c.web, ...c.news].some((e) => e.type === 'academic')) throw Object.assign(new Error('An academic engine goes in the academic list'), { status: 400 });
  setSetting('search_engines', JSON.stringify(c));
  for (const e of Object.values(c).flat()) Object.assign(stateOf(e.id), { mark: undefined, until: undefined, why: undefined });
  keep();
}
// The MCP tools the model does not call itself: `${server}:${tool}`
export const hiddenSearchTools = () => new Set(Object.values(searchConfig()).flat().flatMap((e) => (e.type === 'mcp' && e.hide ? [e.id] : [])));
export const searchKinds = () => SEARCH_KINDS.filter((k) => searchConfig()[k].some((e) => e.enabled));

export function engineName(e: Engine) {
  if (e.type === 'ddg') return 'DuckDuckGo';
  if (e.type === 'academic') return ACADEMIC_NAME[e.id];
  return `${getServer(e.server)?.name ?? 'a removed MCP server'} / ${e.tool}`;
}

// For the settings page: each engine's state as a short line.
export function engineStatus(e: Engine) {
  const s = stateOf(e.id);
  const need = missing(e);
  if (need) return { level: 'off' as const, label: need[0].toUpperCase() + need.slice(1) };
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
  const status = (err as Fail).status; // a Fail, or academic.ts's ApiError
  const msg = err.message.slice(0, 300);
  if (err instanceof Fail && err.passing) return `failed (${msg})`;
  if (status === 402 || status === 429 || QUOTA.test(msg)) {
    const after = (err as Fail).retryAfter;
    Object.assign(s, { mark: 'quota', until: after ? Date.now() + after * 1000 : tomorrow(), why: msg });
    keep();
    return after ? `out of quota for ${after >= 120 ? `${Math.round(after / 60)} minutes` : `${after}s`}` : 'out of quota until tomorrow';
  }
  if (status === 401 || status === 403 || AUTH.test(msg)) {
    Object.assign(s, { mark: 'auth', until: undefined, why: msg });
    keep();
    return 'its key was refused';
  }
  return `failed (${msg.split('\n')[0].slice(0, 120)})`;
}

export const MAX_SEARCH_CONTENT = 20_000; // what an import takes (routes/notebooks.ts WebPick)
export const MIN_SEARCH_CONTENT = 400;
export type Found = { title: string; url: string; snippet: string; content?: string; paper?: Paper };
const MAX_LINKS = 10;

function cleanContent(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// The pages an MCP search tool's text names: its JSON's objects with a url (or link, href), else Markdown links and
// addresses on their own, the line above taken as the title ("Title: …" / "URL: …" / "Content: …" as many tools write).
// shortcut: guesses from the shapes search tools commonly answer in; a tool with another shape gives no links (the agent still reads its text)
export function linksIn(text: string): Found[] {
  const out = new Map<string, Found>();
  const label = (v: unknown) => String(v ?? '').replace(/^[\s#>*\d.)-]*(?:(?:title|url|content|snippet|description|summary)\s*:\s*)?/i, '').replace(/\s+/g, ' ').trim();
  const add = (url: unknown, title: unknown, snippet: unknown, rawContent?: unknown) => {
    if (typeof url !== 'string' || !/^https?:\/\/\S+$/i.test(url) || out.has(url)) return;
    let host: string;
    try {
      host = new URL(url).hostname;
    } catch {
      return;
    }
    const t = label(title);
    const cleaned = cleanContent(rawContent);
    out.set(url, {
      url,
      title: (t && !/https?:\/\//i.test(t) ? t : host).slice(0, 300),
      snippet: label(snippet).slice(0, 500),
      ...(cleaned.length >= MIN_SEARCH_CONTENT && { content: cleaned.slice(0, MAX_SEARCH_CONTENT) }),
    });
  };
  try {
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) return v.forEach(walk);
      if (!v || typeof v !== 'object') return;
      const o = v as Record<string, unknown>;
      const url = o.url ?? o.link ?? o.href;
      if (typeof url === 'string') {
        const rawBody = o.raw_content ?? o.content ?? o.text ?? o.full_text ?? o.markdown ?? o.body;
        add(url, o.title ?? o.name, o.snippet ?? o.description ?? o.summary ?? rawBody, rawBody);
      } else Object.values(o).forEach(walk);
    };
    walk(JSON.parse(text));
  } catch {
    // Tavily's and Exa's blocks: "Title: …", "URL: …", then the page's text, whose own links and lines are not results
    const blocks = [...text.matchAll(/^(?:[ \t]*Title:[ \t]*(.*)\r?\n(?:[ \t]*ID:.*\r?\n)?|[ \t]*ID:.*\r?\n)[ \t]*URL:[ \t]*(\S+).*$/gim)];
    if (blocks.length) {
      blocks.forEach((m, i) => {
        const body = text
          .slice(m.index + m[0].length, blocks[i + 1]?.index)
          .replace(/^(?:\s*(?:Published(?: Date)?|Author|Score):.*)+/i, '')
          .replace(/\n(?:Favicon:.*|-{3,})\s*$/i, '')
          .trim();
        const [short, raw] = body.split(/^[ \t]*Raw Content:[ \t]*/im);
        const said = short.replace(/^(?:Content|Text|Highlights|Description|Snippet|Summary):\s*/i, '');
        add(m[2].replace(/[.,;]+$/, ''), m[1] === 'N/A' ? '' : m[1], said, raw?.trim() || said);
      });
      return [...out.values()].slice(0, MAX_LINKS);
    }
    const lines = text.split('\n');
    const bodyAfter = (from: number) => {
      const block: string[] = [];
      for (let j = from + 1; j < lines.length && j <= from + 40; j++) {
        if (/https?:\/\/|^\s*(?:title|url)\s*:/i.test(lines[j])) break;
        block.push(lines[j]);
      }
      if (!block.length) return undefined;
      block[0] = block[0].replace(/^\s*(?:content|text|description|snippet|summary)\s*:\s*/i, '');
      return block.join('\n');
    };
    lines.forEach((line, i) => {
      for (const m of line.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) add(m[2], m[1], lines[i + 1], bodyAfter(i));
      for (const m of line.matchAll(/https?:\/\/[^\s)<>"'\]]+/g)) add(m[0].replace(/[.,;]+$/, ''), lines[i - 1], lines[i + 1], bodyAfter(i));
    });
  }
  return [...out.values()].slice(0, MAX_LINKS);
}

// One engine's answer as the model reads it, how many results it has (an MCP tool's text is taken whole: 1 if any),
// and the pages it names.
async function ask(e: Engine, query: string, signal: AbortSignal, links: boolean): Promise<{ text: string; count: number; items: Found[]; papers?: Paper[] }> {
  if (e.type === 'academic') {
    const papers = await ADAPTERS[e.id](query, signal, e.id === 'crossref' ? academicEmail() : academicKeys()[e.id]);
    return { text: '', count: papers.length, items: [], papers };
  }
  if (e.type === 'ddg') {
    const { res, data } = await ddgTurn(() => fetchPage(new URL(`${DDG}?q=${encodeURIComponent(query)}`), signal));
    // its "anomaly" page (202): it turns this computer away for a while, after many searches at once; asking again keeps it so
    if (res.status === 202 || /anomaly-modal/.test(data.toString('utf8', 0, 20_000)))
      throw new Fail('DuckDuckGo is turning searches from this computer away for now (too many in a short time)', 429, DDG_BLOCK_S);
    // its 403 is a block of programs, not a key: only a 429 says to wait
    if (!res.ok) throw new Fail(`DuckDuckGo answered ${res.status}`, res.status === 429 ? 429 : undefined, Number(res.headers.get('retry-after')) || undefined, res.status !== 429);
    const found = searchResults(data.toString('utf8'));
    // its page with nothing to read: blocked (a check that it is a person) more often than a search with no results
    if (!found.length) throw new Fail('no results could be read from its page (blocked, or nothing found)', undefined, undefined, true);
    return { text: found.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`).join('\n'), count: found.length, items: found };
  }
  const row = getServer(e.server);
  if (!row?.enabled) throw new Fail('its MCP server is off or removed');
  const { client, tools } = await connect(row);
  // a notebook's search reads the pages it finds: Tavily gives their whole text when asked, which the model's own search
  // does without (it would fill its context)
  const whole = links && !!(tools.find((t) => t.name === e.tool)?.inputSchema?.properties as Record<string, unknown> | undefined)?.include_raw_content;
  const r = await client.callTool({ name: e.tool, arguments: { [e.param]: query, ...(whole && { include_raw_content: true }) } }, undefined, { signal, timeout: 60_000 });
  const text = (resultText(r.content) || (r.structuredContent ? JSON.stringify(r.structuredContent) : '')).trim();
  if (r.isError) throw new Fail(text || 'the tool answered with an error');
  return { text: text.length > MAX_OUT ? `${text.slice(0, MAX_OUT)}\n…[cut]` : text, count: text ? 1 : 0, items: linksIn(text).filter((f) => !pirate(f.url)) };
}

// The model's web_search: the first engine's answer as text.
export async function webSearch(query: string, kind: SearchKind, signal: AbortSignal): Promise<ToolResult> {
  const r = await route(query, kind, signal, false);
  if (!r.ok) return { ok: false, text: r.why };
  return { ok: true, text: `Searched with ${r.engine}${r.notes.length ? ` (${r.notes.join('; ')})` : ''}.\n\n${r.text}` };
}
// A notebook's web search (plans N5, N7): the pages of the first engine that names some, without a model.
export async function searchLinks(query: string, kind: SearchKind, signal: AbortSignal) {
  const r = await route(query, kind, signal, true);
  return r.ok ? { engine: r.engine, notes: r.notes, items: r.items } : { engine: null, notes: [r.why], items: [] };
}

type Routed = { ok: true; engine: string; notes: string[]; text: string; items: Found[] } | { ok: false; why: string };
// The papers of the academic engines as one answer: for the model a numbered list, for a notebook each paper a link.
function papersFound(engines: string[], notes: string[], lists: Paper[][]): Routed {
  const papers = merge(lists).slice(0, 15);
  const items = papers.map((p) => ({ title: p.title, url: p.url, snippet: [byline(p), p.abstract.slice(0, 300)].filter(Boolean).join(' — '), paper: p }));
  const text = papers
    .map((p, i) => [`${i + 1}. ${p.title}`, byline(p), p.url, p.pdfUrl && `PDF: ${p.pdfUrl}`, p.doi && `DOI: ${p.doi}`, p.abstract && p.abstract.slice(0, 600)].filter(Boolean).join('\n   '))
    .join('\n');
  return { ok: true, engine: engines.join(' + '), notes, text, items };
}
// links: an answer that names no page counts as nothing found. The academic engines built in are all asked, in order, and
// their papers merged (one paper once); another engine answers alone, as for the other kinds, and is not asked once
// papers are found.
async function route(query: string, kind: SearchKind, signal: AbortSignal, links: boolean): Promise<Routed> {
  const list = searchConfig()[kind].filter((e) => e.enabled);
  if (!list.length) return { ok: false, why: `No search engine is on for ${kind} search: the user can add one in Tools → Web search.` };
  const notes: string[] = []; // why each engine before the one that answered did not
  const found: Paper[][] = [];
  const answered: string[] = [];
  let empty = 0;
  for (const e of list) {
    const name = engineName(e);
    const s = stateOf(e.id);
    if (found.length && e.type !== 'academic') continue;
    const need = missing(e);
    if (need) {
      notes.push(`${name}: ${need}`);
      continue;
    }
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
      const out = await ask(e, query, signal, links);
      if (out.papers) {
        if (out.papers.length) found.push(out.papers), answered.push(name);
        else notes.push(`${name}: nothing found`);
        continue;
      }
      if (!(links ? out.items.length : out.count)) {
        notes.push(`${name}: ${out.count ? 'no page addresses could be read from its answer' : 'nothing found'}`);
        if (++empty >= 2) break; // tried one more: the next ones would likely find nothing too, at a cost
        continue;
      }
      return { ok: true, engine: name, notes, text: out.text, items: out.items };
    } catch (err) {
      if (signal.aborted) throw err;
      notes.push(`${name}: ${mark(e, err as Error)}`);
    }
  }
  if (found.length) return papersFound(answered, notes, found);
  return { ok: false, why: `The search gave nothing for "${query}". ${notes.join('; ')}.` };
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
