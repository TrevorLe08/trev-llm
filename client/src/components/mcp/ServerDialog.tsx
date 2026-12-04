import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState, type ReactNode } from 'react';
import { ExternalLink, Globe, Plus, Terminal, X } from 'lucide-react';
import { api } from '@/api/client.ts';
import { showError } from '@/state/store.ts';
import type { McpServer } from '@/types.ts';
import { presetOf, type McpPreset } from '@/lib/mcp-presets.ts';
import { joinCommand, nameFrom, splitCommand } from '@/lib/command-line.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import IconPicker from '@/components/models/IconPicker.tsx';
import { McpLogo } from '@/components/mcp/McpLogo.tsx';

type Pair = { k: string; v: string };
const pairs = (keys: string[] = []): Pair[] => keys.map((k) => ({ k, v: '' }));
const toObject = (rows: Pair[]) => Object.fromEntries(rows.filter((r) => r.k.trim()).map((r) => [r.k.trim(), r.v.trim()]));

// preset: a server of the catalog (lib/mcp-presets.ts) or of the MCP Registry, filled in: the user gives its keys, the
// rest is under Advanced. A server of one's own: its whole command line, as its page gives it, or its URL.
export default function ServerDialog({ server, preset, onClose, onSaved }: { server: McpServer | null; preset?: McpPreset; onClose: () => void; onSaved: () => void }) {
  const run = server ? undefined : preset?.run;
  const secrets = server || !preset ? [] : (preset.secrets ?? (preset.secret ? [preset.secret] : []));
  const [name, setName] = useState(server?.name ?? preset?.name ?? '');
  const [icon, setIcon] = useState(server?.icon ?? '');
  const [transport, setTransport] = useState<McpServer['transport']>(server?.transport ?? run?.transport ?? 'stdio');
  const [line, setLine] = useState(server?.transport === 'stdio' ? joinCommand([server.command, ...server.args]) : run?.transport === 'stdio' ? joinCommand([run.command, ...run.args]) : '');
  const [env, setEnv] = useState<Pair[]>(pairs(server?.envKeys));
  const [url, setUrl] = useState(server?.url ?? (run?.transport === 'http' ? run.url : ''));
  const [headers, setHeaders] = useState<Pair[]>(pairs(server?.headerKeys));
  const [keys, setKeys] = useState<string[]>(() => secrets.map(() => ''));
  const [busy, setBusy] = useState(false);
  const parts = splitCommand(line);
  const guessed = transport === 'stdio' ? nameFrom(parts) : nameFrom([], url);
  // the logo shown until one is picked: the preset's, or the catalog's when the command or URL is one of its servers
  const known = preset ?? presetOf({ command: parts[0] ?? '', args: parts.slice(1), url: transport === 'http' ? url : '' });
  // a catalog server keeps its brand's logo; one from the registry or added by hand gets the user's pick
  const fixed = !!known && !known.id.startsWith('registry:');

  // A URL put where the command goes (checked on leaving the field, not while it is typed): a server on the web.
  const urlInLine = () => {
    if (!/^https?:\/\/\S+$/i.test(line.trim())) return;
    setTransport('http');
    setUrl(line.trim());
    setLine('');
  };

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
    const common = { name: name.trim() || guessed, icon: fixed ? '' : icon, enabled: server?.enabled ?? true };
    const body =
      transport === 'stdio'
        ? { ...common, transport, command: parts[0], args: [...parts.slice(1), ...addArgs], env: { ...toObject(env), ...addEnv } }
        : { ...common, transport, url: url.trim(), headers: { ...toObject(headers), ...addHeader } };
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
  const ready = (name.trim() || guessed) && (transport === 'stdio' ? parts.length > 0 : url.trim()) && !secrets.some((sec, i) => !sec.optional && !keys[i].trim());

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            {run && preset && <McpLogo preset={preset} icon={icon} className="size-5" />}
            {server ? `Edit ${server.name}` : preset ? `Add ${preset.name}` : 'Add MCP server'}
          </DialogTitle>
          <DialogDescription>
            {run && preset ? `${preset.about} ${preset.free}.` : 'A program on this computer (paste its command), or a server on the web (paste its URL).'}
            {run && preset?.link && (
              <a href={preset.link} target="_blank" rel="noreferrer" className="ml-1 inline-flex items-center gap-0.5 underline-offset-2 hover:text-foreground hover:underline">
                Its page <ExternalLink className="size-3" />
              </a>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="mcp-name">{fixed ? 'Name' : 'Name and icon'}</Label>
          <div className="flex items-center gap-2">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md border">
              {fixed ? (
                <McpLogo preset={known} className="size-5" />
              ) : (
                <IconPicker modal images name={name || guessed || 'this server'} icon={icon} guess={null} onPick={(v) => setIcon(v ?? '')} size="size-5" fallback={<McpLogo preset={known} className="size-5" />} />
              )}
            </span>
            <Input id="mcp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={guessed || 'Notes, Study files…'} maxLength={60} />
          </div>
          {!fixed && <p className="text-xs text-muted-foreground">Click the icon to pick a logo, an emoji or a picture, so two servers are told apart.</p>}
        </div>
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
          <div className="grid gap-4">
            <div role="radiogroup" aria-label="Where the server runs" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
              {(
                [
                  ['stdio', Terminal, 'On this computer'],
                  ['http', Globe, 'On the web (URL)'],
                ] as const
              ).map(([t, Icon, label]) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={transport === t}
                  onClick={() => setTransport(t)}
                  className={cn('flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 font-medium text-muted-foreground transition-colors', transport === t && 'bg-background text-foreground shadow-xs')}
                >
                  <Icon className="size-4" /> {label}
                </button>
              ))}
            </div>
            {transport === 'stdio' ? (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="mcp-cmd">Command</Label>
                  <Input id="mcp-cmd" value={line} onChange={(e) => setLine(e.target.value)} onBlur={urlInLine} placeholder="npx -y @modelcontextprotocol/server-filesystem C:\Study" className="font-mono text-xs md:text-xs" spellCheck={false} />
                  <p className="text-xs text-muted-foreground">The whole line, as the server’s page gives it. Put a path with spaces in quotes.</p>
                </div>
                <Pairs label="Environment variables" what="variable" keyHolder="API_KEY" rows={env} onChange={setEnv} saved={!!server} />
              </>
            ) : (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="mcp-url">URL</Label>
                  <Input id="mcp-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/mcp" className="font-mono text-xs md:text-xs" spellCheck={false} />
                  <p className="text-xs text-muted-foreground">A server that needs a sign-in (Notion, Canva…) shows a Sign in button once added: no token needed.</p>
                </div>
                <Pairs label="Headers" what="header" keyHolder="Authorization" valueHolder="Bearer …" rows={headers} onChange={setHeaders} saved={!!server} />
              </>
            )}
          </div>
        </Advanced>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy || !ready}>
            {busy && <Spinner kind="busy" />} {server ? 'Save' : 'Add'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Name/value rows (environment variables or headers), one added at a time. A saved one comes back empty: its value is a
// secret the page never sees, and left empty it is kept.
function Pairs({ label, what, keyHolder, valueHolder = 'value', rows, onChange, saved }: { label: string; what: string; keyHolder: string; valueHolder?: string; rows: Pair[]; onChange: (rows: Pair[]) => void; saved: boolean }) {
  const set = (i: number, p: Partial<Pair>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="grid gap-1.5">
      <Label>
        {label} <span className="font-normal text-muted-foreground">(optional)</span>
      </Label>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <Input value={r.k} onChange={(e) => set(i, { k: e.target.value })} placeholder={keyHolder} aria-label={`${what} ${i + 1} name`} className="w-2/5 font-mono text-xs md:text-xs" spellCheck={false} />
          <Input
            value={r.v}
            onChange={(e) => set(i, { v: e.target.value })}
            placeholder={saved && r.k && !r.v ? 'Saved: empty keeps it' : valueHolder}
            aria-label={`${what} ${i + 1} value`}
            className="flex-1 font-mono text-xs md:text-xs"
            autoComplete="off"
            spellCheck={false}
          />
          <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={`Remove ${what} ${r.k || i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            <X />
          </Button>
        </div>
      ))}
      <Button variant="ghost" size="sm" className="w-fit text-muted-foreground" onClick={() => onChange([...rows, { k: '', v: '' }])}>
        <Plus /> Add a {what}
      </Button>
    </div>
  );
}

// A preset's command or URL: folded away, there to check or change.
function Advanced({ folded, children }: { folded: boolean; children: ReactNode }) {
  if (!folded) return children;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Advanced: command or URL</summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}
