import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { isAdded, MCP_GROUPS, MCP_PRESETS, presetOf, registryPreset } from '../../src/lib/mcp-presets.ts';

const s = (command: string, args: string[] = [], url = '') => ({ command, args, url });

test('a saved server is told by what it runs or connects to, whatever it was named', () => {
  assert.equal(presetOf(s('', [], 'https://mcp.exa.ai/mcp'))?.id, 'exa');
  assert.equal(presetOf(s('npx', ['-y', 'mcp-remote', 'https://mcp.tavily.com/mcp/']))?.id, 'tavily');
  assert.equal(presetOf(s('C:/Users/x/Scripts/uvx.exe', ['duckduckgo-mcp-server']))?.id, 'duckduckgo');
  assert.equal(presetOf(s('npx', ['-y', '@playwright/mcp@latest', '--browser=msedge']))?.id, 'playwright');
  assert.equal(presetOf(s('', [], 'https://mcp.firecrawl.dev/v2/mcp'))?.id, 'firecrawl');
  assert.equal(presetOf(s('npx', ['-y', 'mcp-remote', 'https://mcp.parallel.ai/mcp']))?.id, 'parallel'); // through mcp-remote too
  assert.equal(presetOf(s('npx', ['-y', 'mcp-remote', 'https://mcp.example.org/mcp'])), undefined); // not in the list: a custom one
});

test('every preset is well formed: a known group, one way to run, a key where the server reads it', () => {
  const groups = new Set(MCP_GROUPS.map(([g]) => g));
  assert.equal(new Set(MCP_PRESETS.map((p) => p.id)).size, MCP_PRESETS.length);
  for (const p of MCP_PRESETS) {
    assert.ok(groups.has(p.group), p.id);
    assert.ok(p.match.length, p.id);
    if (p.run.transport === 'http') assert.match(p.run.url, /^https:\/\//, p.id);
    if (p.secret) assert.ok(p.run.transport === 'http' ? p.secret.header : p.secret.env || p.secret.arg, `${p.id}: a header for http, an env var or argument for stdio`);
    assert.equal(presetOf(p.run.transport === 'http' ? s('', [], p.run.url) : s(p.run.command, p.run.args))?.id, p.id, `${p.id} is found again once added`);
  }
});

test('a registry server becomes a preset for the add form, and is known once added', () => {
  const run = { transport: 'stdio' as const, command: 'npx', args: ['-y', '@brave/brave-search-mcp-server'] };
  const p = registryPreset({ id: 'io.github.brave/brave-search-mcp-server', name: 'Brave', by: 'brave', about: 'Search', run, secrets: [{ label: 'Key', env: 'BRAVE_API_KEY', placeholder: 'k' }] });
  assert.equal(p.id, 'registry:io.github.brave/brave-search-mcp-server');
  assert.equal(p.secrets?.[0].env, 'BRAVE_API_KEY');
  assert.equal(isAdded(run, [s('npx', ['-y', '@brave/brave-search-mcp-server'])]), true);
  assert.equal(isAdded(run, [s('npx', ['-y', 'other'])]), false);
  assert.equal(isAdded({ transport: 'http', url: 'https://mcp.linear.app/mcp' }, [s('', [], 'https://mcp.linear.app/mcp')]), true);
});

test('every preset picture is in logos.json, and every picture there is used', () => {
  const logos = JSON.parse(readFileSync(new URL('../../src/components/mcp/logos.json', import.meta.url), 'utf8')) as Record<string, string>;
  const used = MCP_PRESETS.flatMap((p) => (p.icon ? [p.icon] : []));
  for (const key of used) assert.match(logos[key] ?? '', /^data:image\/(svg\+xml,|webp;base64,)/, key);
  assert.deepEqual(Object.keys(logos).filter((k) => !used.includes(k)), []);
});
