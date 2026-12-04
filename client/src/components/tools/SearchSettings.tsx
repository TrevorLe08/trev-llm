import { useState } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Globe, GraduationCap, Newspaper, Plus, Trash2, type LucideIcon } from 'lucide-react';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { guard } from '@/state/store.ts';
import { cn } from '@/lib/utils';
import { searchPicks, type Candidate } from '@/lib/search-picks.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/loaders/Spinner.tsx';

// Web search engines (server tools/search.ts): per kind of search, the engines an agent's web_search tries in this order,
// moving on when one is out of credit, refused or failing.
type Kind = 'web' | 'news' | 'academic';
type AcademicId = 'semanticscholar' | 'arxiv' | 'openalex' | 'crossref' | 'pubmed';
type Engine = ({ type: 'ddg'; id: 'ddg' } | { type: 'mcp'; id: string; server: string; tool: string; param: string; hide: boolean } | { type: 'academic'; id: AcademicId }) & {
  enabled: boolean;
  daily: number | null;
  name: string;
  status: { level: 'ok' | 'bad' | 'off'; label: string; why?: string };
};
type Academic = { email: string; keys: Record<AcademicId, boolean> };
type View = { engines: Record<Kind, Engine[]>; academic: Academic };
const ICON: Record<Kind, LucideIcon> = { web: Globe, news: Newspaper, academic: GraduationCap };
const KINDS: [Kind, string, string][] = [
  ['web', 'Web', 'Any page. The default.'],
  ['news', 'News', 'Recent articles: offered to the model once an engine is here.'],
  ['academic', 'Academic', 'Papers. The built-in ones that are on are all asked and their papers merged, each paper once.'],
];
// the built-in academic engines (server tools/academic.ts): what each is, and whether it takes a key
const ABOUT: Record<AcademicId, { about: string; key?: 'optional' | 'required' }> = {
  semanticscholar: { about: 'Papers of every field, with an open PDF when there is one. Works without a key; a free key gives more calls.', key: 'optional' },
  arxiv: { about: 'Preprints in physics, maths, computer science…, always with a PDF. No key; asked at most once every 3 seconds.' },
  openalex: { about: 'A large index of papers. Needs its free API key (since 02/2026).', key: 'required' },
  crossref: { about: 'The DOIs of publishers. Asked only with your email, below.' },
  pubmed: { about: 'Medicine and biology. Turn it on for a notebook on drugs or health.' },
};
const searchQuery = queryOptions({ queryKey: ['search-engines'], queryFn: () => api<View>('/search') });
// slow: connects to each MCP server, so it loads on its own and the engines show at once
const liveQuery = queryOptions({ queryKey: ['search-engines', 'live'], queryFn: () => api<{ candidates: Candidate[]; budget: string | null }>('/search/live') });
// what is saved: the server adds each engine's name and status
const bare = ({ name: _n, status: _s, ...e }: Engine) => e;

// An engine's key: never shown again once saved (the server only says one is set), replaced or removed.
function KeyField({ id, set, required, onSave }: { id: AcademicId; set: boolean; required: boolean; onSave: (value: string) => void }) {
  const [text, setText] = useState('');
  if (set)
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        Key saved
        <Button variant="ghost" size="sm" onClick={() => onSave('')} aria-label={`Remove the ${id} key`}>
          Remove
        </Button>
      </span>
    );
  const save = () => text.trim() && onSave(text.trim());
  return (
    <span className="flex items-center gap-1.5">
      <Input type="password" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} placeholder={required ? 'API key' : 'API key (optional)'} className="h-8 w-44 text-xs" aria-label={`${id} API key`} autoComplete="off" />
      <Button variant="outline" size="sm" disabled={!text.trim()} onClick={save}>
        Save
      </Button>
    </span>
  );
}

function EmailField({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value);
  const save = () => text.trim() !== value && onSave(text.trim());
  return <Input type="email" value={text} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} placeholder="Not given" className="h-8 w-64 text-xs" aria-label="Email for Crossref and Unpaywall" />;
}

function DailyLimit({ value, onSave }: { value: number | null; onSave: (v: number | null) => void }) {
  const [text, setText] = useState(value ? String(value) : '');
  const save = () => {
    const n = Math.floor(Number(text));
    const v = text.trim() && n >= 1 ? n : null;
    if (v !== value) onSave(v);
    setText(v ? String(v) : '');
  };
  return <Input value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, ''))} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} placeholder="No limit" inputMode="numeric" className="h-8 w-24 text-xs" aria-label="Calls a day" />;
}

export function SearchSettings() {
  const { data, isLoading } = useQuery(searchQuery);
  const { data: live } = useQuery(liveQuery);
  const candidates = live?.candidates ?? [];
  const [adding, setAdding] = useState<Record<Kind, string>>({ web: '', news: '', academic: '' });
  if (isLoading || !data)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-4" /> Loading…
      </p>
    );
  const save = async (kind: Kind, list: Engine[]) => {
    const body = { ...Object.fromEntries(Object.entries(data.engines).map(([k, l]) => [k, l.map(bare)])), [kind]: list.map(bare) };
    const v = await guard(() => api<View>('/search', 'PUT', body));
    if (v) queryClient.setQueryData(searchQuery.queryKey, v);
  };
  const academic = async (body: { email?: string; key?: { id: AcademicId; value: string } }) => {
    const v = await guard(() => api<View>('/search/academic', 'PUT', body));
    if (v) queryClient.setQueryData(searchQuery.queryKey, v);
  };
  const change = (kind: Kind, i: number, patch: Partial<Engine>) => void save(kind, data.engines[kind].map((e, k) => (k === i ? ({ ...e, ...patch } as Engine) : e)));
  const move = (kind: Kind, i: number, by: number) => {
    const list = [...data.engines[kind]];
    [list[i], list[i + by]] = [list[i + by], list[i]];
    void save(kind, list);
  };
  // a new MCP engine goes before DuckDuckGo (keyed engines first, the free one last), else at the end
  const add = (kind: Kind) => {
    const c = candidates.find((x) => `${x.server}:${x.tool}` === adding[kind]);
    if (!c) return;
    const list = [...data.engines[kind]];
    const ddg = list.findIndex((e) => e.type === 'ddg');
    const e = { type: 'mcp', id: `${c.server}:${c.tool}`, server: c.server, tool: c.tool, param: c.param, hide: true, enabled: true, daily: null, name: '', status: { level: 'ok', label: '' } } as Engine;
    list.splice(ddg < 0 ? list.length : ddg, 0, e);
    setAdding({ ...adding, [kind]: '' });
    void save(kind, list);
  };

  return (
    <section className="space-y-4">
      <p className="text-sm text-muted-foreground">
        An agent run with web access gets one <code className="rounded bg-muted px-1 text-xs">web_search</code> tool. It tries these engines in order and moves on when one is out of credit, its key is refused, it fails or it reaches its daily limit, and it says which one answered. Add a search tool of an MCP server (Tavily, Exa, Brave…) from the MCP tab first.
      </p>
      {KINDS.map(([kind, label, about]) => {
        const list = data.engines[kind];
        const Icon = ICON[kind];
        const free = searchPicks(candidates, new Set(list.map((e) => e.id)), kind === 'academic');
        return (
          <div key={kind} className="rounded-xl border bg-card shadow-xs">
            <div className="flex items-center gap-2 border-b px-4 py-3">
              <Icon className="size-4 text-muted-foreground" />
              <p className="font-medium">{label}</p>
              <p className="text-xs text-muted-foreground">{about}</p>
            </div>
            {list.length ? (
              <ol className="divide-y">
                {list.map((e, i) => (
                  <li key={e.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5', !e.enabled && 'opacity-60')}>
                    <span className="w-5 text-right text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                    <div className="flex flex-col">
                      <Button variant="ghost" size="icon-xs" className="h-4" disabled={i === 0} aria-label={`Move ${e.name} up`} onClick={() => move(kind, i, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button variant="ghost" size="icon-xs" className="h-4" disabled={i === list.length - 1} aria-label={`Move ${e.name} down`} onClick={() => move(kind, i, 1)}>
                        <ArrowDown />
                      </Button>
                    </div>
                    <div className="min-w-40 flex-1">
                      <p className="text-sm font-medium">{e.name}</p>
                      <p className="text-xs text-muted-foreground">{e.type === 'ddg' ? 'Free, no key. Often turns programs away: best kept last.' : e.type === 'academic' ? ABOUT[e.id].about : `Query goes in "${e.param}"`}</p>
                      {e.id === 'openalex' && live?.budget && <p className="text-xs text-muted-foreground">Left today, as OpenAlex says: {live.budget}</p>}
                    </div>
                    {e.type === 'academic' && ABOUT[e.id].key && <KeyField key={String(data.academic.keys[e.id])} id={e.id} set={data.academic.keys[e.id]} required={ABOUT[e.id].key === 'required'} onSave={(value) => void academic({ key: { id: e.id as AcademicId, value } })} />}
                    <span title={e.status.why} className={cn('rounded-full px-2 py-0.5 text-xs tabular-nums', e.status.level === 'bad' ? 'bg-destructive/10 text-destructive' : e.status.level === 'off' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400' : 'bg-muted text-muted-foreground')}>
                      {e.status.label}
                    </span>
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      Daily limit <DailyLimit key={`${e.id}:${e.daily}`} value={e.daily} onSave={(daily) => change(kind, i, { daily })} />
                    </label>
                    {e.type === 'mcp' && (
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground" title="On: the model searches only through web_search, so this tool is not called around the order and limits">
                        <Switch checked={e.hide} onCheckedChange={(hide) => change(kind, i, { hide } as Partial<Engine>)} aria-label={`Hide ${e.name} from direct calls`} /> Hide from direct calls
                      </label>
                    )}
                    <Switch checked={e.enabled} onCheckedChange={(enabled) => change(kind, i, { enabled })} aria-label={`Use ${e.name}`} />
                    {e.type === 'mcp' && (
                      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${e.name}`} onClick={() => void save(kind, list.filter((_, k) => k !== i))}>
                        <Trash2 />
                      </Button>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="px-4 py-3 text-sm text-muted-foreground">No engine: the model is not offered this kind of search.</p>
            )}
            {kind === 'academic' && (
              <div className="space-y-1.5 border-t px-4 py-2.5">
                <label className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  Your email, for Crossref and for finding open PDFs by DOI (Unpaywall) <EmailField key={data.academic.email} value={data.academic.email} onSave={(email) => void academic({ email })} />
                </label>
                <p className="text-xs text-muted-foreground">
                  What you search for is sent to the engines that are on; the email only if you give it (none by default). Papers are only read from their publisher or an open archive, never from sites that share them without leave.
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 border-t px-4 py-2.5">
              <Select value={adding[kind]} onValueChange={(v) => setAdding({ ...adding, [kind]: v })} disabled={!free.length}>
                <SelectTrigger className="h-8 w-96 max-w-full text-xs" aria-label={`MCP tool to add to ${label}`}>
                  <SelectValue placeholder={!live ? 'Connecting to MCP servers…' : free.length ? 'Add a search engine from an MCP server…' : candidates.length ? 'Every MCP server is here already' : 'No MCP server to add: connect one in the MCP tab'} />
                </SelectTrigger>
                <SelectContent>
                  {free.map((c) => (
                    <SelectItem key={`${c.server}:${c.tool}`} value={`${c.server}:${c.tool}`}>
                      {c.serverName} <span className="font-mono text-[11px] text-muted-foreground">{c.tool}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" disabled={!adding[kind]} onClick={() => add(kind)}>
                <Plus /> Add
              </Button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
