import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byOf, fromRegistry } from '../../src/tools/mcp-registry.ts';

const entry = (server: object, status = 'active') => ({ server: { name: 'io.github.acme/thing', ...server }, _meta: { 'io.modelcontextprotocol.registry/official': { status } } });

test('an npm package runs with npx, a PyPI one with uvx, and only required variables are asked for', () => {
  const brave = fromRegistry(
    entry({
      name: 'io.github.brave/brave-search-mcp-server',
      repository: { url: 'https://github.com/brave/brave-search-mcp-server' },
      packages: [{ registryType: 'npm', identifier: '@brave/brave-search-mcp-server', transport: { type: 'stdio' }, environmentVariables: [
        { name: 'BRAVE_API_KEY', description: 'Your API key for the service', isRequired: true, isSecret: true },
        { name: 'BRAVE_LOG_LEVEL', isRequired: false },
      ] }],
    }),
  )!;
  assert.deepEqual(brave.run, { transport: 'stdio', command: 'npx', args: ['-y', '@brave/brave-search-mcp-server'] });
  assert.deepEqual(brave.secrets.map((s) => [s.env, s.label, s.plain]), [['BRAVE_API_KEY', 'Your API key for the service', false]]);
  assert.equal(brave.by, 'brave');
  assert.equal(brave.name, 'brave-search-mcp-server');
  assert.equal(brave.link, 'https://github.com/brave/brave-search-mcp-server');
  assert.deepEqual(fromRegistry(entry({ packages: [{ registryType: 'pypi', identifier: 'arxiv-mcp-server' }] }))!.run, { transport: 'stdio', command: 'uvx', args: ['arxiv-mcp-server'] });
});

test('a remote is preferred, its header template gives the prefix, and what this app cannot run is left out', () => {
  const c7 = fromRegistry(
    entry({
      name: 'io.github.upstash/context7',
      title: 'Context7',
      icons: [{ src: 'https://example.com/icon.png' }],
      remotes: [{ type: 'streamable-http', url: 'https://mcp.context7.com/mcp', headers: [{ name: 'Authorization', isSecret: true }] }],
      packages: [{ registryType: 'npm', identifier: '@upstash/context7-mcp' }],
    }),
  )!;
  assert.deepEqual(c7.run, { transport: 'http', url: 'https://mcp.context7.com/mcp' });
  assert.deepEqual(c7.secrets.map((s) => [s.header, s.prefix, s.optional]), [['Authorization', 'Bearer ', true]]);
  assert.equal(c7.icon, 'https://example.com/icon.png');
  const keyed = fromRegistry(entry({ remotes: [{ type: 'streamable-http', url: 'https://x.dev/mcp', headers: [{ name: 'X-Key', value: 'Token {key}', isRequired: true }] }] }))!;
  assert.deepEqual(keyed.secrets.map((s) => [s.prefix, s.optional]), [['Token ', false]]);

  assert.equal(fromRegistry(entry({ remotes: [{ type: 'sse', url: 'https://x.dev/sse' }] })), undefined);
  assert.equal(fromRegistry(entry({ remotes: [{ type: 'streamable-http', url: 'https://{region}.x.dev/mcp' }] })), undefined);
  assert.equal(fromRegistry(entry({ remotes: [{ type: 'streamable-http', url: 'https://server.smithery.ai/x/mcp' }] })), undefined);
  assert.equal(fromRegistry(entry({ packages: [{ registryType: 'oci', identifier: 'ghcr.io/x/y:1' }] })), undefined);
  assert.equal(fromRegistry(entry({ packages: [{ registryType: 'npm', identifier: 'x' }] }, 'deleted')), undefined);
});

test('who made it, from the reverse-domain name', () => {
  assert.equal(byOf('com.notion/mcp'), 'notion.com');
  assert.equal(byOf('com.figma.mcp/mcp'), 'mcp.figma.com');
  assert.equal(byOf('io.github.GLips/Figma-Context-MCP'), 'GLips');
});
