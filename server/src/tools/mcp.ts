import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { auth, UnauthorizedError, type OAuthClientProvider, type OAuthDiscoveryState } from '@modelcontextprotocol/sdk/client/auth.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { randomUUID } from 'node:crypto';
import { localOnlyMode } from '../chat/privacy.ts';
import { all, get, run } from '../core/db.ts';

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
  oauth_json: string;
  disabled_tools_json: string;
  icon: string;
}

interface Conn {
  client: Client;
  tools: Tool[];
  instructions?: string;
}

const CONNECT_TIMEOUT = 60_000; // first `npx -y` run may download the package
const conns = new Map<string, Promise<Conn>>();
const stderrTail = new Map<string, string>(); // last output of a stdio server, shown when it fails to start
const live = new Map<string, Client>(); // connected clients, closed synchronously on shutdown

export const listServers = () => all<McpRow>('SELECT * FROM mcp_servers ORDER BY rowid');
export const getServer = (id: string) => get<McpRow>('SELECT * FROM mcp_servers WHERE id = ?', id);
export const offTools = (r: McpRow) => new Set<string>(JSON.parse(r.disabled_tools_json || '[]'));

// ---------- OAuth sign-in (HTTP servers that answer 401, e.g. Notion's hosted MCP) ----------
const API_PORT = Number(process.env.API_PORT ?? 7332); // same as index.ts: the server the browser comes back to
const pending = new Map<string, { url: string; state: string }>(); // sign-in started, waiting for the browser to come back

interface OAuthSaved { client?: OAuthClientInformationMixed; tokens?: OAuthTokens; verifier?: string; discovery?: OAuthDiscoveryState }
const oauthOf = (id: string): OAuthSaved => JSON.parse(getServer(id)?.oauth_json ?? '{}');
const saveOauth = (id: string, patch: OAuthSaved) => void run('UPDATE mcp_servers SET oauth_json = ? WHERE id = ?', JSON.stringify({ ...oauthOf(id), ...patch }), id);

// The SDK runs discovery, client registration, PKCE and token refresh; this only keeps what it hands over, per server.
export function oauthProvider(id: string): OAuthClientProvider {
  const redirectUrl = `http://127.0.0.1:${API_PORT}/api/mcp/${id}/oauth/callback`;
  return {
    redirectUrl,
    clientMetadata: { client_name: 'Trev LLM', redirect_uris: [redirectUrl], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' },
    state: () => randomUUID(),
    // registered for another port (the app moved): register again
    clientInformation: () => {
      const c = oauthOf(id).client;
      return c && 'redirect_uris' in c && !c.redirect_uris.includes(redirectUrl) ? undefined : c;
    },
    saveClientInformation: (client) => saveOauth(id, { client }),
    tokens: () => oauthOf(id).tokens,
    saveTokens: (tokens) => saveOauth(id, { tokens }),
    redirectToAuthorization: (url) => void pending.set(id, { url: url.href, state: url.searchParams.get('state') ?? '' }),
    saveCodeVerifier: (verifier) => saveOauth(id, { verifier }),
    codeVerifier: () => oauthOf(id).verifier ?? '',
    saveDiscoveryState: (discovery) => saveOauth(id, { discovery }),
    discoveryState: () => oauthOf(id).discovery,
    invalidateCredentials: (scope) => (scope === 'all' ? void run("UPDATE mcp_servers SET oauth_json = '{}' WHERE id = ?", id) : saveOauth(id, { [scope]: undefined })),
  };
}

// The browser came back from the sign-in page: trade the code for tokens, then the next use connects with them.
export async function finishAuth(id: string, code: string, state: string) {
  const r = getServer(id);
  const p = pending.get(id);
  if (!r || !p || !state || p.state !== state) throw new Error('This sign-in link is out of date. Click Sign in again in Trev LLM.');
  pending.delete(id); // a code works once: a failed trade needs a new sign-in
  if ((await auth(oauthProvider(id), { serverUrl: r.url, authorizationCode: code })) !== 'AUTHORIZED') throw new Error('Sign-in did not finish');
  await disconnect(id);
}

function transportFor(r: McpRow) {
  if (r.transport === 'http')
    return new StreamableHTTPClientTransport(new URL(r.url), { requestInit: { headers: JSON.parse(r.headers_json) }, authProvider: oauthProvider(r.id) });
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

export function isLocalMcp(r: Pick<McpRow, 'transport' | 'url'>): boolean {
  if (r.transport !== 'http') return true;
  try {
    const h = new URL(r.url).hostname.toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || h.endsWith('.localhost');
  } catch {
    return false;
  }
}

// Every enabled server, started in the background as the app starts: the first chat would otherwise wait for all of
// them (an npx or uvx server takes seconds; Tavily 9 s here). In Local only mode only the ones on this computer.
export function warmMcp() {
  for (const s of listServers().filter((x) => x.enabled && !(localOnlyMode() && !isLocalMcp(x)))) void connect(s).catch(() => undefined); // a failure is tried again on use
}

// One shared connection per server, opened on first use; a failed attempt is forgotten so the next use retries.
export function connect(r: McpRow): Promise<Conn> {
  if (localOnlyMode() && !isLocalMcp(r)) return Promise.reject(new Error('Local only mode is on: remote MCP servers are blocked.'));
  // waiting on the user's sign-in: trying again would start a new one and break the link they have open
  if (pending.has(r.id)) return Promise.reject(new UnauthorizedError('Sign-in needed'));
  let p = conns.get(r.id);
  if (!p) {
    p = (async () => {
      const client = new Client({ name: 'web-genai', version: '1.0.0' });
      const transport = transportFor(r);
      let timer: NodeJS.Timeout | undefined;
      try {
        // listing its tools is in the time limit too: a server that starts and then never answers would hang every run
        const { tools } = (await Promise.race([
          client.connect(transport).then(() => client.listTools()),
          new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`Server did not start within ${CONNECT_TIMEOUT / 1000}s`)), CONNECT_TIMEOUT))),
        ])) as Awaited<ReturnType<Client['listTools']>>;
        const instructions = (client as { getInstructions?: () => string | undefined }).getInstructions?.()?.trim() || undefined;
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
        return { client, tools, instructions };
      } catch (err) {
        void client.close().catch(() => {});
        void transport.close().catch(() => {}); // a stdio server still starting when the time ran out: end its process too
        if (err instanceof UnauthorizedError) throw err;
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
  pending.delete(id);
  const c = await p?.catch(() => null);
  await c?.client.close().catch(() => {});
}

export async function disconnectRemoteMcp() {
  await Promise.all(listServers().filter((s) => !isLocalMcp(s)).map((s) => disconnect(s.id)));
}

export async function status(r: McpRow) {
  if (!r.enabled) return { state: 'off' as const, tools: [] };
  try {
    const { tools } = await connect(r);
    const off = offTools(r);
    return { state: 'ok' as const, tools: tools.map((t) => ({ name: t.name, description: t.description ?? '', enabled: !off.has(t.name) })) };
  } catch (err) {
    const signIn = err instanceof UnauthorizedError && pending.get(r.id)?.url;
    if (signIn) return { state: 'needs_auth' as const, authUrl: signIn, tools: [] };
    return { state: 'error' as const, error: (err as Error).message, tools: [] };
  }
}

// MCP results are content blocks; the model gets the text, other media is named but not inlined.
export function resultText(content: unknown): string {
  return (Array.isArray(content) ? content : [])
    .map((c: { type: string; text?: string; resource?: { text?: string; uri?: string } }) =>
      c.type === 'text' ? c.text : c.type === 'resource' ? (c.resource?.text ?? `[resource ${c.resource?.uri}]`) : `[${c.type} left out]`,
    )
    .join('\n');
}

// Close stdin of stdio servers on shutdown so they exit instead of lingering (Windows does not kill child processes for us).
process.on('exit', () => live.forEach((c) => void c.close().catch(() => {})));
// Ctrl+C / SIGTERM: index.ts waits on this before it exits, so each server gets to close properly.
export async function closeAllMcp() {
  const clients = [...live.values()];
  live.clear();
  conns.clear();
  await Promise.allSettled(clients.map((c) => c.close()));
}
