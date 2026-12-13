import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { type LucideIcon, Check, ChevronDown, FileJson, Library, ListFilter, Plug, Plus, RefreshCw, Search } from 'lucide-react';
import { api } from '@/api/client.ts';
import { mcpQuery } from '@/api/queries.ts';
import type { McpServer } from '@/types.ts';
import { isAdded, MCP_GROUPS, MCP_PRESETS, presetOf, registryPreset, type McpGroup, type McpPreset, type RegistryServer } from '@/lib/mcp-presets.ts';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import ServerCard from '@/components/mcp/ServerCard.tsx';
import ServerDialog from '@/components/mcp/ServerDialog.tsx';
import ImportDialog from '@/components/mcp/ImportDialog.tsx';
import { GROUP_COLOR, GROUP_ICON, McpLogo } from '@/components/mcp/McpLogo.tsx';
import IconPicker from '@/components/models/IconPicker.tsx';
import { showError } from '@/state/store.ts';

type Filter = McpGroup | 'custom';

// A server's state in a word or two, as Settings → Providers shows a provider's.
function StatusPill({ s }: { s: McpServer }) {
  const st = s.status;
  if (st.state === 'ok') return <Badge variant="success">{st.tools.filter((t) => t.enabled).length} tools</Badge>;
  if (st.state === 'error') return <Badge variant="destructive">Connection error</Badge>;
  if (st.state === 'needs_auth') return <Badge variant="warning">Needs sign-in</Badge>;
  if (st.state === 'connecting') return <Badge variant="outline">Connecting…</Badge>;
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
        <McpLogo preset={preset} icon={preset ? undefined : server?.icon} className="size-5" />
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

// A group's heading folds it away (no frame around it); a search shows every group open.
function Section({ icon, title, hint, open = true, onToggle, children }: { icon: ReactNode; title: string; hint: string; open?: boolean; onToggle?: () => void; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <button type="button" onClick={onToggle} disabled={!onToggle} aria-expanded={open} className="group/fold flex w-full cursor-pointer items-center gap-2 rounded-md text-left focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-default">
        {icon}
        <h3 className="text-base font-semibold tracking-tight">{title}</h3>
        <span className="truncate text-xs text-muted-foreground">· {hint}</span>
        {onToggle && <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform group-hover/fold:text-foreground', !open && '-rotate-90')} />}
      </button>
      {open && children}
    </div>
  );
}

const LIST = 'grid gap-x-4 gap-y-0.5 sm:grid-cols-2';

// Tools → MCP: the servers of the catalog by group (lib/mcp-presets.ts), each a row that adds it (its keys only) or,
// once added, opens it (tools, on/off, edit, delete); servers added by hand under Custom. The search box filters the
// catalog and searches the official MCP Registry for any other server.
export default function McpSettings({ embedded = false }: { embedded?: boolean }) {
  // a server still starting comes back as "connecting": ask again until none is
  const { data: servers = null, error, refetch, isFetching } = useQuery({ ...mcpQuery, refetchInterval: (q) => (q.state.data?.some((s) => s.status.state === 'connecting') ? 1500 : false) });
  const [editing, setEditing] = useState<McpServer | 'new' | null>(null);
  const [adding, setAdding] = useState<McpPreset | null>(null);
  const [opened, setOpened] = useState<string | null>(null); // a server's id
  const [importing, setImporting] = useState(false);
  const [only, setOnly] = useState<Filter[]>([]); // groups to show; none ticked = all
  // groups folded away, kept for the next visit
  const [folded, setFolded] = useState(() => new Set<string>(JSON.parse(localStorage.getItem('mcp-folded') ?? '[]')));
  const fold = (g: string) =>
    setFolded((was) => {
      const next = new Set(was);
      if (!next.delete(g)) next.add(g);
      localStorage.setItem('mcp-folded', JSON.stringify([...next]));
      return next;
    });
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
  const filters: [Filter, string, LucideIcon, number][] = [...MCP_GROUPS.map(([g, label]) => [g, label, GROUP_ICON[g], count(g)] as [Filter, string, LucideIcon, number]), ['custom', 'Custom', Plug, custom.length]];
  const showing = (f: Filter) => !only.length || only.includes(f);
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
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="rounded-full" aria-label="Show only some groups">
              <ListFilter /> {only.length === 0 ? 'All groups' : only.length === 1 ? filters.find(([f]) => f === only[0])?.[1] : `${only.length} groups`} <ChevronDown className="opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[70vh]" onCloseAutoFocus={(e) => e.preventDefault()}>
            <DropdownMenuItem onSelect={() => setOnly([])}>
              <Check className={cn(only.length && 'invisible')} /> All groups <span className="ml-auto pl-4 text-xs text-muted-foreground tabular-nums">{list.length || ''}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {filters.map(([f, label, Icon, n]) => (
              // stays open so several groups can be ticked; the count is the servers added
              <DropdownMenuItem key={f} onSelect={(e) => (e.preventDefault(), setOnly(only.includes(f) ? only.filter((x) => x !== f) : [...only, f]))}>
                <Check className={cn(!only.includes(f) && 'invisible')} />
                <Icon className={GROUP_COLOR[f]} /> {label}
                <span className="ml-auto pl-4 text-xs text-muted-foreground tabular-nums">{n || ''}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      {servers === null && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" /> Connecting to MCP servers…
        </p>
      )}
      <div className="space-y-6">
        {MCP_GROUPS.filter(([g]) => showing(g)).map(([g, label, hint]) => {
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
            <Section key={g} icon={<Icon className={cn('size-4', GROUP_COLOR[g])} />} title={label} hint={hint} open={!folded.has(g) || !!needle} onToggle={needle ? undefined : () => fold(g)}>
              <div className={LIST}>{rows}</div>
            </Section>
          );
        })}
        {showing('custom') && (!needle || custom.some((s) => hit(s.name))) && (
          <Section icon={<Plug className={cn('size-4', GROUP_COLOR.custom)} />} title="Custom" hint="Servers you added by hand, from JSON or from the registry" open={!folded.has('custom') || !!needle} onToggle={needle ? undefined : () => fold('custom')}>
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
        <DialogContent className="max-h-[90vh] overflow-x-hidden overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2.5">
              {shown && presetOf(shown) ? (
                <McpLogo preset={presetOf(shown)} className="size-5" />
              ) : shown && (
                <IconPicker
                  modal
                  images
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
