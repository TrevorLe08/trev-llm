import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

// "The web": a search page that stands in for DuckDuckGo's (three results a search, one of them a junk site and one the
// same page under another address), and the pages it names, each with a menu, a sidebar and its words in <main>.
const searched: string[] = [];
const read: string[] = [];
let mcpSearchPayload: string | null = null;
const slug = (q: string) => q.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const site = http.createServer(async (req, res) => {
  const u = new URL(req.url!, 'http://x');
  if (u.pathname === '/mcp') {
    const srv = new McpServer({ name: 'tavily-mock', version: '1.0.0' });
    srv.registerTool('tavily_search', { description: 'search', inputSchema: { query: z.string() } }, async () => ({
      content: [{ type: 'text', text: mcpSearchPayload ?? '[]' }],
    }));
    const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await srv.connect(t);
    return void (await t.handleRequest(req, res));
  }
  if (u.pathname === '/s2/paper/search') {
    return void res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        data: [
          {
            title: 'Paywalled Transformer Study',
            authors: [{ name: 'An Nguyen' }],
            year: 2025,
            venue: 'IEEE Access',
            externalIds: { DOI: '10.1109/test.1' },
            url: `${base()}/blocked.html`,
            openAccessPdf: null,
            abstract: 'This study evaluates Vietnamese retrieval benchmarks with dense embeddings and shows 18% MRR improvement.',
            citationCount: 12,
          },
          {
            title: 'Open Retrieval Paper',
            authors: [{ name: 'Binh Tran' }],
            year: 2025,
            venue: 'ACL',
            externalIds: {},
            url: `${base()}/p/open-paper.html`,
            openAccessPdf: { url: `${base()}/open.pdf` },
            abstract: 'An open paper.',
            citationCount: 5,
          },
        ],
      }),
    );
  }
  if (u.pathname === '/arxiv') {
    return void res.writeHead(200, { 'content-type': 'application/xml' }).end('<feed xmlns="http://www.w3.org/2005/Atom"></feed>');
  }
  if (u.pathname === '/open.pdf') {
    const s = 'BT /F1 12 Tf 72 720 Td (Full open PDF text of paper two.) Tj ET';
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>',
      `<< /Length ${s.length} >>\nstream\n${s}\nendstream`,
    ];
    let out = '%PDF-1.4\n';
    const at: number[] = [];
    objs.forEach((o, i) => {
      at.push(out.length);
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return void res.writeHead(200, { 'content-type': 'application/pdf' }).end(Buffer.from(out, 'latin1'));
  }
  if (u.pathname === '/blocked.html') {
    read.push(u.pathname);
    return void res.writeHead(403, { 'content-type': 'text/plain' }).end('Forbidden');
  }
  if (u.pathname === '/html/') {
    const q = u.searchParams.get('q') ?? '';
    searched.push(q);
    const r = (href: string, title: string) => `<a class="result__a" href="${href}">${title}</a><a class="result__snippet">about ${title}</a>`;
    return void res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(r(`${base()}/p/${slug(q)}.html`, `Page on ${q}`) + r('https://www.scribd.com/document/1', `Scribd ${q}`) + r(`${base()}/shared.html?utm_source=${slug(q)}`, 'Shared page'));
  }
  if (u.pathname.startsWith('/p/') || u.pathname.startsWith('/copy/') || u.pathname === '/shared.html') {
    read.push(u.pathname);
    // each page its own words (a copy those of the page it copies), so that none is taken for another
    const own = Array.from({ length: 150 }, (_, k) => `${u.pathname.replace('/copy/', '/p/')} ${k}`).join(' ');
    return void res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end(`<html><head><title>${u.pathname}</title></head><body><header>Menu Home About</header><aside>Related posts</aside><main><h1>Học máy</h1><p>Học máy là một lĩnh vực của trí tuệ nhân tạo. ${own}</p></main><div>Cookie banner</div></body></html>`);
  }
  if (u.pathname === '/menu.html')
    return void res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end(`<html><body><main><h1>Cục</h1><ul>${['Trang chủ', 'Đăng nhập', 'Thủ tục hành chính', 'Liên hệ'].map((x) => `<li><a href="/${slug(x)}">${x}</a></li>`).join('')}</ul><p>Đây là dữ liệu cấp số đăng ký lưu hành gốc theo các quyết định cấp lưu hành</p></main></body></html>`);
  res.writeHead(404).end();
});
await once(site.listen(0, '127.0.0.1'), 'listening');
const base = () => `http://127.0.0.1:${(site.address() as AddressInfo).port}`;

// OpenAI-compatible mock: the answer depends on what is asked.
type Msg = { role: string; content: string };
let suggestAsks = 0;
const planAsks: string[] = [];
let plan = { title: 'Học máy', questions: [1, 2, 3].map((i) => ({ question: `Câu ${i}?`, searches: [`q${i}a`, `q${i}b`] })) };
const reportPrompts: string[] = [];
const reply = (m: Msg[]) => {
  const ask = m.at(-1)!.content;
  if (ask.includes('Choose up to')) return { summary: 'Các trang nói về học máy.', picks: [{ n: 2, about: 'the second' }, { n: 1, about: 'the first' }, { n: 99 }] };
  if (ask.includes('Suggest 4 web searches')) return (suggestAsks++, { searches: ['cache coherence', 'cache coherence', 'TLB'] });
  if (ask.includes('Plan a research report on: Apple\n') && ask.includes('{"ask"')) return { ask: ['The fruit or the company?'] };
  if (ask.includes('Plan a research report')) return (planAsks.push(ask), plan);
  if (ask.includes('short searches for a search engine')) return { queries: ['machine learning basics', 'hoc may co ban'] };
  if (ask.includes('Which of the questions')) return { searches: ['gap one', 'gap two', 'gap three'] };
  if (ask.includes('Write a research report')) return (reportPrompts.push(ask), { report: `Học máy giúp máy học từ dữ liệu [1].\n\n## Câu 1?\n\n${'Một câu dài về học máy. '.repeat(10)}[3]\n\n## Conclusion\n\nHết.` });
  return { error: 'unexpected' };
};
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'main', object: 'model' }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const content = JSON.stringify(reply((JSON.parse(raw) as { messages: Msg[] }).messages));
    const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'main', ...(c as object) })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content } }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
    res.end('data: [DONE]\n\n');
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
process.env.DDG_GAP_MS = '0';
process.env.ARXIV_GAP_MS = '0';
process.env.DDG_URL = `${base()}/html/`;
process.env.S2_URL = `${base()}/s2`;
process.env.ARXIV_URL = `${base()}/arxiv`;
process.env.WEB_SOURCE_ALLOW = `127.0.0.1:${(site.address() as AddressInfo).port}`;
const { db, get, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { collect, gist, junk, normalUrl, rank, sameText, thin, MAX_SEARCHES, MAX_READS } = await import('../../src/chat/web-research.ts');
const { htmlText } = await import('../../src/agent/web.ts');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'local');

const app = express().use(express.json()).use('/notebooks', notebooks);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.close();
  site.close();
  mock.closeAllConnections();
  mock.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});
const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(api + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
type Item = { url: string; title: string; engine: string; about?: string; cited?: boolean; abstractOnly?: boolean; content?: string };
type Job = { status: string; step: number; steps: number; label: string; summary: string; items: Item[]; searched: string[]; report?: { title: string; text: string }; error?: string };
const nb = (await call('POST', '/notebooks', { name: 'ML' })).data.notebook.id as string;
async function research(body: object) {
  const r = await call('POST', `/notebooks/${nb}/web/research`, body);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  for (let i = 0; i < 400; i++) {
    const j = (await call('GET', `/notebooks/${nb}/web/research`)).data as Job;
    if (j.status !== 'running') return j;
    await new Promise((ok) => setTimeout(ok, 25));
  }
  throw new Error('still running');
}

test('which results are shown: one page once whatever its address, no junk site, the good and the matching first', () => {
  assert.equal(normalUrl('https://www.Example.com/a/?utm_source=x&id=2#top'), 'https://example.com/a/?id=2');
  assert.equal(normalUrl('https://example.com/a/'), 'https://example.com/a');
  for (const u of ['https://www.scribd.com/doc/1', 'https://vi.studocu.com/x', 'https://youtube.com/watch?v=1', 'https://medium.com/@a/b']) assert.equal(junk(u), true, u);
  assert.equal(junk('https://vi.wikipedia.org/wiki/Học_máy'), false);
  const items = collect([
    { engine: 'A', items: [{ title: 'Shop', url: 'https://shop.com/ml', snippet: 'buy now' }, { title: 'Doc', url: 'https://www.scribd.com/doc/1', snippet: '' }] },
    { engine: 'B', items: [{ title: 'Shop again', url: 'https://www.shop.com/ml/?utm_medium=b', snippet: '' }, { title: 'Học máy', url: 'https://vi.wikipedia.org/wiki/Học_máy', snippet: 'học máy là' }] },
  ]);
  assert.deepEqual(items.map((i) => [i.title, i.engine]), [['Shop', 'A'], ['Học máy', 'B']]);
  assert.deepEqual(rank(items, 'hoc may').map((i) => i.title), ['Học máy', 'Shop']); // its words, without accents, and a good site
});

test('a page only of links or with the text of another is told apart; http and https are one page', () => {
  assert.equal(normalUrl('http://www.e.com/a/'), normalUrl('https://e.com/a'));
  const menu = `# Cục Quản lý Dược

- [Đăng nhập](https://e.com/login)
- [Trang chủ](https://e.com/)

Đây là dữ liệu cấp số đăng ký lưu hành gốc theo các quyết định cấp lưu hành`;
  assert.equal(thin(menu), true);
  const article = `# Dược thư

${'Dược thư quốc gia hướng dẫn dùng thuốc hợp lý, an toàn và hiệu quả cho thầy thuốc và người bệnh. '.repeat(8)}`;
  assert.equal(thin(article), false);
  const other = 'Dược điển là bộ tiêu chuẩn về chất lượng thuốc do cơ quan có thẩm quyền của một quốc gia ban hành và bắt buộc áp dụng. '.repeat(3);
  assert.equal(sameText(`# Bản chép

${article}

Tin liên quan: [Trang chủ](https://x.vn/)`, article), true); // copied, with its own menu
  assert.equal(sameText(article, other), false);
});

test("a page's text is its <main>, without the menu, the sidebar or Wikipedia's edit links", () => {
  const html = `<header>Menu</header><nav>Nav</nav><div>Cookie</div><main><h2>Lịch sử<span class="mw-editsection"><span class="mw-editsection-bracket">[</span><a href="/e">sửa</a><span class="mw-editsection-bracket">]</span></span></h2><p>${'Nội dung chính. '.repeat(60)}</p><aside>Related</aside></main><footer>Foot</footer>`;
  const text = htmlText(html, 'https://e.com/');
  assert.match(text, /^## Lịch sử\nNội dung chính\./);
  assert.doesNotMatch(text, /Menu|Nav|Cookie|sửa|Related|Foot/);
  // a <main> with little in it: the whole page
  assert.match(htmlText('<main>x</main><div>The article itself with many words here</div>', 'https://e.com/'), /many words/);
});

test('fast research without a model: the words typed searched as they are, the results merged and ranked', async () => {
  searched.length = 0;
  const j = await research({ query: 'Machine learning', mode: 'fast' });
  assert.equal(j.status, 'done', j.error ?? '');
  assert.deepEqual(searched, ['Machine learning']);
  assert.deepEqual(j.items.map((i) => i.title), ['Page on Machine learning', 'Shared page']); // no scribd
  assert.equal(j.items[0].engine, 'DuckDuckGo');
});

test('fast research with a model: its searches and the words typed, each page once, its picks with a line on each', async () => {
  searched.length = 0;
  const j = await research({ query: 'Machine learning', mode: 'fast', providerId: 'lm', model: 'main' });
  assert.equal(j.status, 'done', j.error ?? '');
  assert.deepEqual(searched.sort(), ['Machine learning', 'hoc may co ban', 'machine learning basics']);
  assert.deepEqual(j.searched.sort(), searched); // shown under the results
  assert.equal(j.summary, 'Các trang nói về học máy.');
  // the model's order; a number it made up left out
  assert.deepEqual(j.items.map((i) => i.about), ['the second', 'the first']);
  assert.equal(new Set(j.items.map((i) => normalUrl(i.url))).size, j.items.length);
  // one search at a time per notebook: put away, another can start
  assert.equal((await call('DELETE', `/notebooks/${nb}/web/research`)).status, 200);
  assert.equal((await call('GET', `/notebooks/${nb}/web/research`)).data, null);
});

test('deep research: five steps within its limits of searches and pages, a report citing pages; imported with the ticked sources', async () => {
  assert.equal((await call('POST', `/notebooks/${nb}/web/research`, { query: 'Học máy', mode: 'deep' })).status, 400); // needs a model
  plan = { title: 'Học máy', questions: [1, 2, 3, 4, 5].map((i) => ({ question: `Câu ${i}?`, searches: [`q${i}a`, `q${i}b`, `q${i}c`] })) };
  searched.length = 0;
  read.length = 0;
  const j = await research({ query: 'Học máy', mode: 'deep', providerId: 'lm', model: 'main' });
  assert.equal(j.status, 'done', j.error ?? '');
  assert.equal(j.steps, 5);
  assert.equal(searched.length, MAX_SEARCHES); // 15 planned: 9 first, then the 3 for what is missing
  assert.ok(read.length <= MAX_READS, `${read.length} pages read`);
  assert.equal(j.report!.title, 'Học máy');
  assert.match(j.report!.text, /\[1\][\s\S]*## Sources\n\n1\. \[/);
  const cited = j.items.filter((i) => i.cited);
  assert.equal(cited.length, 2); // [1] and [3]
  assert.deepEqual(j.items.slice(0, 2), cited); // cited first

  const r = await call('POST', `/notebooks/${nb}/web/import`, { report: j.report, items: cited.map((i) => ({ url: i.url, title: i.title, engine: i.engine })) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.failed, []);
  const sources = r.data.view.sources as { name: string; note: boolean; url?: string; id: string }[];
  assert.ok(sources.some((s) => s.note && s.name === 'Học máy'));
  const page = sources.find((s) => s.url === cited[0].url)!;
  const text = get<{ text: string }>('SELECT text FROM attachments WHERE id = ?', page.id)!.text;
  assert.match(text, /Học máy là một lĩnh vực/);
  assert.doesNotMatch(text, /Menu Home|Related posts|Cookie banner/);

  // a page that is only its menu, a copy of one added, and one added under another spelling of its address: not added
  const copy = cited[0].url.replace('/p/', '/copy/');
  const again = await call('POST', `/notebooks/${nb}/web/import`, {
    items: [`${base()}/menu.html`, copy, `${cited[1].url}#top`].map((url) => ({ url, title: 'x', engine: 'DuckDuckGo' })),
  });
  assert.equal(again.status, 200, JSON.stringify(again.data));
  assert.deepEqual(
    (again.data.failed as { url: string; error: string }[]).map((f) => f.error.replace(/as .*/, 'as')),
    ['already a source of this notebook', 'almost no text on this page: only its menu or a sign-in, or it is built by its scripts', 'the same text as'],
  );
});

test("suggested searches: from the sources' names, kept until they change; need a model", async () => {
  assert.equal((await call('POST', `/notebooks/${nb}/web/suggestions`, { providerId: 'lm', model: 'auto' })).status, 400);
  const first = await call('POST', `/notebooks/${nb}/web/suggestions`, { providerId: 'lm', model: 'main' });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.deepEqual(first.data, ['cache coherence', 'TLB']); // each once
  const asked = suggestAsks;
  assert.deepEqual((await call('POST', `/notebooks/${nb}/web/suggestions`, { providerId: 'lm', model: 'main' })).data, first.data);
  assert.equal(suggestAsks, asked); // not asked again
});

test('from a notebook chat: the same fast search, its pages listed to the model and kept for the user to import, never added', async () => {
  const { findSourcesTool, webResearchOf } = await import('../../src/chat/web-research.ts');
  const { getProvider } = await import('../../src/models/providers.ts');
  const { notebookSources } = await import('../../src/chat/notebooks.ts');
  await call('DELETE', `/notebooks/${nb}/web/research`);
  const [name, tool] = findSourcesTool(nb, () => ({ provider: getProvider('lm'), model: 'main' }));
  assert.equal(name, 'notebook_find_sources');
  assert.equal(tool.approvalKey({}), null);
  const before = notebookSources(nb).length;
  const r = await tool.run({ query: 'Machine learning', kind: 'nonsense' }, new AbortController().signal);
  assert.ok(r.ok, r.text);
  assert.match(r.text, /^Các trang nói về học máy\.\n1\. .+: the second\n2\. .+: the first\n/);
  assert.match(r.text, /Not added yet/);
  assert.equal(webResearchOf(nb)?.kind, 'web'); // an unknown kind: the web
  assert.equal(webResearchOf(nb)?.status, 'done'); // kept for the list under the reply
  assert.equal(notebookSources(nb).length, before);
  // the reply stopped: its search is put away
  await call('DELETE', `/notebooks/${nb}/web/research`);
  const ac = new AbortController();
  const stopped = tool.run({ query: 'Deep learning' }, ac.signal);
  ac.abort();
  assert.equal((await stopped).text, 'Stopped');
  assert.equal(webResearchOf(nb), null);
  assert.equal((await tool.run({ query: '  ' }, ac.signal)).ok, false);
});

test('gist: a long page gives its start and the sentences about the questions, wherever they are', () => {
  const filler = 'Unrelated words about something else entirely here. '.repeat(40);
  const page = `Intro to the topic. ${filler}Photosynthesis needs chlorophyll to absorb light. ${filler}The end.`;
  const g = gist(page, 'Why does photosynthesis need chlorophyll?', 300);
  assert.match(g, /^Intro to the topic\./);
  assert.match(g, /… Photosynthesis needs chlorophyll to absorb light\./);
  assert.ok(g.length <= 300);
  assert.equal(gist('Short page.', 'anything'), 'Short page.');
});

test('deep research on a request too vague to plan asks once; the answer, or none, plans it and it never asks again', async () => {
  const model = { mode: 'deep', providerId: 'lm', model: 'main' };
  const asking = (await research({ query: 'Apple', ...model })) as Job & { asks?: string[] };
  assert.equal(asking.status, 'asking');
  assert.deepEqual(asking.asks, ['The fruit or the company?']);
  assert.equal(asking.searched.length, 0); // nothing searched on a guess
  planAsks.length = 0;
  const answered = await research({ query: 'Apple', answers: 'the company', ...model });
  assert.equal(answered.status, 'done', answered.error ?? '');
  assert.match(planAsks[0], /the person said: the company/);
  assert.doesNotMatch(planAsks[0], /\{"ask"/);
  planAsks.length = 0;
  assert.equal((await research({ query: 'Apple', answers: '', ...model })).status, 'done'); // "Research anyway"
  assert.doesNotMatch(planAsks[0], /\{"ask"|the person said/);
  await call('DELETE', `/notebooks/${nb}/web/research`);
});

test('deep research reuses pre-fetched search content directly (>=4k) and as fallback on 403, and /web/import falls back to content', async () => {
  const { saveSearchConfig, searchConfig } = await import('../../src/tools/search.ts');
  const prevConfig = searchConfig();
  run("INSERT OR REPLACE INTO mcp_servers (id, name, transport, url, enabled) VALUES ('tav', 'Tavily', 'http', ?, 1)", `${base()}/mcp`);
  saveSearchConfig({
    ...prevConfig,
    web: [{ type: 'mcp', id: 'tav:tavily_search', server: 'tav', tool: 'tavily_search', param: 'query', enabled: true, daily: null, hide: true }],
  });

  const longDirect = `${'This full technical article explains CPU cache coherence protocols and MESI states in detail. '.repeat(60)}\n\n${'Additional benchmark metrics demonstrate consistent speedup across multi-core workloads. '.repeat(30)}`;
  const fallbackBody = `${'Fallback article text retrieved straight from the search engine snippet cache when the origin blocks crawlers with HTTP 403. '.repeat(10)}\n\n${'Every paragraph contains real multi-word sentences so thinness filtering accepts it. '.repeat(8)}`;
  mcpSearchPayload = JSON.stringify({
    results: [
      { title: 'Preloaded MESI Guide', url: `${base()}/never-fetched.html`, raw_content: longDirect },
      { title: 'Blocked 403 Article', url: `${base()}/blocked.html`, content: fallbackBody },
    ],
  });
  read.length = 0;
  reportPrompts.length = 0;

  const j = await research({ query: 'MESI cache coherence', kind: 'web', mode: 'deep', providerId: 'lm', model: 'main' });
  assert.equal(j.status, 'done', j.error ?? '');
  assert.equal(read.includes('/never-fetched.html'), false, 'long pre-fetched content should skip redundant HTTP fetch');
  assert.equal(read.includes('/blocked.html'), true, 'shorter content still attempts fetch and falls back on 403');
  assert.match(reportPrompts[0], /MESI states in detail/);
  assert.match(reportPrompts[0], /Fallback article text retrieved straight from the search engine/);

  // Direct import with content fallback on a 403 URL succeeds, whereas thin content fails.
  const okImport = await call('POST', `/notebooks/${nb}/web/import`, {
    items: [
      { url: `${base()}/blocked.html`, title: 'Tavily Fallback Source', engine: 'Tavily', content: fallbackBody },
      { url: `${base()}/blocked.html`, title: 'Too Thin Fallback', engine: 'Tavily', content: 'Too short.' },
    ],
  });
  assert.equal(okImport.status, 200, JSON.stringify(okImport.data));
  assert.equal(okImport.data.failed.length, 1);
  const imported = (okImport.data.view.sources as { name: string; url?: string; id: string }[]).find((s) => s.url === `${base()}/blocked.html`);
  assert.ok(imported, 'Expected 403 URL with valid content fallback to be imported');
  assert.match(get<{ text: string }>('SELECT text FROM attachments WHERE id = ?', imported.id)!.text, /Fallback article text retrieved straight/);

  await (await import('../../src/tools/mcp.ts')).disconnect('tav');
  saveSearchConfig(prevConfig);
  await call('DELETE', `/notebooks/${nb}/web/research`);
});

test('deep research flags paywalled papers as abstractOnly in prompts, Sources list, and items', async () => {
  reportPrompts.length = 0;
  const j = await research({ query: 'Vietnamese retrieval benchmark', kind: 'academic', mode: 'deep', providerId: 'lm', model: 'main' });
  assert.equal(j.status, 'done', j.error ?? '');
  assert.match(reportPrompts[0], /\[ABSTRACT ONLY\]/);
  assert.match(reportPrompts[0], /never infer methods, datasets, or numbers beyond what the abstract states/);
  assert.match(j.report!.text, /\*\(abstract only\)\*/);
  const paywalled = j.items.find((i) => i.title === 'Paywalled Transformer Study');
  const open = j.items.find((i) => i.title === 'Open Retrieval Paper');
  assert.equal(paywalled?.abstractOnly, true);
  assert.ok(!open?.abstractOnly);
  await call('DELETE', `/notebooks/${nb}/web/research`);
});
