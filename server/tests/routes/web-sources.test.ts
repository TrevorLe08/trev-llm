import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// A small real PDF, one line of text per page.
function tinyPdf(pages: string[]) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  pages.forEach((t, i) => {
    const s = `BT /F1 12 Tf 72 720 Td (${t}) Tj ET`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const at: number[] = [];
  objs.forEach((o, i) => {
    at.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

// A server on this computer that must never be read through Find on the web.
let secretHits = 0;
const secret = createServer((_req, res) => {
  secretHits++;
  res.end('secret');
});
await once(secret.listen(0, '127.0.0.1'), 'listening');
const secretUrl = `http://127.0.0.1:${(secret.address() as AddressInfo).port}/admin`;

// The academic APIs (tools/academic.ts), each answering one search as its real one does, in short.
const apiCalls: { path: string; query: string; at: number; key?: string }[] = [];
const json = (res: import('node:http').ServerResponse, v: unknown, status = 200) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
function academicApi(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) {
  const u = req.url!.split('?')[0];
  apiCalls.push({ path: u, query: req.url!.split('?')[1] ?? '', at: Date.now(), key: req.headers['x-api-key'] as string | undefined });
  if (u === '/s2/paper/search' && req.url!.includes('query=busy')) return json(res, { message: 'Too Many Requests' }, 429);
  if (u === '/s2/paper/search')
    return json(res, {
      data: [
        { paperId: 'a', title: 'Attention Is All You Need', authors: [{ name: 'Ashish Vaswani' }], year: 2017, venue: 'NeurIPS', externalIds: { DOI: '10.1/att', ArXiv: '1706.03762' }, url: 'https://www.semanticscholar.org/paper/a', openAccessPdf: null, abstract: 'S2 abstract', citationCount: 100 },
        { paperId: 'b', title: 'Cache Study', authors: [{ name: 'Le' }], year: 2020, venue: 'J. Mem', externalIds: { DOI: '10.1/Cache' }, url: 'https://www.semanticscholar.org/paper/b', openAccessPdf: null, abstract: 'Caches are fast', citationCount: 3 },
      ],
    });
  if (u === '/arxiv')
    return void res.writeHead(200, { 'content-type': 'application/atom+xml' }).end(
      `<feed><entry><id>http://arxiv.org/abs/1706.03762v5</id><published>2017-06-12T00:00:00Z</published><title>Attention Is All\n  You Need</title><summary>The dominant sequence &amp; models</summary><author><name>Ashish Vaswani</name></author><author><name>Noam Shazeer</name></author><link href="https://arxiv.org/abs/1706.03762v5" rel="alternate" type="text/html"/><link href="${base()}/att.pdf" rel="related" title="pdf" type="application/pdf"/></entry></feed>`,
    );
  if (u === '/openalex/works')
    return json(res, {
      results: [
        { id: 'https://openalex.org/W1', doi: 'https://doi.org/10.1/cache', title: 'Cache study', publication_year: 2020, authorships: [], best_oa_location: null, abstract_inverted_index: null },
        { id: 'https://openalex.org/W2', doi: null, title: 'Memory Hierarchy', publication_year: 2019, authorships: [{ author: { display_name: 'Tran' } }], primary_location: { source: { display_name: 'ACM' }, landing_page_url: 'https://acm.org/w2' }, abstract_inverted_index: { layered: [2], Memory: [0], is: [1] }, cited_by_count: 7 },
      ],
    });
  if (u === '/crossref/works')
    return json(res, { message: { items: [{ DOI: '10.1/other', title: ['Other Paper'], author: [{ given: 'An', family: 'Nguyen' }], 'container-title': ['Nature'], issued: { 'date-parts': [[2021, 5]] }, URL: 'https://doi.org/10.1/other', abstract: '<jats:p>Other abstract</jats:p>', link: [{ URL: 'https://sci-hub.se/10.1/other.pdf', 'content-type': 'application/pdf' }] }] } });
  if (u === '/pubmed/esearch.fcgi') return json(res, { esearchresult: { idlist: ['123'] } });
  if (u === '/pubmed/esummary.fcgi') return json(res, { result: { uids: ['123'], 123: { uid: '123', title: 'Drug X trial', authors: [{ name: 'Pham T' }], pubdate: '2022 Jan', fulljournalname: 'Lancet', articleids: [{ idtype: 'doi', value: '10.1/drug' }] } } });
  if (u === '/unpaywall/10.1/Cache') return json(res, { best_oa_location: { url_for_pdf: `${base()}/ram.pdf` } });
  json(res, { error: 'not found' }, 404);
}

// "The web": search results and the pages they name. Let through as if public (WEB_SOURCE_ALLOW), all else is checked.
const site = createServer((req, res) => {
  const u = req.url!.split('?')[0];
  if (/^\/(s2|arxiv|openalex|crossref|pubmed|unpaywall)\b/.test(u)) return void academicApi(req, res);
  if (u.startsWith('/html/')) {
    const r = (href: string, title: string) => `<a class="result__a" href="${href}">${title}</a><a class="result__snippet">about ${title}</a>`;
    return void res.writeHead(200, { 'content-type': 'text/html' }).end(r(`${base()}/cache.html`, 'Cache memory') + r(`${base()}/ram.pdf`, 'RAM paper'));
  }
  if (u === '/cache.html') {
    // enough sentences not to be taken for a menu; ?v=2 another page that says something else
    const more = req.url!.includes('v=2') ? 'Trang thứ hai nói về cách tổ chức cache theo tập hợp, ánh xạ trực tiếp và kết hợp toàn phần trong máy tính. ' : 'Bộ nhớ đệm nằm giữa bộ xử lý và bộ nhớ chính, giữ dữ liệu vừa dùng để lần sau đọc lại nhanh hơn nhiều. ';
    return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<html><head><title>Bộ nhớ cache</title><script>evil()</script></head><body><h1>Cache</h1><p>Cache nhanh hơn RAM.</p><p>${more.repeat(6)}</p></body></html>`);
  }
  if (u === '/att.pdf') return void res.writeHead(200, { 'content-type': 'application/pdf' }).end(tinyPdf(['Attention is all you need']));
  if (u === '/ram.pdf') return void res.writeHead(200, { 'content-type': 'application/pdf' }).end(tinyPdf(['RAM is volatile memory that loses its data']));
  if (u === '/big.html') return void res.writeHead(200, { 'content-type': 'text/html' }).end(`<p>${'word '.repeat(1_200_000)}</p>`);
  if (u === '/big.pdf') return void res.writeHead(200, { 'content-type': 'application/pdf' }).end(Buffer.concat([tinyPdf(['x']), Buffer.alloc(6 * 1024 * 1024)]));
  if (u === '/to-secret') return void res.writeHead(302, { location: secretUrl }).end();
  if (u === '/script-only') return void res.writeHead(200, { 'content-type': 'text/html' }).end('<html><head><title>App</title></head><body><div id="root"></div><script>x()</script></body></html>');
  // built by its scripts, which also try to reach this computer's other servers
  if (u === '/app') return void res.writeHead(200, { 'content-type': 'text/html' }).end(`<html><head><title>Shop</title></head><body><div id="root"></div><script>
    const add = (t) => (root.innerHTML += '<p>' + t + '</p>');
    fetch('/app-data').then((r) => r.text()).then(add);
    for (const u of ['${secretUrl}', '${secretUrl.replace('127.0.0.1', 'localhost')}']) { fetch(u, { mode: 'no-cors' }).catch(() => {}); new Image().src = u; }
    const f = document.createElement('iframe'); f.src = '${secretUrl}'; document.body.append(f);
  </script></body></html>`);
  if (u === '/app-data') return void res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('Cửa hàng này bán sách về kiến trúc máy tính, mỗi cuốn đều có bài tập và lời giải đi kèm cho người học. '.repeat(8));
  if (u === '/app-away') return void res.writeHead(200, { 'content-type': 'text/html' }).end(`<body><script>location.href = '${secretUrl}'</script></body>`);
  if (u === '/picture') return void res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.alloc(10));
  res.writeHead(404).end();
});
await once(site.listen(0, '127.0.0.1'), 'listening');
const browser = !!process.env.BROWSER_PATH;
const base = () => `http://127.0.0.1:${(site.address() as AddressInfo).port}`;

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
process.env.DDG_GAP_MS = '0';
process.env.DDG_URL = `${base()}/html/`;
for (const [k, p] of Object.entries({ S2_URL: 's2', ARXIV_URL: 'arxiv', OPENALEX_URL: 'openalex', CROSSREF_URL: 'crossref', PUBMED_URL: 'pubmed', UNPAYWALL_URL: 'unpaywall' })) process.env[k] = `${base()}/${p}`;
process.env.ARXIV_GAP_MS = '300';
process.env.WEB_SOURCE_ALLOW = `127.0.0.1:${(site.address() as AddressInfo).port}`;
const { db, get } = await import('../../src/core/db.ts');
const { setSetting } = await import('../../src/core/settings.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { blockedAddress } = await import('../../src/chat/web-sources.ts');
const { linksIn, saveAcademic, saveSearchConfig, SearchConfig } = await import('../../src/tools/search.ts');
const { pirate } = await import('../../src/tools/academic.ts');

const app = express().use(express.json()).use('/notebooks', notebooks);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.close();
  site.close();
  secret.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});
const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(api + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
type Source = { id: string; name: string; mime: string; url?: string };
const nb = (await call('POST', '/notebooks', { name: 'Memory' })).data.notebook.id as string;
const textOf = (id: string) => get<{ text: string }>('SELECT text FROM attachments WHERE id = ?', id)!.text;

test('find on the web: the pages of the first engine, without a model; ticked pages become sources with where they came from', async () => {
  const found = (await call('POST', `/notebooks/${nb}/web/search`, { query: 'cache ram' })).data;
  assert.equal(found.engine, 'DuckDuckGo');
  assert.deepEqual(found.items.map((i: { title: string }) => i.title), ['Cache memory', 'RAM paper']);

  const r = await call('POST', `/notebooks/${nb}/web/import`, { items: found.items.map((i: { url: string; title: string }) => ({ ...i, engine: found.engine })) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.failed, []);
  const sources = r.data.view.sources as Source[];
  const page = sources.find((s) => s.name === 'Cache memory.md')!;
  assert.equal(page.mime, 'text/plain');
  assert.equal(page.url, `${base()}/cache.html`);
  assert.match(textOf(page.id), /^# Bộ nhớ cache\n\n# Cache\nCache nhanh hơn RAM\.\s+Bộ nhớ đệm/); // its text, not its HTML or scripts
  assert.doesNotMatch(textOf(page.id), /evil|<p>/);
  const pdf = sources.find((s) => s.name === 'RAM paper.pdf')!;
  assert.equal(pdf.mime, 'application/pdf'); // read by the upload path
  assert.match(textOf(pdf.id), /RAM is volatile memory/);
  const meta = JSON.parse(get<{ meta_json: string }>('SELECT meta_json FROM notebook_sources WHERE attachment_id = ?', pdf.id)!.meta_json);
  assert.equal(meta.engine, 'DuckDuckGo');
  assert.equal(typeof meta.fetched_at, 'number');

  // the same page again: refused; the same title from another page: numbered
  const again = await call('POST', `/notebooks/${nb}/web/import`, { items: [{ url: `${base()}/cache.html`, title: 'x' }, { url: `${base()}/cache.html?v=2`, title: 'Cache memory' }] });
  assert.deepEqual(again.data.failed, [{ url: `${base()}/cache.html`, error: 'already a source of this notebook' }]);
  assert.ok((again.data.view.sources as Source[]).some((s) => s.name === 'Cache memory (2).md'));
});

test('find on the web: nothing on this computer or its network is read, even through a redirect', async () => {
  const urls = [`${base()}/to-secret`, secretUrl, 'http://localhost:9/', 'http://[::1]:9/', 'http://10.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://2130706433/'];
  const r = await call('POST', `/notebooks/${nb}/web/import`, { items: urls.map((url) => ({ url })) });
  assert.equal(r.data.failed.length, urls.length, JSON.stringify(r.data.failed));
  for (const f of r.data.failed) assert.match(f.error, /is on this computer or its network/, f.url);
  assert.equal(secretHits, 0);
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1']) assert.equal(blockedAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700::1111']) assert.equal(blockedAddress(ip), false, ip);
});

test('find on the web: a large page is cut, a large PDF, a page with no text and a picture are refused', async () => {
  const r = await call('POST', `/notebooks/${nb}/web/import`, { items: ['/big.html', '/big.pdf', '/script-only', '/picture'].map((p) => ({ url: base() + p, title: p.slice(1) })) });
  const big = (r.data.view.sources as Source[]).find((s) => s.name === 'big.html.md')!;
  assert.match(textOf(big.id), /only its first 5 MB were read\]$/);
  assert.deepEqual(r.data.failed.map((f: { error: string }) => f.error.replace(/http\S+/, 'URL')), ['URL is a PDF larger than 5 MB: download it and add it as a file', ...(browser ? ['almost no text on this page: only its menu or a sign-in, or it is built by its scripts'] : ["Reading a page built by its scripts needs the app's own browser (Chromium, about 200 MB), which is not downloaded yet. The app asks the user to download it (or Settings → Storage → Download now); try again once it is there"]), 'URL is not a page or a PDF (image/png)']);
});

test('find on the web: refused in local-only mode', async () => {
  setSetting('local_only', '1');
  try {
    assert.equal((await call('POST', `/notebooks/${nb}/web/search`, { query: 'x' })).status, 400);
    assert.equal((await call('POST', `/notebooks/${nb}/web/import`, { items: [{ url: `${base()}/cache.html` }] })).status, 400);
  } finally {
    setSetting('local_only', '0');
  }
});

test('a page built by its scripts is read as the browser shows it, and nothing on this computer through it', { skip: !browser && 'no BROWSER_PATH' }, async () => {
  const before = secretHits;
  const r = await call('POST', `/notebooks/${nb}/web/import`, { items: [{ url: `${base()}/app` }, { url: `${base()}/app-away` }] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.failed.map((f: { url: string }) => f.url), [`${base()}/app-away`]);
  const shop = (r.data.view.sources as { name: string; id: string }[]).find((s) => s.name === 'Shop.md');
  assert.match(textOf(shop!.id), /^# Shop\n\nCửa hàng này bán sách/);
  assert.doesNotMatch(textOf(shop!.id), /secret/);
  assert.equal(secretHits, before);
});

test('the pages an MCP search tool names: JSON, "Title: / URL:" lines, Markdown links', () => {
  assert.deepEqual(linksIn(JSON.stringify({ results: [{ title: 'A', url: 'https://a.com/x', content: 'about a' }, { name: 'B', link: 'https://b.org', description: 'about b' }] })), [
    { title: 'A', url: 'https://a.com/x', snippet: 'about a' },
    { title: 'B', url: 'https://b.org', snippet: 'about b' },
  ]);
  assert.deepEqual(linksIn('Title: Cache basics\nURL: https://c.dev/cache\nContent: what a cache is\n\nTitle: RAM\nURL: https://r.dev/ram.\n'), [
    { title: 'Cache basics', url: 'https://c.dev/cache', snippet: 'what a cache is' },
    { title: 'RAM', url: 'https://r.dev/ram', snippet: '' },
  ]);
  assert.deepEqual(linksIn('1. [Paper one](https://arxiv.org/abs/1) by X\n- see https://x.io too'), [
    { title: 'Paper one', url: 'https://arxiv.org/abs/1', snippet: 'see https://x.io too' },
    { title: 'x.io', url: 'https://x.io', snippet: '' },
  ]);
  assert.deepEqual(linksIn('no links here'), []);
});

type Found = { title: string; url: string; paper?: { pdfUrl: string | null; abstract: string; doi: string | null; venue: string } };
const academic = async (query: string) => (await call('POST', `/notebooks/${nb}/web/search`, { query, kind: 'academic' })).data as { engine: string; notes: string[]; items: Found[] };

test('academic search: each engine read from its answer, the same paper once, OpenAlex and Crossref not asked until given a key and an email', async () => {
  saveSearchConfig(SearchConfig.parse({ web: [{ type: 'ddg', id: 'ddg' }], news: [], academic: ['semanticscholar', 'arxiv', 'openalex', 'crossref', 'pubmed'].map((id) => ({ type: 'academic', id })) }));
  apiCalls.length = 0;
  let r = await academic('attention');
  assert.equal(r.engine, 'Semantic Scholar + arXiv + PubMed');
  assert.deepEqual(r.notes, ['OpenAlex: needs an API key', 'Crossref: needs your email']);
  assert.ok(!apiCalls.some((c) => /openalex|crossref/.test(c.path)), 'no call without a key or an email');

  saveAcademic({ email: 'me@example.com', key: { id: 'openalex', value: 'oa-key' } });
  saveAcademic({ key: { id: 'semanticscholar', value: 's2-key' } });
  r = await academic('attention');
  assert.equal(r.engine, 'Semantic Scholar + arXiv + OpenAlex + Crossref + PubMed');
  assert.equal(apiCalls.find((c) => c.path === '/s2/paper/search')?.key, undefined); // the first search, with no key
  assert.equal(apiCalls.findLast((c) => c.path === '/s2/paper/search')?.key, 's2-key');
  // S2's and arXiv's paper by arXiv id, S2's and OpenAlex's by DOI (in another case): once each, with the PDF arXiv knew
  assert.deepEqual(r.items.map((i) => i.title), ['Attention Is All You Need', 'Cache Study', 'Memory Hierarchy', 'Other Paper', 'Drug X trial']);
  const [att, , mem, other, drug] = r.items;
  assert.equal(att.paper!.pdfUrl, `${base()}/att.pdf`);
  assert.equal(att.paper!.abstract, 'S2 abstract');
  assert.equal(mem.paper!.abstract, 'Memory is layered'); // OpenAlex's index of words, in order
  assert.equal(other.paper!.pdfUrl, null); // a link to a pirate site is dropped
  assert.equal(other.paper!.abstract, 'Other abstract');
  assert.equal(drug.paper!.doi, '10.1/drug');
  assert.equal(drug.paper!.venue, 'Lancet');
  assert.match(apiCalls.findLast((c) => c.path === '/arxiv')!.query, /^search_query=all%3Aattention&/);
});

test('academic search: a 429 without Retry-After waits a minute, not until tomorrow', async () => {
  const r = await academic('busy');
  assert.equal(r.notes[0], 'Semantic Scholar: out of quota for 60s');
  saveAcademic({}); // as a saved setting does: tried again
});

test('academic search: arXiv is asked at most once every few seconds', async () => {
  apiCalls.length = 0;
  await Promise.all([academic('a'), academic('b')]);
  const at = apiCalls.filter((c) => c.path === '/arxiv').map((c) => c.at);
  assert.equal(at.length, 2);
  assert.ok(Math.abs(at[1] - at[0]) >= 280, `${at[1] - at[0]} ms apart`);
});

test('a paper as a source: its PDF, else one Unpaywall knows, else its abstract saying so; never a pirate site', async () => {
  const r = await academic('attention');
  const pick = (t: string) => ({ ...r.items.find((i) => i.title === t)!, engine: r.engine });
  const imp = await call('POST', `/notebooks/${nb}/web/import`, { items: [pick('Attention Is All You Need'), pick('Cache Study'), pick('Other Paper'), { url: 'https://sci-hub.se/10.1/x', title: 'x' }] });
  assert.equal(imp.status, 200, JSON.stringify(imp.data));
  assert.deepEqual(imp.data.failed.map((f: { error: string }) => f.error), ["sci-hub.se shares papers without their publishers' leave: it is not read"]);
  const sources = imp.data.view.sources as (Source & { abstractOnly?: boolean })[];
  const att = sources.find((s) => s.name === 'Attention Is All You Need.pdf')!;
  assert.match(textOf(att.id), /Attention is all you need/);
  assert.equal(att.url, 'https://www.semanticscholar.org/paper/a');
  const meta = JSON.parse(get<{ meta_json: string }>('SELECT meta_json FROM notebook_sources WHERE attachment_id = ?', att.id)!.meta_json);
  assert.deepEqual([meta.doi, meta.authors, meta.year, meta.venue, meta.pdf_url], ['10.1/att', ['Ashish Vaswani'], 2017, 'NeurIPS', `${base()}/att.pdf`]);
  assert.match(textOf(sources.find((s) => s.name === 'Cache Study.pdf')!.id), /RAM is volatile/); // Unpaywall's, by DOI
  const thin = sources.find((s) => s.name === 'Other Paper.md')!;
  assert.equal(thin.abstractOnly, true);
  assert.match(textOf(thin.id), /^# Other Paper\n\nAn Nguyen · 2021 · Nature\n\nDOI: 10\.1\/other\n\n> Abstract only: .*\n\n## Abstract\n\nOther abstract$/);
  assert.equal(att.abstractOnly, undefined);
  for (const u of ['https://sci-hub.se/a.pdf', 'http://libgen.rs/x', 'https://annas-archive.org/md5/1', 'https://z-lib.io/book']) assert.equal(pirate(u), true, u);
  for (const u of ['https://arxiv.org/pdf/1', 'https://www.ncbi.nlm.nih.gov/pmc/', 'https://scihub-news.com']) assert.equal(pirate(u), false, u);
});
