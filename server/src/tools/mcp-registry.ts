// Search of the official MCP Registry (registry.modelcontextprotocol.io), for Tools → MCP. The registry is fetched here, not
// by the browser: it sends no CORS headers, and local-only mode has to be able to stop it. Each entry is turned into what
// the add form needs (lib/mcp-presets.ts on the client): a command or URL, and the keys the user must give.

export type Secret = { label: string; env?: string; header?: string; prefix?: string; placeholder: string; optional?: boolean; plain?: boolean; link?: string };
export type Found = {
  id: string; // the registry's name, e.g. io.github.brave/brave-search-mcp-server
  name: string;
  by: string;
  about: string;
  icon?: string;
  link?: string;
  run: { transport: 'stdio'; command: string; args: string[] } | { transport: 'http'; url: string };
  secrets: Secret[];
};

type Input = { name: string; description?: string; isRequired?: boolean; isSecret?: boolean; value?: string };
type Entry = {
  server: {
    name: string;
    title?: string;
    description?: string;
    websiteUrl?: string;
    repository?: { url?: string };
    icons?: { src: string }[];
    remotes?: { type: string; url: string; headers?: Input[] }[];
    packages?: { registryType: string; identifier: string; transport?: { type: string }; environmentVariables?: Input[] }[];
  };
  _meta?: Record<string, { status?: string }>;
};

const REGISTRY = 'https://registry.modelcontextprotocol.io/v0/servers';
const https = (u?: string) => (u && /^https:\/\//i.test(u) ? u : undefined);

// io.github.brave/x -> brave; com.notion/mcp -> notion.com
export function byOf(name: string) {
  const ns = name.split('/')[0];
  const gh = /^io\.github\.(.+)$/i.exec(ns);
  return gh ? gh[1] : ns.split('.').reverse().join('.');
}

const label = (i: Input) => (i.description && i.description.length <= 60 ? i.description : i.name);

// One registry entry -> how to add it, or undefined when this app cannot run it: SSE-only or templated URLs, Docker
// images, .mcpb bundles, or a remote behind Smithery (it takes a Smithery key, not the service's own).
// shortcut: a package's runtime/package arguments are not passed; add them if a popular server needs them.
export function fromRegistry(e: Entry): Found | undefined {
  const s = e.server;
  const status = Object.values(e._meta ?? {}).find((m) => m?.status)?.status;
  if (status && status !== 'active') return undefined;
  const base = { id: s.name, name: (s.title || s.name.split('/').pop() || s.name).slice(0, 60), by: byOf(s.name), about: s.description ?? '', icon: https(s.icons?.[0]?.src), link: https(s.websiteUrl) ?? https(s.repository?.url) };
  const remote = s.remotes?.find((r) => r.type === 'streamable-http' && /^https:\/\//i.test(r.url) && !r.url.includes('{') && !/smithery/i.test(r.url));
  if (remote) {
    const secrets = (remote.headers ?? [])
      .filter((h) => !h.value || h.value.includes('{')) // a fixed value needs nothing from the user
      .map((h): Secret => ({ label: label(h), header: h.name, prefix: h.value?.split('{')[0] ?? (h.name.toLowerCase() === 'authorization' ? 'Bearer ' : ''), placeholder: h.name, optional: !h.isRequired, plain: h.isSecret === false }));
    return { ...base, run: { transport: 'http', url: remote.url }, secrets };
  }
  const pkg = s.packages?.find((p) => (p.registryType === 'npm' || p.registryType === 'pypi') && (p.transport?.type ?? 'stdio') === 'stdio');
  if (!pkg) return undefined;
  const run = pkg.registryType === 'npm' ? { transport: 'stdio' as const, command: 'npx', args: ['-y', pkg.identifier] } : { transport: 'stdio' as const, command: 'uvx', args: [pkg.identifier] };
  // only the required variables: many servers list a dozen optional settings
  const secrets = (pkg.environmentVariables ?? []).filter((v) => v.isRequired).map((v): Secret => ({ label: label(v), env: v.name, placeholder: v.name, plain: v.isSecret === false }));
  return { ...base, run, secrets };
}

// The registry matches its text against server names only, so "brave search" finds nothing where "brave" does.
export async function searchRegistry(q: string, signal?: AbortSignal): Promise<Found[]> {
  const url = `${REGISTRY}?search=${encodeURIComponent(q.trim())}&version=latest&limit=100`;
  const res = await fetch(url, { signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`The MCP Registry answered ${res.status}`);
  const { servers = [] } = (await res.json()) as { servers?: Entry[] };
  const seen = new Set<string>();
  const out: Found[] = [];
  for (const e of servers) {
    const f = e?.server?.name ? fromRegistry(e) : undefined;
    if (f && !seen.has(f.id)) {
      seen.add(f.id);
      out.push(f);
    }
  }
  // the registry also matches the maker's name ("brave" finds WeAreBraveLabs/domain-checker): servers named so go first
  const key = q.trim().toLowerCase();
  const named = (f: Found) => (f.name.toLowerCase().includes(key) || f.id.split('/').pop()!.toLowerCase().includes(key) ? 0 : 1);
  return out.sort((a, b) => named(a) - named(b)).slice(0, 40);
}
