import { useState } from 'react';
import { ChevronDown, LogIn, Pencil, Plug, Trash2 } from 'lucide-react';
import { api } from '@/api/client.ts';
import { showError } from '@/state/store.ts';
import type { McpServer } from '@/types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { ask } from '@/components/layout/AskDialog.tsx';

// Saved secrets are never sent back; an empty value tells the server to keep the saved one.
const keepSecrets = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, '']));

const bodyOf = (s: McpServer, enabled = s.enabled) =>
  s.transport === 'stdio'
    ? { transport: 'stdio', name: s.name, command: s.command, args: s.args, env: keepSecrets(s.envKeys), enabled, icon: s.icon }
    : { transport: 'http', name: s.name, url: s.url, headers: keepSecrets(s.headerKeys), enabled, icon: s.icon };

export default function ServerCard({ s, onChanged, onEdit, expanded = false }: { s: McpServer; onChanged: () => void; onEdit: () => void; expanded?: boolean }) {
  const [open, setOpen] = useState(expanded);
  const st = s.status;
  const toggle = async (enabled: boolean) => {
    await api(`/mcp/${s.id}`, 'PUT', bodyOf(s, enabled)).catch((e: Error) => showError(e.message));
    onChanged();
  };
  const on = st.tools.filter((t) => t.enabled).length;
  const setTools = async (body: { tool?: string; enabled: boolean }) => {
    await api(`/mcp/${s.id}/tools`, 'PUT', body).catch((e: Error) => showError(e.message));
    onChanged();
  };
  const remove = async () => {
    if ((await ask({ title: `Delete MCP server "${s.name}"?`, confirm: 'Delete', destructive: true })) === null) return;
    await api(`/mcp/${s.id}`, 'DELETE').catch((e: Error) => showError(e.message));
    onChanged();
  };

  return (
    <div className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="flex items-center gap-3 p-4">
        <Plug className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-medium">{s.name}</span>
            <Badge variant="secondary">{s.transport}</Badge>
            {st.state === 'ok' && <Badge variant={on ? 'success' : 'outline'}>{on === st.tools.length ? `${on} tools` : `${on} / ${st.tools.length} tools on`}</Badge>}
            {st.state === 'error' && <Badge variant="destructive">Connection error</Badge>}
            {st.state === 'off' && <Badge variant="outline">Off</Badge>}
            {st.state === 'needs_auth' && <Badge variant="outline">Needs sign-in</Badge>}
            {st.state === 'connecting' && <Badge variant="outline">Connecting…</Badge>}
          </div>
          <code className="block truncate text-xs text-muted-foreground" title={s.transport === 'stdio' ? [s.command, ...s.args].join(' ') : s.url}>
            {s.transport === 'stdio' ? [s.command, ...s.args].join(' ') : s.url}
          </code>
        </div>
        {st.authUrl && (
          <Button
            size="sm"
            onClick={() => {
              try {
                const u = new URL(st.authUrl!);
                if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Unsupported sign-in URL');
                window.open(u.href, '_blank', 'noopener,noreferrer');
                window.addEventListener('focus', onChanged, { once: true }); // back from the sign-in tab: show the new state
              } catch {
                showError('Invalid sign-in URL');
              }
            }}
          >
            <LogIn /> Sign in
          </Button>
        )}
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
          {st.tools.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="min-w-0 flex-1">Tools that are off are not sent to the AI, so they take no context.</span>
              <Button variant="outline" size="sm" className="h-7" onClick={() => void setTools({ enabled: true })} disabled={on === st.tools.length}>
                All on
              </Button>
              <Button variant="outline" size="sm" className="h-7" onClick={() => void setTools({ enabled: false })} disabled={on === 0}>
                All off
              </Button>
            </div>
          )}
          <ul className="space-y-1.5">
            {st.tools.map((t) => (
              <li key={t.name} className="flex items-start gap-2">
                <Switch className="mt-0.5 shrink-0" checked={t.enabled} onCheckedChange={(v) => void setTools({ tool: t.name, enabled: v })} aria-label={`Use ${t.name}`} />
                <div className={cn('min-w-0 flex-1', !t.enabled && 'opacity-60')}>
                  <code className="break-words text-xs font-semibold">{t.name}</code>
                  {t.description && <span className="block line-clamp-2 break-words text-xs text-muted-foreground">{t.description}</span>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
