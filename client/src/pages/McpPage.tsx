import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileJson, Library, Plug, Plus, RefreshCw, Search } from 'lucide-react';
import { api } from '@/api/client.ts';
import { mcpQuery } from '@/api/queries.ts';
import type { McpServer } from '@/types.ts';
import { isAdded, MCP_GROUPS, MCP_PRESETS, presetOf, registryPreset, type McpGroup, type McpPreset, type RegistryServer } from '@/lib/mcp-presets.ts';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import ServerCard from '@/components/mcp/ServerCard.tsx';
import ServerDialog from '@/components/mcp/ServerDialog.tsx';
import ImportDialog from '@/components/mcp/ImportDialog.tsx';
import { GROUP_ICON, McpLogo } from '@/components/mcp/McpLogo.tsx';
import IconPicker from '@/components/models/IconPicker.tsx';
import { showError } from '@/state/store.ts';

type Filter = 'all' | McpGroup | 'custom';

// A server's state in a word or two, as Settings → Providers shows a provider's.
function StatusPill({ s }: { s: McpServer }) {
  const st = s.status;
  if (st.state === 'ok') return <Badge variant="success">{st.tools.filter((t) => t.enabled).length} tools</Badge>;
  if (st.state === 'error') return <Badge variant="destructive">Connection error</Badge>;
  if (st.state === 'needs_auth') return <Badge variant="warning">Needs sign-in</Badge>;
  return <Badge variant="outline">Off</Badge>;
}

// One server in the list, as the Claude directory lays them out: logo, name, a line on what it does; "+" adds it.
function Row({ title, about, note, preset, server, added, onClick }: { title: string; about?: string; note?: string; preset?: McpPreset; server?: McpServer; added?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={added}
      className={cn(
        'group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-accent/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-default disabled:hover:bg-transparent',
        server?.status.state === 'error' && 'bg-destructive/5',
      )}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted/40">
        <McpLogo preset={preset} icon={server?.icon} className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm leading-tight font-medium">{title}</span>
          {server && <StatusPill s={server} />}
          {added && <Badge variant="outline">Added</Badge>}
        </span>
        {about && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{about}</span>}
        {note && <span className="block truncate text-[11px] text-muted-foreground/80">{note}</span>}
      </span>
      {!server && !added && <Plus className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />}
    </button>
  );
}

function Section({ icon, title, hint, children }: { icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        {icon}
        <h3 className="text-base font-semibold tracking-tight">{title}</h3>
        <span className="truncate text-xs text-muted-foreground">· {hint}</span>
      </div>
      {children}
    </div>
  );
}

const LIST = 'grid gap-x-4 gap-y-0.5 sm:grid-cols-2';

// Tools → MCP: the servers of the catalog by group (lib/mcp-presets.ts), each a row that adds it (its keys only) or,
// once added, opens it (tools, on/off, edit, delete); servers added by hand under Custom. The search box filters the
// catalog and searches the official MCP Registry for any other server.
export default function McpSettings({ embedded = false }: { embedded?: boolean }) {
  const { data: servers = null, error, refetch, isFetching } = useQuery(mcpQuery);
  const [editing, setEditing] = useState<McpServer | 'new' | null>(null);
  const [adding, setAdding] = useState<McpPreset | null>(null);
  const [opened, setOpened] = useState<string | null>(null); // a server's id
  const [importing, setImporting] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState(''); // q, once typing pauses: what the registry is asked
  useEffect(() => {
    const t = setTimeout(() => setAsked(q.trim()), 400);
    return () => clearTimeout(t);
  }, [q]);
  const registry = useQuery({
    queryKey: ['mcp-registry', asked],
    queryFn: async () => (await api<{ servers: RegistryServer[] }>(`/mcp/registry?q=${encodeURIComponent(asked)}`)).servers,
    enabled: asked.length >= 2,
    staleTime: 5 * 60_000,
    retry: false,
  });
  // Listing connects to every enabled server, so it can take a while the first time.
  const load = () => void refetch();

  const list = servers ?? [];
  const byPreset = new Map<string, McpServer[]>();
  const custom: McpServer[] = [];
  for (const s of list) {
    const p = presetOf(s);
    if (p) byPreset.set(p.id, [...(byPreset.get(p.id) ?? []), s]);
    else custom.push(s);
  }
  const count = (g: McpGroup) => MCP_PRESETS.filter((p) => p.group === g && byPreset.has(p.id)).reduce((n, p) => n + byPreset.get(p.id)!.length, 0);
  const shown = opened ? list.find((s) => s.id === opened) : undefined;
  const filters: [Filter, string][] = [['all', `All (${list.length})`], ...MCP_GROUPS.map(([g, label]) => [g, `${label} (${count(g)})`] as [Filter, string]), ['custom', `Custom (${custom.length})`]];
  const needle = q.trim().toLowerCase();
  const hit = (...text: (string | undefined)[]) => !needle || text.some((t) => t?.toLowerCase().includes(needle));
  const searching = asked.length >= 2;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          {!embedded && <h1 className="text-xl font-semibold">MCP servers</h1>}
          <p className="text-sm text-muted-foreground">MCP server tools are offered to the AI when "Tools" is on in the chat box. Every call asks you first. Pick a server to add it, or open one you added.</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={isFetching} aria-label="Recheck connections">
          <RefreshCw className={isFetching ? 'animate-spin' : undefined} /> Recheck
        </Button>
        <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
          <FileJson /> Import JSON
        </Button>
        <Button size="sm" onClick={() => setEditing('new')}>
          <Plus /> Custom server
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search servers and the MCP Registry…" aria-label="Search MCP servers" className="h-8 pl-8" />
        </div>
        <div role="tablist" aria-label="Filter MCP servers" className="inline-flex flex-wrap rounded-lg bg-muted p-0.5 text-xs">
          {filters.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              onClick={() => setFilter(key)}
              className={cn('cursor-pointer rounded-md px-2.5 py-1 font-medium text-muted-foreground transition-colors', filter === key && 'bg-background text-foreground shadow-xs')}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      {servers === null && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" /> Connecting to MCP servers…
        </p>
      )}
      <div className="space-y-6">
        {MCP_GROUPS.filter(([g]) => filter === 'all' || filter === g).map(([g, label, hint]) => {
          const Icon = GROUP_ICON[g];
          const rows = MCP_PRESETS.filter((p) => p.group === g).flatMap((p) => {
            const added = byPreset.get(p.id);
            // added: one row a server (two Tavily keys are two rows); not yet: the preset, with what it costs
            return added
              ? added.filter((s) => hit(s.name, p.name, p.about)).map((s) => <Row key={s.id} title={s.name} about={p.about} preset={p} server={s} onClick={() => setOpened(s.id)} />)
              : hit(p.name, p.about)
                ? [<Row key={p.id} title={p.name} about={p.about} note={p.free} preset={p} onClick={() => setAdding(p)} />]
                : [];
          });
          if (!rows.length && needle) return null;
          return (
            <Section key={g} icon={<Icon className="size-4 text-muted-foreground" />} title={label} hint={hint}>
              <div className={LIST}>{rows}</div>
            </Section>
          );
        })}
        {(filter === 'all' || filter === 'custom') && (!needle || custom.some((s) => hit(s.name))) && (
          <Section icon={<Plug className="size-4 text-muted-foreground" />} title="Custom" hint="Servers you added by hand, from JSON or from the registry">
            {custom.length ? (
              <div className={LIST}>
                {custom.filter((s) => hit(s.name)).map((s) => (
                  <Row key={s.id} title={s.name} about={s.transport === 'http' ? s.url : [s.command, ...s.args].join(' ')} server={s} onClick={() => setOpened(s.id)} />
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">None yet: search the MCP Registry above, or Custom server adds one by its command or URL.</p>
            )}
          </Section>
        )}
        {searching && (
          <Section icon={<Library className="size-4 text-muted-foreground" />} title="MCP Registry" hint="Public servers anyone can list: check who made one before adding it">
            {registry.isFetching && !registry.data ? (
              <p className="flex items-center gap-2 px-2.5 text-sm text-muted-foreground">
                <Spinner className="size-4" /> Searching the registry…
              </p>
            ) : registry.error ? (
              <p className="px-2.5 text-sm text-destructive">{registry.error.message}</p>
            ) : registry.data?.length ? (
              <div className={LIST}>
                {registry.data.map((r) => {
                  const p = registryPreset(r);
                  return <Row key={r.id} title={r.name} about={r.about} note={`By ${r.by}`} preset={p} added={isAdded(r.run, list)} onClick={() => setAdding(p)} />;
                })}
              </div>
            ) : (
              <p className="px-2.5 text-sm text-muted-foreground">Nothing there by that name. The registry searches names only: try one word, like “notion”.</p>
            )}
          </Section>
        )}
      </div>
      <Dialog open={!!shown} onOpenChange={(o) => !o && setOpened(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2.5">
              {shown && (
                <IconPicker
                  modal
                  name={shown.name}
                  icon={shown.icon}
                  guess={null}
                  size="size-5"
                  fallback={<McpLogo preset={presetOf(shown)} className="size-5" />}
                  onPick={async (icon) => {
                    try {
                      await api(`/mcp/${shown.id}/icon`, 'PUT', { icon });
                      load();
                    } catch (e) {
                      showError((e as Error).message);
                    }
                  }}
                />
              )}{' '}
              {shown?.name}
            </DialogTitle>
            <DialogDescription>{shown && presetOf(shown)?.about}</DialogDescription>
          </DialogHeader>
          {shown && <ServerCard s={shown} onChanged={load} onEdit={() => setEditing(shown)} expanded />}
        </DialogContent>
      </Dialog>
      {editing && <ServerDialog server={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={load} />}
      {adding && <ServerDialog key={adding.id} server={null} preset={adding} onClose={() => setAdding(null)} onSaved={load} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} onSaved={load} />}
    </section>
  );
}
