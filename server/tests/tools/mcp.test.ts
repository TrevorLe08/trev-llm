import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { connect, disconnect, finishAuth, getServer, isLocalMcp, status } = await import('../../src/tools/mcp.ts');
const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');
const { db, run } = await import('../../src/core/db.ts');
const { PLAN_KEY, approvalKey, buildToolset, deferTools, MCP_LAZY, runTool, withEntries } = await import('../../src/tools/index.ts');
type Toolset = import('../../src/tools/index.ts').Toolset;
type Entry = import('../../src/tools/index.ts').Entry;
const { tools: toolsRoutes } = await import('../../src/routes/tools.ts');

// A tiny OAuth-protected MCP server: 401 without the token, discovery, registration, token exchange.
let verifierSent = '';
const http = createServer(async (req, res) => {
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const json = (body: unknown, code = 200) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  const body = async () => {
    let s = '';
    for await (const c of req) s += c;
    return s;
  };
  if (req.url === '/mcp') {
    if (req.headers.authorization !== 'Bearer tok') {
      res.writeHead(401, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` }).end();
      return;
    }
    const server = new McpServer({ name: 'test', version: '1.0.0' });
    server.registerTool('ping', { description: 'answers pong', annotations: { readOnlyHint: true } }, async () => ({ content: [{ type: 'text', text: 'pong' }] }));
    server.registerTool('echo', { description: 'says it back' }, async () => ({ content: [{ type: 'text', text: 'echo' }] }));
    const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(t);
    await t.handleRequest(req, res);
    return;
  }
  if (req.url === '/.well-known/oauth-protected-resource') return json({ resource: `${base}/mcp`, authorization_servers: [base] });
  if (req.url === '/.well-known/oauth-authorization-server')
    return json({
      issuer: base,
      authorization_endpoint: `${base}/authorize`,
      token_endpoint: `${base}/token`,
      registration_endpoint: `${base}/register`,
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'],
    });
  if (req.url === '/register') return json({ ...JSON.parse(await body()), client_id: 'c1' }, 201);
  if (req.url === '/token') {
    const f = new URLSearchParams(await body());
    if (f.get('code') !== 'the-code') return json({ error: 'invalid_grant' }, 400);
    verifierSent = f.get('code_verifier') ?? '';
    return json({ access_token: 'tok', token_type: 'Bearer', refresh_token: 'r1' });
  }
  res.writeHead(404).end();
});
await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;

after(async () => {
  await Promise.all(['s1', 's2', 's3', 's4', 's-loc', 's-rem'].map((id) => disconnect(id)));
  http.closeAllConnections();
  http.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('an OAuth server shows needs_auth with a stable sign-in link, then ok after the callback', async () => {
  run("INSERT INTO mcp_servers (id, name, transport, url) VALUES ('s1', 'oauth', 'http', ?)", url);
  const row = () => getServer('s1')!;

  const first = await status(row());
  assert.equal(first.state, 'needs_auth');
  const link = new URL(first.authUrl!);
  assert.equal(link.pathname, '/authorize');
  assert.equal(link.searchParams.get('client_id'), 'c1');
  assert.ok(link.searchParams.get('code_challenge'));
  // asking again while the user signs in must not start a new sign-in (that would break the open link)
  assert.equal((await status(row())).authUrl, first.authUrl);

  await assert.rejects(finishAuth('s1', 'the-code', 'wrong-state'), /out of date/);
  await finishAuth('s1', 'the-code', link.searchParams.get('state')!);
  assert.equal(verifierSent, JSON.parse(row().oauth_json).verifier);

  const ok = await status(row());
  assert.equal(ok.state, 'ok');
  assert.deepEqual(ok.tools.map((t) => t.name), ['ping', 'echo']);

  // a restart only has what is in the database
  await disconnect('s1');
  assert.equal(JSON.parse(row().oauth_json).tokens.access_token, 'tok');
  assert.equal((await status(row())).state, 'ok');
});

test('until a plan-first plan is approved, a tool its server marks read-only follows the approval mode; the others wait for the plan', async () => {
  run("INSERT INTO mcp_servers (id, name, transport, url, oauth_json) VALUES ('s4', 'ro', 'http', ?, ?)", url, JSON.stringify({ tokens: { access_token: 'tok', token_type: 'Bearer' } }));
  after(() => disconnect('s4'));
  const keys = async (approval: 'ask' | 'all', mustPlan: boolean) => {
    const ts = await buildToolset({ approval, mustPlan });
    return ['ping', 'echo'].map((n) => approvalKey(ts, { id: n, name: `mcp__ro__${n}`, args: '{}' } as Parameters<typeof approvalKey>[1]));
  };
  assert.deepEqual(await keys('ask', true), ['mcp__ro__ping', `${PLAN_KEY}mcp__ro__echo`]);
  assert.deepEqual(await keys('all', true), [null, `${PLAN_KEY}mcp__ro__echo`]);
  assert.deepEqual(await keys('all', false), [null, null]);
  assert.deepEqual(await keys('ask', false), ['mcp__ro__ping', 'mcp__ro__echo']);
});

test('a tool switched off is not offered to the model, and comes back when switched on', async () => {
  // its own server, signed in already (a token kept from before), so the test runs without the one above
  run("INSERT INTO mcp_servers (id, name, transport, url, oauth_json) VALUES ('s2', 'switch', 'http', ?, ?)", url, JSON.stringify({ tokens: { access_token: 'tok', token_type: 'Bearer' } }));
  after(() => disconnect('s2'));
  const mcpNames = async () => (await buildToolset()).defs.flatMap((d) => ('function' in d && d.function.name.startsWith('mcp__switch__') ? [d.function.name] : []));
  assert.deepEqual(await mcpNames(), ['mcp__switch__ping', 'mcp__switch__echo']);

  const app = express().use(express.json()).use('/api', toolsRoutes).listen(0, '127.0.0.1');

  await once(app, 'listening');
  const put = (body: object) =>
    fetch(`http://127.0.0.1:${(app.address() as AddressInfo).port}/api/mcp/s2/tools`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  after(() => app.close());

  await put({ enabled: false }); // all off
  assert.deepEqual(await mcpNames(), []);
  await put({ tool: 'echo', enabled: true });
  assert.deepEqual(await mcpNames(), ['mcp__switch__echo']);
  assert.deepEqual((await status(getServer('s2')!)).tools.map((t) => [t.name, t.enabled]), [['ping', false], ['echo', true]]);

  await put({ tool: 'ping', enabled: true });
  assert.deepEqual(await mcpNames(), ['mcp__switch__ping', 'mcp__switch__echo']);
});

test('past the size limit, MCP tools are sent as a name and a line, and tool_schema gives their arguments', async () => {
  run("INSERT INTO mcp_servers (id, name, transport, url, oauth_json) VALUES ('s3', 'lazy', 'http', ?, ?)", url, JSON.stringify({ tokens: { access_token: 'tok', token_type: 'Bearer' } }));
  const fns = (ts: Awaited<ReturnType<typeof buildToolset>>) => ts.defs.flatMap((d) => ('function' in d ? [d.function] : []));
  assert.ok(!(await buildToolset()).entries.has('tool_schema')); // tiny schemas: sent whole
  MCP_LAZY.chars = -1;
  const ts = await buildToolset().finally(() => (MCP_LAZY.chars = 4000));
  after(() => Promise.all(['s1', 's2', 's3', 's4'].map((id) => disconnect(id)))); // buildToolset connected every server again
  const ping = fns(ts).find((f) => f.name === 'mcp__lazy__ping')!;
  assert.equal(ping.description, '[MCP lazy] answers pong Arguments: call tool_schema first.');
  assert.deepEqual(ping.parameters, { type: 'object', properties: {}, additionalProperties: true });
  assert.ok(fns(ts).some((f) => f.name === 'tool_schema'));
  const schema = ts.entries.get('tool_schema')!;
  const r = await schema.run({ tools: ['mcp__lazy__echo', 'mcp__nope'] }, new AbortController().signal);
  assert.equal(r.ok, true);
  assert.match(r.text, /^mcp__lazy__echo: \[MCP lazy\] says it back\nArguments \(JSON schema\): \{/);
  assert.match(r.text, /No tool named mcp__nope\.$/);
  assert.equal((await schema.run({ tools: ['x'] }, new AbortController().signal)).ok, false);
  // the call itself still runs, against the full schema kept on the entry
  assert.equal((await ts.entries.get('mcp__lazy__ping')!.run({}, new AbortController().signal)).text, 'pong');
});

test('the app\'s own heavy tools are sent as a line until their arguments are read', async () => {
  const entry = (name: string, about: string): [string, Entry] => [
    name,
    { def: { type: 'function', function: { name, description: about, parameters: { type: 'object', properties: { kind: { type: 'string' } }, required: ['kind'] } } }, approvalKey: () => name, run: async (a) => ({ ok: true, text: `made ${String(a.kind)}` }) },
  ];
  const make = (about: string) => withEntries(null, [entry('ws_read', about), entry('studio_create', about)])!;
  const names = (ts: Toolset) => ts.defs.map((d) => ('function' in d ? d.function.name : ''));
  const signal = new AbortController().signal;

  const small = make('Makes a thing.');
  deferTools(small);
  assert.deepEqual(names(small), ['ws_read', 'studio_create']); // too little to save

  const ts = make(`Makes a thing. ${'More rules about it. '.repeat(200)}`);
  const [read] = ts.defs;
  deferTools(ts);
  assert.deepEqual(names(ts), ['ws_read', 'studio_create', 'tool_schema']);
  assert.equal(ts.defs[0], read); // reading files is never deferred
  assert.ok(JSON.stringify(ts.defs[1]).length < 500);

  // called blind: nobody is asked to approve it, and the refusal brings the arguments; then it runs
  const c = (name: string, args: object) => ({ id: '1', name, args: JSON.stringify(args), status: 'pending' as const });
  assert.equal(approvalKey(ts, c('studio_create', {})), null);
  const blind = await runTool(ts, c('studio_create', {}), signal);
  assert.equal(blind.ok, false);
  assert.match(blind.text, /Missing kind[\s\S]*More rules about it[\s\S]*Arguments \(JSON schema\): .*"kind"/);
  assert.match((await runTool(ts, c('tool_schema', { tools: ['studio_create'] }), signal)).text, /^studio_create: Makes a thing[\s\S]*"required":\["kind"\]/);
  assert.equal(approvalKey(ts, c('studio_create', { kind: 'quiz' })), 'studio_create');
  assert.equal((await runTool(ts, c('studio_create', { kind: 'quiz' }), signal)).text, 'made quiz');
});

test('localOnly blocks remote HTTP MCP servers in connect and buildToolset while keeping local ones', async (t) => {
  assert.equal(isLocalMcp({ transport: 'stdio', url: '' }), true);
  assert.equal(isLocalMcp({ transport: 'http', url: 'http://127.0.0.1:8080/mcp' }), true);
  assert.equal(isLocalMcp({ transport: 'http', url: 'http://localhost:8080/mcp' }), true);
  assert.equal(isLocalMcp({ transport: 'http', url: 'https://mcp.example.com/sse' }), false);

  run("INSERT INTO mcp_servers (id, name, transport, url) VALUES ('s-rem', 'remote', 'http', 'https://mcp.example.com/mcp')");
  run("INSERT INTO mcp_servers (id, name, transport, url, oauth_json) VALUES ('s-loc', 'localhttp', 'http', ?, ?)", url, JSON.stringify({ tokens: { access_token: 'tok', token_type: 'Bearer' } }));
  t.after(async () => {
    setLocalOnlyMode(false);
    await disconnect('s-loc');
    await disconnect('s-rem');
    run("DELETE FROM mcp_servers WHERE id IN ('s-rem', 's-loc')");
  });

  // localOnly=true on buildToolset filters out remote HTTP MCP servers (even if app-wide localOnlyMode is off)
  const tsLocalOnly = await buildToolset(false, undefined, true, undefined, false, true);
  assert.ok(!tsLocalOnly.defs.some((d) => 'function' in d && d.function.name.startsWith('mcp__remote__')));
  assert.ok(tsLocalOnly.defs.some((d) => 'function' in d && d.function.name.startsWith('mcp__localhttp__')));

  // app-wide localOnlyMode blocks connect() to remote HTTP MCP servers
  setLocalOnlyMode(true);
  await assert.rejects(connect(getServer('s-rem')!), /Local only mode is on/);
  const loc = await connect(getServer('s-loc')!);
  assert.ok(loc.tools.some((x) => x.name === 'ping'));
});
