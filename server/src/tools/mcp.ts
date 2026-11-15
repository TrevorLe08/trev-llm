import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { all, get } from '../core/db.ts';

export interface McpRow {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  command: string;
  args_json: string;
  env_json: string;
  url: string;
  headers_json: string;
  enabled: number;
}

interface Conn {
  client: Client;
  tools: Tool[];
}

const CONNECT_TIMEOUT = 60_000; // first `npx -y` run may download the package
const conns = new Map<string, Promise<Conn>>();
const stderrTail = new Map<string, string>(); // last output of a stdio server, shown when it fails to start
const live = new Map<string, Client>(); // connected clients, closed synchronously on shutdown

export const listServers = () => all<McpRow>('SELECT * FROM mcp_servers ORDER BY rowid');
export const getServer = (id: string) => get<McpRow>('SELECT * FROM mcp_servers WHERE id = ?', id);

function transportFor(r: McpRow) {
  if (r.transport === 'http') return new StreamableHTTPClientTransport(new URL(r.url), { requestInit: { headers: JSON.parse(r.headers_json) } });
  const t = new StdioClientTransport({
    command: r.command,
    args: JSON.parse(r.args_json),
    env: { ...getDefaultEnvironment(), ...JSON.parse(r.env_json) },
    stderr: 'pipe',
  });
  // Must be read, or a chatty server blocks on a full pipe.
  t.stderr?.on('data', (d: Buffer) => stderrTail.set(r.id, ((stderrTail.get(r.id) ?? '') + d.toString()).slice(-2000)));
  return t;
}

// One shared connection per server, opened on first use; a failed attempt is forgotten so the next use retries.
export function connect(r: McpRow): Promise<Conn> {
  let p = conns.get(r.id);
  if (!p) {
    p = (async () => {
      const client = new Client({ name: 'web-genai', version: '1.0.0' });
      let timer: NodeJS.Timeout | undefined;
      try {
        // listing its tools is in the time limit too: a server that starts and then never answers would hang every run
        const { tools } = (await Promise.race([
          client.connect(transportFor(r)).then(() => client.listTools()),
          new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`Server did not start within ${CONNECT_TIMEOUT / 1000}s`)), CONNECT_TIMEOUT))),
        ])) as Awaited<ReturnType<Client['listTools']>>;
        // disconnected (or tried again) meanwhile: this connection is not the one in use
        if (conns.get(r.id) !== p) {
          void client.close().catch(() => {});
          throw new Error('Disconnected while starting');
        }
        // it crashed or closed later: the next use connects again instead of calling a dead one
        client.onclose = () => {
          if (conns.get(r.id) === p) conns.delete(r.id);
          if (live.get(r.id) === client) live.delete(r.id);
        };
        live.set(r.id, client);
        return { client, tools };
      } catch (err) {
        void client.close().catch(() => {});
        const tail = stderrTail.get(r.id)?.trim();
        throw new Error(`${(err as Error).message}${tail ? `\n${tail}` : ''}`);
      } finally {
        clearTimeout(timer);
      }
    })();
    p.catch(() => conns.get(r.id) === p && conns.delete(r.id));
    conns.set(r.id, p);
  }
  return p;
}

export async function disconnect(id: string) {
  const p = conns.get(id);
  conns.delete(id);
  live.delete(id);
  stderrTail.delete(id);
  const c = await p?.catch(() => null);
  await c?.client.close().catch(() => {});
}

export async function status(r: McpRow) {
  if (!r.enabled) return { state: 'off' as const, tools: [] };
  try {
    const { tools } = await connect(r);
    return { state: 'ok' as const, tools: tools.map((t) => ({ name: t.name, description: t.description ?? '' })) };
  } catch (err) {
    return { state: 'error' as const, error: (err as Error).message, tools: [] };
  }
}

// MCP results are content blocks; the model gets the text, other media is named but not inlined.
export function resultText(content: unknown): string {
  return (Array.isArray(content) ? content : [])
    .map((c: { type: string; text?: string; resource?: { text?: string; uri?: string } }) =>
      c.type === 'text' ? c.text : c.type === 'resource' ? (c.resource?.text ?? `[resource ${c.resource?.uri}]`) : `[${c.type} bị bỏ qua]`,
    )
    .join('\n');
}

// Close stdin of stdio servers on shutdown so they exit instead of lingering (Windows does not kill child processes for us).
process.on('exit', () => live.forEach((c) => void c.close().catch(() => {})));
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => process.exit());
