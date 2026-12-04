import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
process.env.STUDIO_RETRY_MS = '10';
process.env.STREAM_IDLE_MS = '100';
const { db, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');
const { estTokens } = await import('../../src/chat/context.ts');

// OpenAI-compatible mock: the reply for each request comes from `answer`, which sees what was sent.
type Msg = { role: string; content: string };
let answer: (m: Msg[]) => { content?: string; status?: number } = () => ({ content: 'no reply set' });
let gate: Promise<void> = Promise.resolve(); // answers wait for it
const seen: Msg[][] = [];
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'main', object: 'model' }] }));
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const messages = (JSON.parse(raw) as { messages: Msg[] }).messages;
    seen.push(messages);
    void gate.then(() => {
      const r = answer(messages);
      if (r.status) return void res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'Bad request' } }));
      const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'main', ...(c as object) })}\n\n`;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: r.content ?? '' } }] }));
      res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
      res.write(chunk({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } }));
      res.end('data: [DONE]\n\n');
    });
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'lm', 'LM', 'openai', `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`, '', 'local');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'cloud', 'Cloud', 'openai', 'http://127.0.0.1:1/v1', '', 'cloud');

const app = express().use(express.json()).use('/notebooks', notebooks);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.close();
  mock.closeAllConnections();
  mock.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
type Point = { text: string; quote: string; verified: boolean };
type Section = { heading: string; query: string; status: string; error?: string; points?: Point[] };
type Report = { id: string; kind: string; status: string; error: string | null; title: string; tokens: number | null; content: { question: string; sections: Section[]; intro?: string; noteId?: string } };
const WHO = { providerId: 'lm', model: 'main' };

// Two short sources and a long one, so a section is written from part of the sources only.
const A = 'Nghiên cứu A khảo sát 120 sinh viên năm nhất. Kết quả: học nhóm tăng điểm thi trung bình 12 phần trăm so với học một mình.';
const B = 'Nghiên cứu B khảo sát 45 giáo viên tiểu học ở miền Trung. Kết quả: học nhóm không làm thay đổi điểm thi của học sinh.';
const LONG = Array.from({ length: 3000 }, (_, i) => `Đoạn ${i} của tài liệu dài nói về chủ đề số ${i % 50}, với nhiều chữ để làm đầy trang sách.`).join(' ');
const TEXTS: Record<string, string> = { 'a.md': A, 'b.md': B, 'long.md': LONG };
async function seed(name: string) {
  const id = (await call('POST', '/notebooks', { name })).data.notebook.id as string;
  for (const [file, text] of Object.entries(TEXTS)) {
    const aid = `${name}-${file}`;
    run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', aid, file, 'text/plain', text.length, text, Date.now());
    writeFileSync(path.join(UPLOAD_DIR, aid), text);
    await call('POST', `/notebooks/${id}/sources`, { files: [{ id: aid }] });
  }
  return id;
}
async function idle(nb: string, id: string) {
  for (let i = 0; i < 300; i++) {
    const t = ((await call('GET', `/notebooks/${nb}/studio`)).data as Report[]).find((x) => x.id === id);
    if (!t || t.status !== 'running') return t!;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('still running');
}
const OUTLINE = [
  { heading: 'Ai được khảo sát', query: 'khảo sát sinh viên giáo viên' },
  { heading: 'Kết quả về điểm thi', query: 'điểm thi học nhóm' },
];
async function start(nb: string, body: object = {}) {
  seen.length = 0;
  const r = await call('POST', `/notebooks/${nb}/studio/research`, { ...WHO, question: 'Học nhóm có giúp gì?', outline: OUTLINE, ...body });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return idle(nb, (r.data as Report[])[0].id);
}

const user = (m: Msg[]) => m[1].content;
const sectionOf = (m: Msg[]) => /Write its section "([^"]+)"/.exec(user(m))?.[1];
// The first section's table, made of numbers and with a row too long and one empty; the second's cannot be used.
const TABLES: Record<string, unknown> = {
  'Ai được khảo sát': { caption: 'Cỡ mẫu', columns: ['Nghiên cứu', 'Số người'], rows: [['A', 120, 'thừa'], ['', ''], ['B', 45]], source: 'a.md', quote: 'Nghiên cứu A khảo sát 120 sinh viên năm nhất' },
  'Kết quả về điểm thi': { caption: 'Một cột', columns: ['x'], rows: [['1']] },
};
// A section gets one checked point from a.md and one with a quote found in no source; the ends are written plainly.
const honest = (m: Msg[]) => {
  if (sectionOf(m))
    return {
      content: JSON.stringify({
        points: [
          { text: `Điểm của mục ${sectionOf(m)}`, source: 'a.md', quote: 'Nghiên cứu A khảo sát 120 sinh viên năm nhất' },
          { text: 'Một ý bịa', source: 'b.md', quote: 'Câu này không hề có trong nguồn nào cả đâu nhé' },
        ],
        table: TABLES[sectionOf(m)!],
      }),
    };
  if (/Its sections, as written/.test(user(m))) return { content: JSON.stringify({ title: 'Học nhóm', intro: 'Mở đầu.', conclusion_heading: 'Kết luận', conclusion: 'Kết luận ở đây.' }) };
  return { content: 'unexpected' };
};
const noteOf = (id: string) => get<{ name: string; text: string; selected: number }>('SELECT a.name, a.text, s.selected FROM attachments a JOIN notebook_sources s ON s.attachment_id = a.id WHERE a.id = ?', id);
const notes = (nb: string) => get<{ n: number }>('SELECT COUNT(*) AS n FROM notebook_sources WHERE notebook_id = ? AND note = 1', nb)!.n;

test('research: the outline as edited, one call per section within budget, then the ends from the sections alone, saved as a note', async () => {
  const nb = await seed('rep');
  // a.md's pictures: a logo too small to be a figure, then a figure (where its first passage is)
  run('INSERT INTO source_images VALUES (?, ?, ?, ?, ?, ?, ?)', 'logo-a', 'rep-a.md', null, 0, A.length, 40, 40);
  run('INSERT INTO source_images VALUES (?, ?, ?, ?, ?, ?, ?)', 'fig-a', 'rep-a.md', null, 0, A.length, 400, 300);
  answer = honest;
  const t = await start(nb);
  assert.equal(t.status, 'done', t.error ?? '');
  assert.equal(t.kind, 'research');
  assert.equal(seen.length, 3);
  assert.deepEqual(seen.slice(0, 2).map(sectionOf), OUTLINE.map((s) => s.heading)); // the person's outline, in its order
  for (const m of seen) assert.ok(estTokens(user(m)) <= 6000 + 1000, `a call of ${estTokens(user(m))} tokens`);
  assert.ok(seen.every((m) => !user(m).includes(LONG.slice(0, 20000)))); // passages near its query, never a source whole
  assert.match(user(seen[0]), /- Kết quả về điểm thi/); // told the other sections
  assert.match(user(seen[0]), /Only when the sources give numbers.*"table"/);
  const ends = user(seen[2]);
  assert.doesNotMatch(ends, /--- Source:|Nghiên cứu A khảo sát/); // no sources and no quotes
  assert.match(ends, /## Ai được khảo sát\n- Điểm của mục Ai được khảo sát/);

  const points = t.content.sections[0].points!;
  assert.deepEqual(points.map((p) => p.verified), [true, false]);
  assert.equal(t.title, 'Học nhóm');
  assert.equal(t.tokens, 3 * 110);
  const note = noteOf(t.content.noteId!)!;
  assert.equal(note.selected, 0);
  assert.equal(note.name, 'Học nhóm');
  assert.equal(
    note.text,
    '**Research question:** Học nhóm có giúp gì?\n\nMở đầu.\n\n## Ai được khảo sát\n\nĐiểm của mục Ai được khảo sát [1] Một ý bịa *(not verified)*\n\n' + // points read as prose, 3 to a paragraph
      '*Bảng 1. Cỡ mẫu* [1]\n\n| Nghiên cứu | Số người |\n|---|---|\n| A | 120 |\n| B | 45 |\n\n![Hình 1. Nguồn: a.md](/api/uploads/fig-a)\n\n' + // the figure once: not again in the next section
      '## Kết quả về điểm thi\n\nĐiểm của mục Kết quả về điểm thi [1] Một ý bịa *(not verified)*\n\n## Kết luận\n\nKết luận ở đây.\n\n## Sources\n\n- [1] a.md\n',
  );
});

test('research: a section that fails fails the report with no note; Retry writes only that section, then the note', async () => {
  const nb = await seed('fail');
  answer = (m) => (sectionOf(m) === OUTLINE[1].heading ? { status: 400 } : honest(m));
  let t = await start(nb);
  assert.equal(t.status, 'error');
  assert.match(t.error!, /1 of 2 sections could not be written/);
  assert.deepEqual(t.content.sections.map((s) => s.status), ['done', 'error']);
  assert.equal(notes(nb), 0);

  answer = honest;
  seen.length = 0;
  assert.equal((await call('POST', `/notebooks/${nb}/studio/${t.id}/retry`)).status, 200);
  t = await idle(nb, t.id);
  assert.equal(t.status, 'done');
  assert.deepEqual(seen.map(sectionOf), [OUTLINE[1].heading, undefined]); // that section, then the ends
  assert.equal(notes(nb), 1);
  assert.equal((await call('POST', `/notebooks/${nb}/studio/${t.id}/retry`)).status, 400); // nothing failed
});

test('research: deleted while it is written: stopped, and no note is left behind', async () => {
  const nb = await seed('stop');
  answer = honest;
  let release!: () => void;
  gate = new Promise((r) => (release = r));
  seen.length = 0;
  const id = ((await call('POST', `/notebooks/${nb}/studio/research`, { ...WHO, question: 'Q', outline: OUTLINE })).data as Report[])[0].id;
  try {
    for (let i = 0; i < 100 && !seen.length; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await call('POST', `/notebooks/${nb}/studio/${id}/retry`)).status, 409);
    assert.equal((await call('DELETE', `/notebooks/${nb}/studio/${id}`)).status, 200);
  } finally {
    release();
    gate = Promise.resolve();
  }
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(seen.length, 1);
  assert.equal(notes(nb), 0);
});

test('research: detailed reads more and asks for more; interactive keeps a view it can draw and a suggestion, then the item made from it', async () => {
  const nb = await seed('depth');
  answer = honest;
  const plain = user((await start(nb), seen[0]));
  let t = await start(nb, { depth: 'detailed' });
  assert.equal(t.status, 'done', t.error ?? '');
  assert.match(user(seen[0]), /4 to 12 points/);
  assert.match(user(seen[0]), /explain each term/);
  assert.doesNotMatch(user(seen[0]), /This report is interactive/);
  assert.ok(estTokens(user(seen[0])) > estTokens(plain), 'more passages');

  // the first section's view can be drawn; the second's is a form (never kept) and its suggestion has an unknown kind
  const CHART = { type: 'chart', kind: 'bar', labels: ['A', 'B'], series: [{ name: 'Số người', values: [120, 45] }] };
  answer = (m) => {
    const r = honest(m);
    const first = sectionOf(m) === OUTLINE[0].heading;
    if (!sectionOf(m)) return r;
    return {
      content: JSON.stringify({
        ...JSON.parse(r.content!),
        ui: first ? CHART : { type: 'form', fields: [{ id: 'x', label: 'x' }], submit: { label: 'Gửi', prompt: '{x}' } },
        suggest: first ? { kind: 'mindmap', title: 'Ai được khảo sát', topic: 'Hai nhóm được khảo sát' } : { kind: 'essay', title: 'x', topic: 'y' },
      }),
    };
  };
  t = await start(nb, { depth: 'interactive' });
  assert.equal(t.status, 'done', t.error ?? '');
  assert.match(user(seen[0]), /This report is interactive[\s\S]*"type":"chart"/);
  assert.match(user(seen[0]), /"slides" \(a short deck/); // more kinds than the study ones
  assert.match(user(seen[1]), /Earlier sections already suggest: mindmap; pick another kind/);
  assert.match(user(seen[0]), /never for the names of drugs/);
  type Rich = Section & { id: string; ui?: string; suggest?: { kind: string }; made?: string };
  const [a, b] = t.content.sections as Rich[];
  assert.deepEqual(JSON.parse(a.ui!), CHART);
  assert.equal(a.suggest!.kind, 'mindmap');
  assert.equal(b.ui, undefined);
  assert.equal(b.suggest, undefined);
  assert.match(noteOf(t.content.noteId!)!.text, /```ui\n\{"type":"chart"[^\n]*\n```/); // the note draws it too
  // a quiz or flashcards are Studio's, also inside tabs
  const { uiOf } = await import('../../src/chat/research.ts');
  const STUDY = { type: 'study', levels: [{ questions: [{ question: 'q', options: ['a', 'b'], answer: 0 }] }] };
  assert.equal(uiOf(STUDY), undefined);
  assert.equal(uiOf({ type: 'tabs', tabs: [{ label: 'x', blocks: [CHART] }, { label: 'y', blocks: [STUDY] }] }), undefined);
  assert.ok(uiOf({ type: 'tabs', tabs: [{ label: 'x', blocks: [CHART] }] }));
  assert.equal(uiOf({ type: 'mindmap', title: 't', root: { label: 'AI', children: [{ label: 'ML' }] } }), undefined); // a mind map is Studio's too

  // the item made from the suggestion is recorded in its section; another kind, another notebook's or no suggestion is refused
  run("INSERT INTO studio_outputs (id, notebook_id, kind, title, status, provider_id, model, options, sources, created_at, updated_at) VALUES ('map1', ?, 'mindmap', 'm', 'done', 'lm', 'main', '{}', '[]', 0, 0)", nb);
  run("INSERT INTO studio_outputs (id, notebook_id, kind, title, status, provider_id, model, options, sources, created_at, updated_at) VALUES ('quiz1', ?, 'quiz', 'q', 'done', 'lm', 'main', '{}', '[]', 0, 0)", nb);
  const patch = (section: string, item: string) => call('PATCH', `/notebooks/${nb}/studio/${t.id}`, { made: { section, item } });
  assert.equal((await patch(a.id, 'quiz1')).status, 400);
  assert.equal((await patch(b.id, 'map1')).status, 400);
  assert.equal((await patch(a.id, 'map1')).status, 200);
  assert.equal(((await idle(nb, t.id)).content.sections as Rich[])[0].made, 'map1');
});

test('research: suggests an outline from the question, a look at each source and a compare table', async () => {
  const nb = await seed('outline');
  seen.length = 0;
  answer = () => ({ content: JSON.stringify({ sections: [{ heading: 'Đối tượng', query: 'khảo sát' }, { heading: 'Kết quả' }, ...Array.from({ length: 12 }, (_, i) => ({ heading: `Thêm ${i}` }))] }) });
  const r = await call('POST', `/notebooks/${nb}/studio/outline`, { ...WHO, question: 'Học nhóm có giúp gì?', template: 'review', sources: ['outline-a.md', 'outline-b.md'] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.sections.length, 10); // at most 10
  assert.deepEqual(r.data.sections.slice(0, 2), [{ heading: 'Đối tượng', query: 'khảo sát' }, { heading: 'Kết quả', query: 'Kết quả' }]);
  assert.deepEqual([...user(seen[0]).matchAll(/--- Source: (\S+) ---/g)].map((m) => m[1]), ['a.md', 'b.md']);
  assert.match(user(seen[0]), /The research question: Học nhóm có giúp gì\?\nThe report is a literature review/);

  // with a compare table of this notebook
  answer = (m) => (/^\d+\. /m.test(user(m)) ? { content: JSON.stringify({ cells: [{ col: 1, value: 'Sinh viên', quote: 'Nghiên cứu A khảo sát 120 sinh viên năm nhất' }] }) } : { content: '{"sections": [{"heading": "x"}, {"heading": "y"}]}' });
  const table = (await call('POST', `/notebooks/${nb}/studio/compare`, { ...WHO, columns: ['Đối tượng', 'Kết quả'], sources: ['outline-a.md'] })).data[0].id as string;
  await idle(nb, table);
  seen.length = 0;
  assert.equal((await call('POST', `/notebooks/${nb}/studio/outline`, { ...WHO, question: 'Q', compareId: table })).status, 200);
  assert.match(user(seen[0]), /A compare table made from these sources:\n\| Source \| Đối tượng \| Kết quả \|/);
  assert.equal((await call('POST', `/notebooks/${nb}/studio/outline`, { ...WHO, question: 'Q', compareId: 'nope' })).status, 404);
  answer = () => ({ content: '{"sections": []}' });
  const bad = await call('POST', `/notebooks/${nb}/studio/outline`, { ...WHO, question: 'Q' });
  assert.deepEqual([bad.status, /The outline could not be made/.test(bad.data.error)], [502, true]);
});

test('research: refused before anything is made or sent: Auto, local only, bad outline, custom without a request, no sources', async () => {
  const nb = await seed('bad');
  const count = () => get<{ n: number }>("SELECT COUNT(*) AS n FROM studio_outputs WHERE notebook_id = ? AND kind = 'research'", nb)!.n;
  seen.length = 0;
  const post = (body: object) => call('POST', `/notebooks/${nb}/studio/research`, { ...WHO, question: 'Q', outline: OUTLINE, ...body });
  for (const body of [
    { model: 'auto' },
    { question: '' },
    { outline: OUTLINE.slice(0, 1) },
    { outline: Array.from({ length: 11 }, (_, i) => ({ heading: `h${i}` })) },
    { outline: [{ heading: '' }, { heading: 'x' }] },
    { template: 'nope' },
    { template: 'custom' },
    { sources: ['not-in-this-notebook'] },
  ])
    assert.equal((await post(body)).status, 400, JSON.stringify(body));
  assert.equal((await call('POST', `/notebooks/${nb}/studio/outline`, { ...WHO, question: 'Q', template: 'custom' })).status, 400);
  setLocalOnlyMode(true);
  try {
    assert.match((await post({ providerId: 'cloud' })).data.error, /Local only mode is on/);
    assert.match((await call('POST', `/notebooks/${nb}/studio/outline`, { ...WHO, providerId: 'cloud', question: 'Q' })).data.error, /Local only mode is on/);
  } finally {
    setLocalOnlyMode(false);
  }
  assert.equal(count(), 0);
  assert.equal(seen.length, 0);
  answer = honest;
  const ok = await post({ template: 'custom', instructions: 'Viết như một bài báo' });
  assert.equal(ok.status, 200);
  assert.equal((await idle(nb, (ok.data as Report[])[0].id)).status, 'done');
});
