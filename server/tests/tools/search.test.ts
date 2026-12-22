import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

// A page that stands in for DuckDuckGo's: its answer is set per test.
let ddg: { status: number; html: string } = { status: 200, html: '' };
let ddgCalls = 0;
const ddgServer = createServer((_req, res) => {
  ddgCalls++;
  res.writeHead(ddg.status, { 'content-type': 'text/html' }).end(ddg.html);
});
await once(ddgServer.listen(0, '127.0.0.1'), 'listening');

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
process.env.DDG_GAP_MS = '0';
process.env.DDG_URL = `http://127.0.0.1:${(ddgServer.address() as AddressInfo).port}/html/`;
const { db, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { disconnect } = await import('../../src/tools/mcp.ts');
const { buildToolset } = await import('../../src/tools/index.ts');
const { webTools } = await import('../../src/agent/web.ts');
const { tools } = await import('../../src/routes/tools.ts');

// An MCP server with two search tools (Tavily and Brave, say) and one that is not a search; each answers as set.
type Answer = { text: string; isError?: boolean };
const answers: Record<string, Answer> = {};
const calls: string[] = [];
const mcpHttp = createServer(async (req, res) => {
  const server = new McpServer({ name: 'fake', version: '1.0.0' });
  for (const name of ['tavily_search', 'brave_search', 'exa_search'])
    server.registerTool(name, { description: `searches the web (${name})`, inputSchema: { query: z.string() } }, async ({ query }) => {
      calls.push(`${name}:${query}`);
      const a = answers[name] ?? { text: `${name} found: ${query}` };
      return { content: [{ type: 'text', text: a.text }], isError: a.isError };
    });
  server.registerTool('make_slides', { description: 'makes slides', inputSchema: { topic: z.string() } }, async () => ({ content: [{ type: 'text', text: 'ok' }] }));
  const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await server.connect(t);
  await t.handleRequest(req, res);
});
await once(mcpHttp.listen(0, '127.0.0.1'), 'listening');
run("INSERT INTO mcp_servers (id, name, transport, url) VALUES ('m1', 'fake', 'http', ?)", `http://127.0.0.1:${(mcpHttp.address() as AddressInfo).port}/mcp`);

const app = express().use(express.json()).use('/api', tools);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : (err.status ?? 400)).json({ error: err.message })) as ErrorRequestHandler);
const api = app.listen(0, '127.0.0.1');
await once(api, 'listening');
const base = `http://127.0.0.1:${(api.address() as AddressInfo).port}/api`;
after(async () => {
  await disconnect('m1');
  api.close();
  ddgServer.close();
  mcpHttp.closeAllConnections();
  mcpHttp.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
const mcp = (tool: string, more: object = {}) => ({ type: 'mcp', id: `m1:${tool}`, server: 'm1', tool, param: 'query', ...more });
const DDG_ENGINE = { type: 'ddg', id: 'ddg' };
// the academic engines built in (tools/academic.ts) turned off: they would be added, on, to a list without them
const ACADEMIC_OFF = ['semanticscholar', 'arxiv', 'openalex', 'crossref', 'pubmed'].map((id) => ({ type: 'academic', id, enabled: false }));
async function engines(web: object[], news: object[] = []) {
  const r = await call('PUT', '/search', { web, news, academic: ACADEMIC_OFF });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}
const statusOf = async (id: string, kind = 'web') => ((await call('GET', '/search')).data.engines[kind] as { id: string; status: { label: string } }[]).find((e) => e.id === id)!.status.label;
const search = (query: string, kind?: string) => {
  const entry = new Map(webTools('all')).get('web_search')!;
  return entry.run({ query, ...(kind && { kind }) }, new AbortController().signal);
};
const RESULTS = '<a class="result__a" href="https://example.com/a">Trang A</a><a class="result__snippet">dòng của A</a>';

beforeEach(() => {
  for (const k of Object.keys(answers)) delete answers[k];
  calls.length = 0;
  ddgCalls = 0;
  ddg = { status: 200, html: RESULTS };
});

test('search: one out of credit (402-like) hands over to the next, and is skipped until tomorrow', async () => {
  await engines([mcp('tavily_search'), mcp('brave_search'), DDG_ENGINE]);
  answers.tavily_search = { text: 'Error 402: your plan has run out of credits', isError: true };
  let r = await search('cache ram');
  assert.equal(r.ok, true);
  assert.match(r.text, /^Searched with fake \/ brave_search \(fake \/ tavily_search: out of quota until tomorrow\)\.\n\nbrave_search found: cache ram/);
  assert.deepEqual(calls, ['tavily_search:cache ram', 'brave_search:cache ram']);
  assert.equal(await statusOf('m1:tavily_search'), 'Out until tomorrow');

  calls.length = 0;
  r = await search('again');
  assert.deepEqual(calls, ['brave_search:again']); // not asked again today
  assert.match(r.text, /tavily_search: out of quota until/);
  assert.equal(ddgCalls, 0);
});

test('search: a refused key is skipped until the list is saved again; a passing failure is not remembered', async () => {
  await engines([mcp('tavily_search'), mcp('brave_search'), DDG_ENGINE]);
  answers.tavily_search = { text: '401 Unauthorized: invalid API key', isError: true };
  answers.brave_search = { text: 'connection reset by peer', isError: true };
  const r = await search('q1');
  assert.match(r.text, /^Searched with DuckDuckGo \(fake \/ tavily_search: its key was refused; fake \/ brave_search: failed \(connection reset by peer\)\)\.\n\n1\. Trang A\n   https:\/\/example\.com\/a\n   dòng của A$/);
  assert.equal(await statusOf('m1:tavily_search'), 'Key refused');

  calls.length = 0;
  delete answers.brave_search;
  await search('q2');
  assert.deepEqual(calls, ['brave_search:q2']); // refused: skipped; the passing failure: asked again
  // saved again (the person fixed the key): tried again
  await engines([mcp('tavily_search'), mcp('brave_search'), DDG_ENGINE]);
  delete answers.tavily_search;
  calls.length = 0;
  assert.match((await search('q3')).text, /^Searched with fake \/ tavily_search\./);
});

test('search: a daily limit stops an engine for the day; the count shows', async () => {
  await engines([mcp('exa_search', { daily: 2 }), DDG_ENGINE]); // an engine no other test uses: its count starts at 0
  await search('a');
  await search('b');
  assert.equal(await statusOf('m1:exa_search'), '2/2 today');
  const r = await search('c');
  assert.deepEqual(calls, ['exa_search:a', 'exa_search:b']);
  assert.match(r.text, /^Searched with DuckDuckGo \(fake \/ exa_search: its daily limit of 2 is used\)/);
  await engines([mcp('exa_search', { daily: 2 }), DDG_ENGINE]); // saving again does not reset the day's count
  assert.equal(await statusOf('m1:exa_search'), '2/2 today');
});

test('search: DuckDuckGo blocked moves on; nothing found tries one more and stops; all failing lists each reason', async () => {
  await engines([DDG_ENGINE, mcp('tavily_search')]);
  ddg = { status: 403, html: 'blocked' };
  assert.match((await search('x')).text, /^Searched with fake \/ tavily_search \(DuckDuckGo: failed \(DuckDuckGo answered 403\)\)/);
  ddg = { status: 200, html: '<p>Are you a robot?</p>' };
  assert.match((await search('x')).text, /DuckDuckGo: failed \(no results could be read from its page/);
  // its "anomaly" page: left alone for 10 minutes, not asked again meanwhile
  ddg = { status: 202, html: '<div class="anomaly-modal__modal">Unfortunately, bots use DuckDuckGo too.</div>' };
  assert.match((await search('x')).text, /DuckDuckGo: out of quota for 10 minutes\)/);
  ddgCalls = 0;
  ddg = { status: 200, html: RESULTS };
  assert.match((await search('x')).text, /DuckDuckGo: out of quota until/);
  assert.equal(ddgCalls, 0);

  // nothing found by two: the third is not asked
  await engines([mcp('tavily_search'), mcp('brave_search'), DDG_ENGINE]);
  answers.tavily_search = { text: '' };
  answers.brave_search = { text: '' };
  calls.length = 0;
  ddgCalls = 0;
  let r = await search('nothing');
  assert.equal(r.ok, false);
  assert.equal(ddgCalls, 0);
  assert.match(r.text, /fake \/ tavily_search: nothing found; fake \/ brave_search: nothing found/);

  // every one fails: one line with each reason
  answers.tavily_search = { text: 'rate limit exceeded', isError: true };
  answers.brave_search = { text: 'Forbidden', isError: true };
  ddg = { status: 500, html: '' };
  r = await search('fail');
  assert.equal(r.ok, false);
  assert.equal(r.text, 'The search gave nothing for "fail". fake / tavily_search: out of quota until tomorrow; fake / brave_search: its key was refused; DuckDuckGo: failed (DuckDuckGo answered 500).');
});

test('search: the kinds offered are those with an engine on; MCP tools in a list are hidden from direct calls only when web_search is there', async () => {
  await engines([DDG_ENGINE, mcp('tavily_search', { hide: false })], [mcp('brave_search')]);
  const def = (new Map(webTools('all')).get('web_search')!.def as unknown as { function: { parameters: { properties: Record<string, { enum?: string[] }> } } }).function.parameters.properties;
  assert.deepEqual(def.kind.enum, ['web', 'news']);
  const r = await search('tin mới', 'news');
  assert.match(r.text, /^Searched with fake \/ brave_search\./);

  const names = async (search: boolean) => (await buildToolset(false, undefined, true, undefined, search)).defs.map((d) => ('function' in d ? d.function.name : ''));
  assert.deepEqual((await names(true)).filter((n) => n.startsWith('mcp__')).sort(), ['mcp__fake__exa_search', 'mcp__fake__make_slides', 'mcp__fake__tavily_search']); // brave is hidden; tavily is shown (hide off)
  assert.equal((await names(false)).filter((n) => n.startsWith('mcp__')).length, 4); // a chat without web_search keeps them all

  // only DuckDuckGo: one kind, no kind argument
  await engines([DDG_ENGINE]);
  assert.equal((new Map(webTools('all')).get('web_search')!.def as unknown as { function: { parameters: { properties: Record<string, unknown> } } }).function.parameters.properties.kind, undefined);
});

test('search settings: the MCP tools offered, search-like first, with the query argument guessed; bad lists refused', async () => {
  const { candidates } = (await call('GET', '/search/live')).data as { candidates: { tool: string; param: string }[] };
  assert.deepEqual(candidates.map((c) => [c.tool, c.param]), [['tavily_search', 'query'], ['brave_search', 'query'], ['exa_search', 'query'], ['make_slides', 'topic']]);
  for (const web of [[DDG_ENGINE, DDG_ENGINE], [mcp('x', { server: 'gone' })], [{ type: 'mcp', id: 'm1:y', server: 'm1', tool: 'y' }], Array.from({ length: 21 }, (_, i) => mcp(`t${i}`))])
    assert.equal((await call('PUT', '/search', { web, news: [], academic: [] })).status, 400, JSON.stringify(web).slice(0, 80));
});

test('linksIn preserves long Tavily/Exa content for Deep Research and omits short snippets', async () => {
  const { linksIn } = await import('../../src/tools/search.ts');
  const para = 'Cache coherence ensures that multiple processor caches maintain a consistent view of shared memory across cores. '.repeat(4);
  const longRaw = `# Coherence Guide\n\n${para}\n\n${para}`;
  const jsonOut = JSON.stringify({
    results: [
      { title: 'Coherence Guide', url: 'https://docs.example.org/cache', snippet: 'Short summary', raw_content: longRaw },
      { title: 'Tiny Hit', url: 'https://docs.example.org/tiny', content: 'Too short to skip fetch.' },
    ],
  });
  const parsed = linksIn(jsonOut);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].snippet, 'Short summary');
  assert.ok(parsed[0].content && parsed[0].content.includes('\n\n'));
  assert.equal(parsed[1].content, undefined);

  const plainOut = [
    'Title: Multi-line Text Article',
    'URL: https://docs.example.org/plain',
    `Content: ${para}`,
    para,
    '',
    'Title: Next Article',
    'URL: https://docs.example.org/next',
  ].join('\n');
  const plainParsed = linksIn(plainOut);
  assert.equal(plainParsed.length, 2);
  assert.ok(plainParsed[0].content && plainParsed[0].content.length >= 400);
  assert.equal(plainParsed[1].content, undefined);
});

test('linksIn reads Tavily and Exa blocks whole: links and lines inside a page are not results', async () => {
  const { linksIn } = await import('../../src/tools/search.ts');
  const page = `Intro line.\n\nSee https://other.example/x and [docs](https://other.example/y).\n${'A sentence long enough to count as a real paragraph of the page. '.repeat(12)}\nAuthor: kept, it is the page's own line`;
  const tavily = `Request ID: r1\nDetailed Results:\n\nTitle: Page A\nID: abc\nURL: https://a.example/1\nContent: a short part\nRaw Content: ${page}\nFavicon: https://a.example/f.ico\n\nTitle: Page B\nID: def\nURL: https://b.example/2\nContent: about b`;
  const t = linksIn(tavily);
  assert.deepEqual(t.map((f) => [f.title, f.url, f.snippet]), [['Page A', 'https://a.example/1', 'a short part'], ['Page B', 'https://b.example/2', 'about b']]);
  assert.match(t[0].content!, /^Intro line\.[\s\S]*other\.example\/y[\s\S]*Author: kept, it is the page's own line$/);
  const exa = linksIn(`Title: Post\nURL: https://e.example/p\nPublished: 2026-01-02\nAuthor: N/A\nHighlights:\n${page}\n\n---\n\nTitle: N/A\nURL: https://e.example/q\nPublished: N/A\nAuthor: N/A\nText: short`);
  assert.deepEqual(exa.map((f) => [f.title, f.url]), [['Post', 'https://e.example/p'], ['e.example', 'https://e.example/q']]);
  assert.match(exa[0].content!, /^Intro line\./);
  assert.equal(exa[1].snippet, 'short');
});
