import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, FileJson, Loader2, Pencil, Plug, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api.ts';
import { showError } from '../store.ts';
import { mcpQuery } from '../queries.ts';
import type { McpServer } from '../types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { ask } from './AskDialog.tsx';

// Saved secrets are never sent back; an empty value tells the server to keep the saved one.
const keepSecrets = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, '']));

const bodyOf = (s: McpServer, enabled = s.enabled) =>
  s.transport === 'stdio'
    ? { transport: 'stdio', name: s.name, command: s.command, args: s.args, env: keepSecrets(s.envKeys), enabled }
    : { transport: 'http', name: s.name, url: s.url, headers: keepSecrets(s.headerKeys), enabled };

// "KEY=value" lines (env) or "Key: value" lines (headers) -> object
function parsePairs(text: string, sep: '=' | ':') {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const i = line.indexOf(sep);
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

function ServerDialog({ server, onClose, onSaved }: { server: McpServer | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(server?.name ?? '');
  const [transport, setTransport] = useState<McpServer['transport']>(server?.transport ?? 'stdio');
  const [command, setCommand] = useState(server?.command ?? 'npx');
  const [args, setArgs] = useState(server?.args.join('\n') ?? '');
  const [env, setEnv] = useState(server?.envKeys.map((k) => `${k}=`).join('\n') ?? '');
  const [url, setUrl] = useState(server?.url ?? '');
  const [headers, setHeaders] = useState(server?.headerKeys.map((k) => `${k}: `).join('\n') ?? '');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const body =
      transport === 'stdio'
        ? { transport, name, command, args: args.split('\n').map((a) => a.trim()).filter(Boolean), env: parsePairs(env, '='), enabled: server?.enabled ?? true }
        : { transport, name, url, headers: parsePairs(headers, ':'), enabled: server?.enabled ?? true };
    setBusy(true);
    try {
      await api(server ? `/mcp/${server.id}` : '/mcp', server ? 'PUT' : 'POST', body);
      onSaved();
      onClose();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{server ? `Edit ${server.name}` : 'Add MCP server'}</DialogTitle>
          <DialogDescription>stdio runs a command on this machine; HTTP connects to a URL (Streamable HTTP).</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="mcp-name">Name</Label>
            <Input id="mcp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="filesystem" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="mcp-transport">Transport</Label>
            <Select value={transport} onValueChange={(v) => setTransport(v as McpServer['transport'])}>
              <SelectTrigger id="mcp-transport" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="stdio">stdio (local command)</SelectItem>
                <SelectItem value="http">HTTP (URL)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {transport === 'stdio' ? (
            <>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="mcp-cmd">Command</Label>
                <Input id="mcp-cmd" value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" className="font-mono" />
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="mcp-args">Arguments (one per line)</Label>
                <Textarea
                  id="mcp-args"
                  value={args}
                  onChange={(e) => setArgs(e.target.value)}
                  className="min-h-20 font-mono text-xs md:text-xs"
                  placeholder={'-y\n@modelcontextprotocol/server-filesystem\nC:\\Users\\Admin\\Documents'}
                />
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="mcp-env">Environment variables (KEY=value, empty = keep saved value)</Label>
                <Textarea id="mcp-env" value={env} onChange={(e) => setEnv(e.target.value)} className="min-h-14 font-mono text-xs md:text-xs" placeholder="API_KEY=..." />
              </div>
            </>
          ) : (
            <>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="mcp-url">URL</Label>
                <Input id="mcp-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/mcp" className="font-mono" />
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="mcp-headers">Headers (Name: value, empty = keep saved value)</Label>
                <Textarea
                  id="mcp-headers"
                  value={headers}
                  onChange={(e) => setHeaders(e.target.value)}
                  className="min-h-14 font-mono text-xs md:text-xs"
                  placeholder="Authorization: Bearer ..."
                />
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy || !name.trim() || (transport === 'stdio' ? !command.trim() : !url.trim())}>
            {busy && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ImportDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState('');
  const submit = async () => {
    try {
      const parsed = JSON.parse(text);
      const r = await api<{ added: string[] }>('/mcp/import', 'POST', parsed.mcpServers ? parsed : { mcpServers: parsed });
      toast.success(`Added: ${r.added.join(', ')}`);
      onSaved();
      onClose();
    } catch (e) {
      showError(e instanceof SyntaxError ? 'Invalid JSON' : (e as Error).message);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import JSON config</DialogTitle>
          <DialogDescription>Paste an "mcpServers" block like Claude Desktop / LM Studio (mcp.json).</DialogDescription>
        </DialogHeader>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="min-h-56 font-mono text-xs md:text-xs"
          placeholder={'{\n  "mcpServers": {\n    "filesystem": {\n      "command": "npx",\n      "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:\\\\Users\\\\Admin\\\\Documents"]\n    },\n    "remote": { "url": "https://example.com/mcp", "headers": { "Authorization": "Bearer ..." } }\n  }\n}'}
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!text.trim()}>
            Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ServerCard({ s, onChanged, onEdit }: { s: McpServer; onChanged: () => void; onEdit: () => void }) {
  const [open, setOpen] = useState(false);
  const st = s.status;
  const toggle = async (enabled: boolean) => {
    await api(`/mcp/${s.id}`, 'PUT', bodyOf(s, enabled)).catch((e: Error) => showError(e.message));
    onChanged();
  };
  const remove = async () => {
    if ((await ask({ title: `Delete MCP server "${s.name}"?`, confirm: 'Delete', destructive: true })) === null) return;
    await api(`/mcp/${s.id}`, 'DELETE').catch((e: Error) => showError(e.message));
    onChanged();
  };

  return (
    <div className="rounded-xl border bg-card shadow-xs">
      <div className="flex items-center gap-3 p-4">
        <Plug className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-medium">{s.name}</span>
            <Badge variant="secondary">{s.transport}</Badge>
            {st.state === 'ok' && <Badge variant="success">{st.tools.length} tool</Badge>}
            {st.state === 'error' && <Badge variant="destructive">Connection error</Badge>}
            {st.state === 'off' && <Badge variant="outline">Off</Badge>}
          </div>
          <code className="block truncate text-xs text-muted-foreground" title={s.transport === 'stdio' ? [s.command, ...s.args].join(' ') : s.url}>
            {s.transport === 'stdio' ? [s.command, ...s.args].join(' ') : s.url}
          </code>
        </div>
        <Switch checked={s.enabled} onCheckedChange={(v) => void toggle(v)} aria-label={`Enable ${s.name}`} />
        <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label={`Edit ${s.name}`}>
          <Pencil />
        </Button>
        <Button variant="ghost" size="icon-sm" className="text-destructive hover:text-destructive" onClick={() => void remove()} aria-label={`Delete ${s.name}`}>
          <Trash2 />
        </Button>
        {(st.tools.length > 0 || st.error) && (
          <Button variant="ghost" size="icon-sm" onClick={() => setOpen(!open)} aria-label="Show details" aria-expanded={open}>
            <ChevronDown className={cn('transition-transform', open && 'rotate-180')} />
          </Button>
        )}
      </div>
      {open && (
        <div className="border-t px-4 py-3 text-sm">
          {st.error && <pre className="mb-2 max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap text-destructive">{st.error}</pre>}
          <ul className="space-y-1.5">
            {st.tools.map((t) => (
              <li key={t.name}>
                <code className="text-xs font-semibold">{t.name}</code>
                {t.description && <span className="ml-2 text-xs text-muted-foreground">{t.description}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function McpSettings() {
  const { data: servers = null, error, refetch, isFetching } = useQuery(mcpQuery);
  const [editing, setEditing] = useState<McpServer | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  // Listing connects to every enabled server, so it can take a while the first time.
  const load = () => void refetch();

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h1 className="text-xl font-semibold">MCP servers</h1>
          <p className="text-sm text-muted-foreground">MCP server tools are offered to the AI when "Tools" is on in the chat box. Every call asks you first.</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={isFetching} aria-label="Recheck connections">
          <RefreshCw className={isFetching ? 'animate-spin' : undefined} /> Recheck
        </Button>
        <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
          <FileJson /> Import JSON
        </Button>
        <Button size="sm" onClick={() => setEditing('new')}>
          <Plus /> Add server
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      {servers === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Connecting to MCP servers…
        </p>
      ) : servers.length ? (
        servers.map((s) => <ServerCard key={s.id} s={s} onChanged={load} onEdit={() => setEditing(s)} />)
      ) : (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No MCP servers yet.</p>
      )}
      {editing && <ServerDialog server={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={load} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} onSaved={load} />}
    </section>
  );
}
