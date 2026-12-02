import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileJson, Plus, RefreshCw } from 'lucide-react';
import { mcpQuery } from '@/api/queries.ts';
import type { McpServer } from '@/types.ts';
import { Button } from '@/components/ui/button';
import ServerCard from '@/components/mcp/ServerCard.tsx';
import ServerDialog from '@/components/mcp/ServerDialog.tsx';
import ImportDialog from '@/components/mcp/ImportDialog.tsx';

export default function McpSettings({ embedded = false }: { embedded?: boolean }) {
  const { data: servers = null, error, refetch, isFetching } = useQuery(mcpQuery);
  const [editing, setEditing] = useState<McpServer | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  // Listing connects to every enabled server, so it can take a while the first time.
  const load = () => void refetch();

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          {!embedded && <h1 className="text-xl font-semibold">MCP servers</h1>}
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
          <Spinner className="size-4" /> Connecting to MCP servers…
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
