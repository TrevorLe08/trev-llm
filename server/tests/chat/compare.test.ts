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
const { db, all, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');

// A table being read when the app stopped (written before the routes load, as the app finds it on start)
run('INSERT INTO notebooks (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', 'old', 'Old', 1, 1);
const stopped = { title: 'T', question: '', columns: [{ id: 'c', name: 'Q' }], rows: [{ sourceId: 'x', name: 'x.md', status: 'done', cells: {} }, { sourceId: 'y', name: 'y.md', status: 'running', cells: {} }] };
run("INSERT INTO studio_outputs (id, notebook_id, kind, title, status, content, provider_id, model, created_at, updated_at) VALUES ('was', 'old', 'compare', 'T', 'running', ?, 'lm', 'main', 1, 1)", JSON.stringify(stopped));

const { HttpError } = await import('../../src/core/http.ts');
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');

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
type Cell = { value: string; quote: string; verified: boolean; page: number | null };
type Row = { sourceId: string; name: string; status: string; error?: string; cells: Record<string, Cell> };
type Table = { id: string; kind: string; status: string; title: string; tokens: number | null; content: { question: string; columns: { id: string; name: string }[]; rows: Row[] } };
const WHO = { providerId: 'lm', model: 'main' };

// Five short sources; the model answers from the one source it was sent: its first sentence as the value and quote.
const TEXTS: Record<string, string> = {
  'a.md': 'Nghiên cứu A khảo sát 120 sinh viên năm nhất. Kết quả: học nhóm tăng điểm thi trung bình 12 phần trăm.',
  'b.md': 'Nghiên cứu B khảo sát 45 giáo viên tiểu học ở miền Trung. Kết quả: học nhóm không đổi điểm thi.',
  'c.md': 'Nghiên cứu C phỏng vấn 30 phụ huynh học sinh ở Hà Nội. Kết quả: con học nhóm tự tin hơn khi nói.',
  'd.md': 'Nghiên cứu D theo dõi 200 học sinh trung học trong hai năm. Kết quả: học nhóm tăng điểm toán.',
  'e.md': 'Nghiên cứu E thử nghiệm với 60 sinh viên ngành y. Kết quả: học nhóm giảm thời gian ôn thi.',
};
const sourceOf = (m: Msg[]) => /--- Source: (\S+) ---/.exec(m[1].content)?.[1] ?? '';
const asked = (m: Msg[]) => [...m[1].content.matchAll(/^(\d+)\. (.+)$/gm)].map((x) => x[2]);
const honest = (m: Msg[]) => {
  const first = (TEXTS[sourceOf(m)] ?? 'chữ').split('. ')[0];
  return { content: JSON.stringify({ cells: asked(m).map((_, i) => ({ col: i + 1, value: first, quote: first })) }) };
};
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
  for (let i = 0; i < 200; i++) {
    const t = ((await call('GET', `/notebooks/${nb}/studio`)).data as Table[]).find((x) => x.id === id)!;
    if (t.status !== 'running') return t;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('still running');
}
async function start(nb: string, body: object) {
  seen.length = 0;
  const r = await call('POST', `/notebooks/${nb}/studio/compare`, { ...WHO, ...body });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return idle(nb, (r.data as Table[])[0].id);
}
async function act(nb: string, id: string, body: object) {
  seen.length = 0;
  const r = await call('POST', `/notebooks/${nb}/studio/${id}/compare`, body);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return idle(nb, id);
}
const values = (t: Table, col: number) => t.content.rows.map((r) => r.cells[t.content.columns[col].id]?.value ?? null);

test('compare: reads 3 sources first, one call each with only that source; Run all reads only the rest', async () => {
  const nb = await seed('trial');
  answer = honest;
  let t = await start(nb, { question: 'Học nhóm có giúp gì?', columns: ['Đối tượng', 'Kết quả'] });
  assert.equal(t.kind, 'compare');
  assert.equal(seen.length, 3);
  assert.deepEqual(seen.map(sourceOf), ['a.md', 'b.md', 'c.md']); // each call reads one source, never two
  assert.ok(seen.every((m) => (m[1].content.match(/--- Source:/g) ?? []).length === 1));
  assert.deepEqual(asked(seen[0]), ['Đối tượng', 'Kết quả']);
  assert.match(seen[0][1].content, /The research question: Học nhóm có giúp gì\?/);
  assert.match(seen[0][1].content, /`backticks` around code.*maths in LaTeX inside \$…\$/); // drawn by the table like the other Studio views
  assert.deepEqual(t.content.rows.map((r) => r.status), ['done', 'done', 'done', 'pending', 'pending']);
  assert.equal(values(t, 0)[0], 'Nghiên cứu A khảo sát 120 sinh viên năm nhất');
  assert.ok(t.content.rows.slice(0, 3).every((r) => Object.values(r.cells).every((c) => c.verified)));
  assert.equal(t.tokens, 3 * 110);

  t = await act(nb, t.id, { action: 'all' });
  assert.deepEqual(seen.map(sourceOf), ['d.md', 'e.md']);
  assert.deepEqual(t.content.rows.map((r) => r.status), Array(5).fill('done'));
  assert.equal((await call('POST', `/notebooks/${nb}/studio/${t.id}/compare`, { action: 'all' })).status, 400); // nothing left to read
});

test('compare: a made-up quote is kept but not verified; a value the source does not give stays empty', async () => {
  const nb = await seed('fake');
  answer = (m) => ({ content: JSON.stringify({ cells: [{ col: 1, value: 'Một ngàn người', quote: 'Câu này không hề có trong nguồn nào cả' }, { col: 2, value: '', quote: 'x' }, { col: 9, value: 'bịa', quote: 'bịa' }] }) });
  const t = await start(nb, { columns: ['Cỡ mẫu', 'Hạn chế'], sources: [`fake-a.md`] });
  const cells = t.content.rows[0].cells;
  const [c1, c2] = t.content.columns.map((c) => cells[c.id]);
  assert.deepEqual([c1.value, c1.verified], ['Một ngàn người', false]);
  assert.deepEqual([c2.value, c2.quote], ['', '']);
  assert.equal(Object.keys(cells).length, 2); // a column number the model made up is dropped
  assert.equal(t.title, 'Compare table');
});

test('compare: a new or reworded column is asked only of the rows done; a removed one loses its cells', async () => {
  const nb = await seed('cols');
  answer = honest;
  let t = await start(nb, { columns: ['Đối tượng', 'Kết quả'] });
  const [keep, gone] = t.content.columns;
  t = await act(nb, t.id, { action: 'columns', columns: [{ id: keep.id, name: keep.name }, { name: 'Ở đâu' }] });
  assert.equal(seen.length, 3); // the 3 rows done, not the 2 pending
  assert.ok(seen.every((m) => asked(m).join() === 'Ở đâu')); // only the new column is asked
  assert.equal(t.content.columns[0].id, keep.id);
  assert.ok(t.content.rows.every((r) => !(gone.id in r.cells)));
  assert.ok(t.content.rows.slice(0, 3).every((r) => r.cells[keep.id].value && r.cells[t.content.columns[1].id].value));

  // the same id with other words is a new question: asked again
  t = await act(nb, t.id, { action: 'columns', columns: [{ id: keep.id, name: 'Ai được khảo sát' }, t.content.columns[1]] });
  assert.equal(seen.length, 3);
  assert.notEqual(t.content.columns[0].id, keep.id);
  // only reordered or removed: nothing to ask
  t = await act(nb, t.id, { action: 'columns', columns: [t.content.columns[1], t.content.columns[0]] });
  assert.equal(seen.length, 0);
  // a column list that is too short or too long is refused, and the table stays as it was
  for (const columns of [[{ name: 'one' }], Array.from({ length: 9 }, (_, i) => ({ name: `c${i}` }))]) assert.equal((await call('POST', `/notebooks/${nb}/studio/${t.id}/compare`, { action: 'columns', columns })).status, 400);
  assert.equal((await idle(nb, t.id)).content.columns.length, 2);
});

test('compare: a row that fails does not spoil the others, and is read again on its own', async () => {
  const nb = await seed('fail');
  answer = (m) => (sourceOf(m) === 'b.md' ? { status: 400 } : honest(m));
  let t = await start(nb, { columns: ['Đối tượng', 'Kết quả'] });
  assert.deepEqual(t.content.rows.slice(0, 3).map((r) => r.status), ['done', 'error', 'done']);
  assert.match(t.content.rows[1].error!, /Bad request/);
  assert.ok(values(t, 0)[0] && values(t, 0)[2]);

  // answers that cannot be used: tried twice, told why, then that row fails
  answer = (m) => (sourceOf(m) === 'b.md' ? { content: 'not JSON at all' } : honest(m));
  t = await act(nb, t.id, { action: 'row', sourceId: 'fail-b.md' });
  assert.equal(seen.length, 2);
  assert.match(seen[1].at(-1)!.content, /cannot be used: there is no JSON object/);
  assert.equal(t.content.rows[1].status, 'error');

  answer = honest;
  t = await act(nb, t.id, { action: 'row', sourceId: 'fail-b.md' });
  assert.deepEqual([t.content.rows[1].status, t.content.rows[1].error], ['done', undefined]);
  assert.equal((await call('POST', `/notebooks/${nb}/studio/${t.id}/compare`, { action: 'row', sourceId: 'nope' })).status, 404);
});

test('compare: a source taken out of the notebook marks its row; sources can be added, up to 20', async () => {
  const nb = await seed('gone');
  answer = honest;
  let t = await start(nb, { columns: ['Đối tượng', 'Kết quả'], sources: ['gone-a.md', 'gone-b.md'] });
  await call('DELETE', `/notebooks/${nb}/sources/gone-b.md`);
  t = await act(nb, t.id, { action: 'row', sourceId: 'gone-b.md' });
  assert.deepEqual([t.content.rows[1].status, t.content.rows[1].error], ['error', 'This source is no longer in the notebook.']);
  assert.equal(seen.length, 0); // nothing sent for it

  t = await act(nb, t.id, { action: 'add', sources: ['gone-c.md', 'gone-a.md'] });
  assert.deepEqual(seen.map(sourceOf), ['c.md']); // only the new row; one there already is not added twice
  assert.deepEqual(t.content.rows.map((r) => r.name), ['a.md', 'b.md', 'c.md']);
  assert.equal((await call('POST', `/notebooks/${nb}/studio/${t.id}/compare`, { action: 'add', sources: ['gone-a.md'] })).status, 400);
});

test('compare: refused before anything is made or sent: Auto, local only, bad columns, too many sources, unknown items', async () => {
  const nb = await seed('bad');
  const count = () => get<{ n: number }>("SELECT COUNT(*) AS n FROM studio_outputs WHERE notebook_id = ? AND kind = 'compare'", nb)!.n;
  seen.length = 0;
  const post = (body: object) => call('POST', `/notebooks/${nb}/studio/compare`, { ...WHO, columns: ['a', 'b'], ...body });
  assert.equal((await post({ model: 'auto' })).status, 400);
  assert.equal((await post({ columns: ['only one'] })).status, 400);
  assert.equal((await post({ columns: Array.from({ length: 9 }, (_, i) => `c${i}`) })).status, 400);
  assert.equal((await post({ columns: ['a', ''] })).status, 400);
  assert.equal((await post({ sources: ['not-in-this-notebook'] })).status, 400);
  setLocalOnlyMode(true);
  try {
    const r = await post({ providerId: 'cloud' });
    assert.deepEqual([r.status, /Local only mode is on/.test(r.data.error)], [400, true]);
    assert.match((await call('POST', `/notebooks/${nb}/studio/columns`, { ...WHO, providerId: 'cloud' })).data.error, /Local only mode is on/);
  } finally {
    setLocalOnlyMode(false);
  }
  assert.equal(count(), 0);
  assert.equal(seen.length, 0);

  // more than 20 sources
  const many = (await call('POST', '/notebooks', { name: 'many' })).data.notebook.id as string;
  for (let i = 0; i < 21; i++) {
    run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', `m${i}`, `m${i}.md`, 'text/plain', 5, 'chữ', Date.now());
    writeFileSync(path.join(UPLOAD_DIR, `m${i}`), 'chữ');
    await call('POST', `/notebooks/${many}/sources`, { files: [{ id: `m${i}` }] });
  }
  const r = await call('POST', `/notebooks/${many}/studio/compare`, { ...WHO, columns: ['a', 'b'] });
  assert.deepEqual([r.status, r.data.error], [400, 'A compare table takes at most 20 sources: 21 are picked.']);

  assert.equal((await call('POST', `/notebooks/${nb}/studio/nope/compare`, { action: 'all' })).status, 404);
  assert.equal((await call('POST', `/notebooks/${nb}/studio/nope/note`)).status, 404);
  // another notebook's table is not found from here
  answer = honest;
  const other = await start(many, { columns: ['a', 'b'], sources: ['m0'] });
  assert.equal((await call('POST', `/notebooks/${nb}/studio/${other.id}/compare`, { action: 'all' })).status, 404);
});

test('compare: busy while its rows are read; deleting it stops it', async () => {
  const nb = await seed('busy');
  let release!: () => void;
  gate = new Promise((r) => (release = r));
  answer = honest;
  seen.length = 0;
  const id = ((await call('POST', `/notebooks/${nb}/studio/compare`, { ...WHO, columns: ['a', 'b'] })).data as Table[])[0].id;
  try {
    for (const body of [{ action: 'all' }, { action: 'row', sourceId: 'busy-a.md' }, { action: 'columns', columns: [{ name: 'x' }, { name: 'y' }] }]) {
      assert.equal((await call('POST', `/notebooks/${nb}/studio/${id}/compare`, body)).status, 409);
    }
    assert.equal((await call('DELETE', `/notebooks/${nb}/studio/${id}`)).status, 200);
  } finally {
    release();
    gate = Promise.resolve();
  }
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(seen.length, 1); // stopped: the other trial rows are not read
  assert.equal(get('SELECT 1 FROM studio_outputs WHERE id = ?', id), undefined);
});

test('compare: saved as a note that is not ticked, [n] after each checked value, its sources listed', async () => {
  const nb = await seed('note');
  answer = (m) => (sourceOf(m) === 'b.md' ? { content: JSON.stringify({ cells: [{ col: 1, value: 'Bịa | thêm', quote: 'Không có trong nguồn chút nào đâu' }] }) } : honest(m));
  const t = await start(nb, { question: 'Học nhóm', columns: ['Đối tượng', 'Kết quả'] });
  const r = await call('POST', `/notebooks/${nb}/studio/${t.id}/note`);
  assert.equal(r.status, 200);
  const note = get<{ name: string; text: string; selected: number }>('SELECT a.name, a.text, s.selected FROM attachments a JOIN notebook_sources s ON s.attachment_id = a.id WHERE a.id = ?', r.data.noteId)!;
  assert.equal(note.selected, 0);
  assert.equal(note.name, 'Học nhóm');
  assert.match(note.text, /^\*\*Research question:\*\* Học nhóm\n\n\| Source \| Đối tượng \| Kết quả \|\n\|---\|---\|---\|\n/);
  assert.match(note.text, /\| a\.md \| Nghiên cứu A khảo sát 120 sinh viên năm nhất \[1\] \| Nghiên cứu A khảo sát 120 sinh viên năm nhất \[1\] \|/);
  assert.match(note.text, /\| b\.md \| Bịa \\\| thêm \(not verified\) \| — \|/); // a | in a value does not break the table
  assert.match(note.text, /\| d\.md \|  \|  \|/); // not read yet: empty, not "—"
  assert.match(note.text, /## Sources\n\n- \[1\] a\.md\n- \[2\] c\.md\n$/);
});

test('compare: suggests columns from the question and a look at each source', async () => {
  const nb = await seed('suggest');
  seen.length = 0;
  answer = () => ({ content: '```json\n{"columns": ["Đối tượng khảo sát", "Cỡ mẫu", "Kết quả chính", "Hạn chế"]}\n```' });
  const r = await call('POST', `/notebooks/${nb}/studio/columns`, { ...WHO, question: 'Học nhóm có giúp gì?', sources: ['suggest-a.md', 'suggest-b.md'] });
  assert.deepEqual(r.data, { columns: ['Đối tượng khảo sát', 'Cỡ mẫu', 'Kết quả chính', 'Hạn chế'] });
  assert.equal(seen.length, 1);
  assert.deepEqual([...seen[0][1].content.matchAll(/--- Source: (\S+) ---/g)].map((m) => m[1]), ['a.md', 'b.md']);
  assert.match(seen[0][1].content, /The research question: Học nhóm có giúp gì\?/);
  // nothing usable: the error says so
  answer = () => ({ content: '{"columns": []}' });
  const bad = await call('POST', `/notebooks/${nb}/studio/columns`, { ...WHO, sources: ['suggest-a.md'] });
  assert.equal(bad.status, 502);
  assert.match(bad.data.error, /could not be used/);
});

test('research report: suggests questions from a look at the picked sources', async () => {
  const nb = await seed('questions');
  seen.length = 0;
  answer = () => ({ content: '{"questions": ["Học nhóm giúp ai?", "Hai nghiên cứu khác nhau ở đâu?", "Cần biết gì trước?", "Thừa"]}' });
  const r = await call('POST', `/notebooks/${nb}/studio/questions`, { ...WHO, sources: ['questions-a.md', 'questions-b.md'] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data, { questions: ['Học nhóm giúp ai?', 'Hai nghiên cứu khác nhau ở đâu?', 'Cần biết gì trước?'] }); // three at most
  assert.deepEqual([...seen[0][1].content.matchAll(/--- Source: (\S+) ---/g)].map((m) => m[1]), ['a.md', 'b.md']);
  assert.equal((await call('POST', `/notebooks/${nb}/studio/questions`, { ...WHO, model: 'auto' })).status, 400);
});

test('compare: a table being read when the app stopped keeps its rows; the one being read is marked', async () => {
  const row = get<{ status: string; content: string }>("SELECT status, content FROM studio_outputs WHERE id = 'was'")!;
  assert.equal(row.status, 'done');
  const c = JSON.parse(row.content) as { rows: Row[] };
  assert.deepEqual(c.rows.map((r) => [r.status, r.error]), [['done', undefined], ['error', 'Stopped: the app was restarted while this was being read.']]);
  assert.equal(all('SELECT 1 FROM studio_outputs WHERE status = ?', 'running').length, 0);
});

type Groups = Record<string, { groups: { kind: string; rows: string[]; reason: string }[] }>;
const groupsOf = async (nb: string, id: string) => ((await idle(nb, id)).content as unknown as { reconcile?: Groups }).reconcile;
test('reconcile: one call with only the checked answers; made-up rows dropped; groups go when an answer changes', async () => {
  const nb = await seed('rec');
  answer = (m) => (sourceOf(m) === 'b.md' ? { content: JSON.stringify({ cells: [{ col: 1, value: 'Bịa', quote: 'Không có trong nguồn chút nào đâu' }, { col: 2, value: 'Bịa', quote: 'Không có trong nguồn chút nào đâu' }] }) } : honest(m));
  const t = await start(nb, { question: 'Học nhóm', columns: ['Đối tượng', 'Kết quả'] });
  const [col, other] = t.content.columns;
  seen.length = 0;
  answer = () => ({ content: JSON.stringify({ groups: [{ kind: 'differ', rows: [1, 2, 9], reason: 'Khác đối tượng' }, { kind: 'single', rows: [2], reason: 'lặp' }, { kind: 'agree', rows: [0], reason: 'bịa' }] }) });
  const r = await call('POST', `/notebooks/${nb}/studio/${t.id}/reconcile`, { column: col.id });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(seen.length, 1);
  const sent = seen[0][1].content;
  assert.match(sent, /Row 1 \(a\.md\).*\nPassage: "Nghiên cứu A/);
  assert.match(sent, /Row 2 \(c\.md\)/); // b.md's answer was not found in its source: not sent
  assert.doesNotMatch(sent, /b\.md|Bịa|--- Source:/); // and no source text, only the answers
  // row 9 and row 0 do not exist, row 2 is taken already: dropped, and so is the group left empty
  assert.deepEqual((await groupsOf(nb, t.id))?.[col.id].groups, [{ kind: 'differ', rows: ['rec-a.md', 'rec-c.md'], reason: 'Khác đối tượng' }]);

  // its column's answer read again: those groups no longer hold; another column's do
  await call('POST', `/notebooks/${nb}/studio/${t.id}/reconcile`, { column: other.id });
  answer = honest;
  await act(nb, t.id, { action: 'columns', columns: [{ id: col.id, name: col.name }, { id: other.id, name: other.name }, { name: 'Ở đâu' }] });
  assert.deepEqual(Object.keys((await groupsOf(nb, t.id)) ?? {}).sort(), [col.id, other.id].sort()); // a new column changes no old answers
  await act(nb, t.id, { action: 'row', sourceId: 'rec-a.md' });
  assert.deepEqual((await groupsOf(nb, t.id)) ?? {}, {});
  // a removed column takes its groups with it
  answer = () => ({ content: JSON.stringify({ groups: [{ kind: 'agree', rows: [1, 2], reason: 'Giống' }] }) });
  await call('POST', `/notebooks/${nb}/studio/${t.id}/reconcile`, { column: col.id });
  await act(nb, t.id, { action: 'columns', columns: [{ id: other.id, name: other.name }, { name: 'Ở đâu' }] });
  assert.deepEqual((await groupsOf(nb, t.id)) ?? {}, {});
});

test('reconcile: refused with fewer than 2 checked answers, for an unknown column, and while rows are read', async () => {
  const nb = await seed('recbad');
  answer = honest;
  const t = await start(nb, { columns: ['a', 'b'], sources: ['recbad-a.md'] });
  seen.length = 0;
  const post = (column: string, id = t.id) => call('POST', `/notebooks/${nb}/studio/${id}/reconcile`, { column });
  assert.deepEqual([(await post(t.content.columns[0].id)).status, (await post('nope')).status, (await post('x', 'nope')).status], [400, 404, 404]);
  assert.equal((await call('POST', `/notebooks/${nb}/studio/${t.id}/reconcile`, {})).status, 400);
  let release!: () => void;
  gate = new Promise((r) => (release = r));
  try {
    await call('POST', `/notebooks/${nb}/studio/${t.id}/compare`, { action: 'add', sources: ['recbad-b.md'] });
    assert.equal((await post(t.content.columns[0].id)).status, 409);
  } finally {
    release();
    gate = Promise.resolve();
  }
  await idle(nb, t.id);
  assert.equal(seen.length, 1); // only the added row; nothing sent for the refused ones
});

test('compare: a PDF row gets pictures of the pages with tables; a value read off one names its page, a model that refuses pictures gets the text', async () => {
  const { holdsFigure } = await import('../../src/chat/figure-pages.ts');
  assert.ok(holdsFigure('Kết quả\nBảng 2: Độ chính xác\nMô hình A 91,2'));
  assert.ok(holdsFigure('A 1 2 3\nB 4 5 6\nC 7 8 9'));
  assert.ok(!holdsFigure('Bảng điểm được phát vào năm 2020.\nChương 1 nói về RAM.'));

  const page = (lines: string[]) => `BT /F1 12 Tf 72 720 Td ${lines.map((l) => `(${l}) Tj 0 -20 Td`).join(' ')} ET`;
  const pages = [page(['Study of caches, an introduction with no numbers at all']), page(['Table 1: Hit rate', 'L1 90 91 92', 'L2 hit rate 80 81 82'])];
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  pages.forEach((s, i) => objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`));
  const pdf = `%PDF-1.4\n${objs.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj\n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\n%%EOF\n`;
  const nb = (await call('POST', '/notebooks', { name: 'pdf' })).data.notebook.id as string;
  const { ingest } = await import('../../src/routes/uploads.ts');
  writeFileSync(path.join(UPLOAD_DIR, 'cache-pdf'), pdf);
  await ingest('cache-pdf', 'cache.pdf', 'application/pdf', pdf.length, false);
  await call('POST', `/notebooks/${nb}/sources`, { files: [{ id: 'cache-pdf' }] });

  type Part = { type: string; text?: string };
  const parts = (m: Msg[]) => (Array.isArray(m[1].content) ? (m[1].content as unknown as Part[]) : null);
  answer = () => ({ content: JSON.stringify({ cells: [{ col: 1, value: '91', quote: 'not words of the text', page: 2 }, { col: 2, value: '80 to 82', quote: 'L2 hit rate 80 81 82', page: 2 }] }) });
  let t = await start(nb, { columns: ['L1 hit rate', 'L2 hit rate'] });
  assert.deepEqual(parts(seen[0])!.map((p) => p.type), ['text', 'image_url', 'text']); // page 2 only
  assert.equal(parts(seen[0])![0].text, 'Page 2 of cache.pdf:');
  const [l1, l2] = t.content.columns.map((c) => t.content.rows[0].cells[c.id] as Cell & { picture?: boolean });
  assert.deepEqual([l1.value, l1.verified, l1.picture, l1.page], ['91', false, true, 2]);
  assert.deepEqual([l2.verified, l2.picture, l2.page], [true, undefined, 2]);

  answer = (m) => (parts(m) ? { status: 400 } : { content: JSON.stringify({ cells: [{ col: 1, value: 'x', quote: 'Table 1: Hit rate', page: 2 }] }) });
  t = await start(nb, { columns: ['L1 hit rate', 'L2 hit rate'] });
  assert.equal(t.content.rows[0].status, 'done');
  assert.equal(typeof seen.at(-1)![1].content, 'string');
});
