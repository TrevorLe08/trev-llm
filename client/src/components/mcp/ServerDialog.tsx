import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { api } from '@/api/client.ts';
import { showError } from '@/state/store.ts';
import type { McpServer } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

// "KEY=value" lines (env) or "Key: value" lines (headers) -> object
function parsePairs(text: string, sep: '=' | ':') {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const i = line.indexOf(sep);
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

export default function ServerDialog({ server, onClose, onSaved }: { server: McpServer | null; onClose: () => void; onSaved: () => void }) {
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
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy || !name.trim() || (transport === 'stdio' ? !command.trim() : !url.trim())}>
            {busy && <Spinner kind="busy" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
