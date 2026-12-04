import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { api } from '@/api/client.ts';
import { showError } from '@/state/store.ts';
import type { McpServer } from '@/types.ts';
import type { McpPreset } from '@/lib/mcp-presets.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { McpLogo } from '@/components/mcp/McpLogo.tsx';

// "KEY=value" lines (env) or "Key: value" lines (headers) -> object
function parsePairs(text: string, sep: '=' | ':') {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const i = line.indexOf(sep);
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

// preset: a server of the catalog (lib/mcp-presets.ts) or of the MCP Registry, filled in: the user gives its keys, the
// rest is under Advanced.
export default function ServerDialog({ server, preset, onClose, onSaved }: { server: McpServer | null; preset?: McpPreset; onClose: () => void; onSaved: () => void }) {
  const run = server ? undefined : preset?.run;
  const secrets = server || !preset ? [] : (preset.secrets ?? (preset.secret ? [preset.secret] : []));
  const [name, setName] = useState(server?.name ?? preset?.name ?? '');
  const [transport, setTransport] = useState<McpServer['transport']>(server?.transport ?? run?.transport ?? 'stdio');
  const [command, setCommand] = useState(server?.command ?? (run?.transport === 'stdio' ? run.command : 'npx'));
  const [args, setArgs] = useState(server?.args.join('\n') ?? (run?.transport === 'stdio' ? run.args.join('\n') : ''));
  const [env, setEnv] = useState(server?.envKeys.map((k) => `${k}=`).join('\n') ?? '');
  const [url, setUrl] = useState(server?.url ?? (run?.transport === 'http' ? run.url : ''));
  const [headers, setHeaders] = useState(server?.headerKeys.map((k) => `${k}: `).join('\n') ?? '');
  const [keys, setKeys] = useState<string[]>(() => secrets.map(() => ''));
  const [busy, setBusy] = useState(false);

  const save = async () => {
    // each key goes where its server reads it: an environment variable or the last argument (stdio), or a header (HTTP)
    const addEnv: Record<string, string> = {};
    const addHeader: Record<string, string> = {};
    const addArgs: string[] = [];
    secrets.forEach((sec, i) => {
      const k = keys[i].trim();
      if (!k) return;
      if (transport === 'stdio' && sec.env) addEnv[sec.env] = k;
      if (transport === 'stdio' && sec.arg) addArgs.push(k);
      if (transport === 'http' && sec.header) addHeader[sec.header] = `${sec.prefix ?? ''}${k}`;
    });
    const body =
      transport === 'stdio'
        ? { transport, name, command, args: [...args.split('\n').map((a) => a.trim()).filter(Boolean), ...addArgs], env: { ...parsePairs(env, '='), ...addEnv }, enabled: server?.enabled ?? true }
        : { transport, name, url, headers: { ...parsePairs(headers, ':'), ...addHeader }, enabled: server?.enabled ?? true };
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
          <DialogTitle className="flex items-center gap-2.5">
            {run && preset && <McpLogo preset={preset} className="size-5" />}
            {server ? `Edit ${server.name}` : preset ? `Add ${preset.name}` : 'Add MCP server'}
          </DialogTitle>
          <DialogDescription>
            {run && preset ? `${preset.about} ${preset.free}.` : 'stdio runs a command on this machine; HTTP connects to a URL (Streamable HTTP).'}
            {run && preset?.link && (
              <a href={preset.link} target="_blank" rel="noreferrer" className="ml-1 inline-flex items-center gap-0.5 underline-offset-2 hover:text-foreground hover:underline">
                Its page <ExternalLink className="size-3" />
              </a>
            )}
          </DialogDescription>
        </DialogHeader>
        {secrets.map((sec, i) => (
          <div key={i} className="grid gap-1.5">
            <Label htmlFor={`mcp-key-${i}`}>
              {sec.label}
              {sec.optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
            </Label>
            <Input
              id={`mcp-key-${i}`}
              type={sec.plain ? 'text' : 'password'}
              value={keys[i]}
              onChange={(e) => setKeys((ks) => ks.map((k, j) => (j === i ? e.target.value : k)))}
              placeholder={sec.placeholder}
              autoComplete="off"
              autoFocus={i === 0}
              className={cn(sec.plain && 'font-mono')}
            />
            {sec.link && (
              <a href={sec.link} target="_blank" rel="noreferrer" className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline">
                Get one <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        ))}
        <Advanced folded={!!run}>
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
                    placeholder={'-y\n@modelcontextprotocol/server-filesystem\nC:\\path\\to\\folder'}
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
                  <p className="text-xs text-muted-foreground">A server that needs a sign-in (e.g. Notion) shows a Sign in button after saving: no token needed.</p>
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
        </Advanced>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy || !name.trim() || (transport === 'stdio' ? !command.trim() : !url.trim()) || secrets.some((sec, i) => !sec.optional && !keys[i].trim())}>
            {busy && <Spinner kind="busy" />} {run ? 'Add' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// A preset's name, command or URL: folded away, there to check or change.
function Advanced({ folded, children }: { folded: boolean; children: ReactNode }) {
  if (!folded) return children;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Advanced: name, command or URL</summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}
