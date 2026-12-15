import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import express, { type ErrorRequestHandler } from 'express';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { uploads } = await import('../../src/routes/uploads.ts');
const { projects } = await import('../../src/routes/projects.ts');
const { pagePng, resumeOcr, startOcr } = await import('../../src/rag/ocr.ts');

const app = express().use(express.json()).use('/uploads', uploads).use('/projects', projects);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

// A picture of large black text on white, as the JPEG a scanner would put in a PDF.
function scan(...lines: string[]) {
  const c = createCanvas(1200, 800);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1200, 800);
  g.fillStyle = '#000';
  g.font = '72px Arial';
  lines.forEach((l, i) => g.fillText(l, 60, 160 + i * 140));
  return c.toBuffer('image/jpeg', 90);
}

// A real PDF with a page for each entry: a string is a line of text on it, a Buffer is a JPEG filling it (no text layer).
function pdf(pages: (string | Buffer)[], box = '0 0 300 200') {
  const parts: Buffer[] = [];
  let len = 0;
  const add = (b: string | Buffer) => {
    const buf = Buffer.from(b);
    parts.push(buf);
    len += buf.length;
  };
  const at: number[] = [];
  const obj = (n: number, ...body: (string | Buffer)[]) => {
    at[n] = len;
    add(`${n} 0 obj\n`);
    body.forEach(add);
    add('\nendobj\n');
  };
  add('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((p, i) => {
    const n = 4 + i * 3;
    const draw = typeof p === 'string' ? `BT /F1 12 Tf 20 100 Td (${p}) Tj ET` : 'q 300 0 0 200 0 0 cm /Im0 Do Q';
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [${box}] /Resources << /Font << /F1 3 0 R >> /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    if (typeof p === 'string') obj(n + 2, 'null');
    else obj(n + 2, `<< /Type /XObject /Subtype /Image /Width 1200 /Height 800 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.length} >>\nstream\n`, p, '\nendstream');
  });
  const xref = len;
  const total = 4 + pages.length * 3;
  add(`xref\n0 ${total}\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  add(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

const upload = async (bytes: Buffer | string, name: string, type: string, ocr = false) => {
  const form = new FormData();
  form.append('files', new Blob([typeof bytes === 'string' ? bytes : new Uint8Array(bytes)], { type }), name);
  const res = await fetch(`${base}/uploads${ocr ? '?ocr=1' : ''}`, { method: 'POST', body: form });
  return { status: res.status, body: (await res.json()) as any };
};
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').toLowerCase();
const text = (id: string) => get<{ text: string }>('SELECT text FROM attachments WHERE id = ?', id)!.text;
const job = (id: string) => get<{ status: string; error: string | null; pages: string }>('SELECT * FROM ocr_jobs WHERE attachment_id = ?', id)!;

async function done(id: string) {
  for (const end = Date.now() + 90_000; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
    const j = job(id);
    if (j.status === 'done') return;
    assert.notEqual(j.status, 'error', j.error ?? '');
  }
  assert.fail('OCR did not finish in 90 s');
}

test('a scanned PDF added with ocr=1 is read in the background, only on the pages that need it', async () => {
  const started = Date.now();
  const layer = 'This page has a text layer of its own';
  const { status, body } = await upload(pdf([layer, scan('Bộ nhớ đệm và thanh ghi'), scan('Bộ xử lý trung tâm')]), 'book.pdf', 'application/pdf', true);
  assert.equal(status, 200);
  const [{ id, ocr }] = body;
  assert.equal(ocr, true);
  assert.equal(job(id).pages, '[2,3]');
  assert.match(text(id), /^This page has a text layer/); // readable at once, the scans come later
  assert.deepEqual(JSON.parse(get<{ starts: string }>('SELECT starts FROM attachment_pages WHERE attachment_id = ?', id)!.starts), [0, layer.length, layer.length]);

  // a stale index of the old text must go when the new text arrives
  run('INSERT INTO rag_indexed VALUES (?)', id);
  await done(id);
  console.log(`OCR of 2 pages (new worker included): ${((Date.now() - started) / 1000).toFixed(1)} s`);
  for (const r of db.prepare('SELECT page, text, confidence FROM ocr_pages WHERE attachment_id = ?').all(id)) console.log('Tesseract read:', JSON.stringify(r));

  const t = plain(text(id));
  assert.ok(t.startsWith('this page has a text layer of its own'), t);
  assert.ok(t.includes('bo nho dem va thanh ghi'), t);
  assert.ok(t.includes('bo xu ly trung tam'), t);
  const starts = JSON.parse(get<{ starts: string }>('SELECT starts FROM attachment_pages WHERE attachment_id = ?', id)!.starts) as number[];
  assert.equal(starts.length, 3);
  assert.equal(starts[0], 0);
  assert.ok(plain(text(id).slice(starts[1])).startsWith('bo nho dem'));
  assert.ok(plain(text(id).slice(starts[2])).startsWith('bo xu ly'));
  assert.equal(get('SELECT 1 FROM rag_indexed WHERE attachment_id = ?', id), undefined);

  // deleting the upload deletes the job and what it read
  run('DELETE FROM attachments WHERE id = ?', id);
  assert.equal(get('SELECT 1 FROM ocr_jobs WHERE attachment_id = ?', id), undefined);
  assert.equal(get('SELECT 1 FROM ocr_pages WHERE attachment_id = ?', id), undefined);
});

test('a PDF with text on most pages needs no OCR; a scan without ocr=1 is refused', async () => {
  const mostly = await upload(pdf([`${'Text on this page. '.repeat(3)}`, 'More text on this page too', scan('Một trang quét')]), 'mixed.pdf', 'application/pdf', true);
  assert.equal(mostly.status, 200);
  assert.equal(mostly.body[0].ocr, undefined);
  assert.equal(job(mostly.body[0].id), undefined);

  const refused = await upload(pdf([scan('Bộ nhớ đệm')]), 'scan.pdf', 'application/pdf');
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /notebook can read scans/);
});

test('an image added as a source is read by OCR; without ocr=1 it stays an image', async () => {
  const { body } = await upload(scan('Bộ nhớ đệm'), 'bang.jpg', 'image/jpeg', true);
  assert.equal(job(body[0].id).pages, '[1]');
  await done(body[0].id);
  assert.ok(plain(text(body[0].id)).includes('bo nho dem'), text(body[0].id));
  const chat = await upload(scan('Bộ nhớ'), 'chat.jpg', 'image/jpeg');
  assert.equal(job(chat.body[0].id), undefined);
  assert.equal(text(chat.body[0].id), null);
});

test('Tesseract gets each picture in grey on white; a picture the canvas cannot open goes as it is', async () => {
  const { grey } = await import('../../src/rag/grey.ts');
  const c = createCanvas(4, 2); // see-through, like a drawn PDF page, with an orange dot
  c.getContext('2d').fillStyle = '#f0b020';
  c.getContext('2d').fillRect(0, 0, 1, 1);
  const out = await loadImage(await grey(c.toBuffer('image/png')));
  const g = createCanvas(4, 2).getContext('2d');
  g.drawImage(out, 0, 0);
  const px = (x: number, y: number) => [...g.getImageData(x, y, 1, 1).data];
  const [r, gr, b, a] = px(0, 0);
  assert.ok(r === gr && gr === b && Math.abs(r - (0.3 * 0xf0 + 0.59 * 0xb0 + 0.11 * 0x20)) <= 1, `${px(0, 0)}`);
  assert.equal(a, 255);
  assert.deepEqual(px(3, 1), [255, 255, 255, 255]);
  const junk = Buffer.from('not a picture');
  assert.equal(await grey(junk), junk);
});

test('garbled pages are read by OCR, at upload and once for a source added earlier; a page OCR cannot read keeps its text', async () => {
  const junk = ''.repeat(10);
  const uploaded = await upload(pdf([`Good text on this page ${'word '.repeat(9)}`, junk.replace(/./g, 'x')]), 'fine.pdf', 'application/pdf', true);
  assert.equal(job(uploaded.body[0].id), undefined); // no unmapped characters: no job

  writeFileSync(path.join(UPLOAD_DIR, 'old'), pdf(['A good page of text', scan('Thanh ghi và bộ nhớ')]));
  const stored = `A good page of text\n\n${junk}`;
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'old', 'old.pdf', 'application/pdf', 1, stored, Date.now());
  run('INSERT INTO attachment_pages VALUES (?, ?)', 'old', JSON.stringify([0, 'A good page of text\n\n'.length]));
  run("INSERT INTO notebooks (id, name, created_at, updated_at) VALUES ('nb', 'n', 1, 1)");
  run("INSERT INTO notebook_sources (notebook_id, attachment_id, added_at) VALUES ('nb', 'old', 1)");
  resumeOcr();
  assert.equal(job('old').pages, '[2]');
  await done('old');
  assert.ok(plain(text('old')).startsWith('a good page of text'), text('old'));
  assert.ok(plain(text('old')).includes('thanh ghi'), text('old'));
  assert.doesNotMatch(text('old'), /[-]/);
  resumeOcr(); // already has a job: not queued again
  assert.equal(job('old').status, 'done');

  const png = await pagePng('old', 1);
  assert.deepEqual([...png.slice(1, 4)], [80, 78, 71]); // "PNG"

  const { notebookTools } = await import('../../src/chat/notebooks.ts');
  const view = (vision: boolean) => new Map(notebookTools('nb', [], () => vision)).get('source_view_page')!;
  const signal = new AbortController().signal;
  assert.match((await view(true).run({ name: 'old.pdf', page: 2 }, signal)).image!.image_url.url, /^data:image\/png;base64,/);
  assert.match((await view(true).run({ name: 'old.pdf', page: 3 }, signal)).text, /has 2 pages/);
  assert.match((await view(true).run({ name: 'nope.pdf' }, signal)).text, /No selected source/);
  assert.match((await view(false).run({ name: 'old.pdf', page: 1 }, signal)).text, /cannot see images/);
});

test('an image with no text stays a picture the chat is told to look at; the chat may write new exercises', async () => {
  const { body } = await upload(scan(), 'photo.jpg', 'image/jpeg', true);
  await done(body[0].id);
  assert.equal(text(body[0].id), '');
  run("INSERT OR IGNORE INTO notebooks (id, name, created_at, updated_at) VALUES ('pics', 'p', 1, 1)");
  run("INSERT INTO notebook_sources (notebook_id, attachment_id, added_at) VALUES ('pics', ?, 1)", body[0].id);
  const { notebookContext, notebookTools } = await import('../../src/chat/notebooks.ts');
  const plan = await notebookContext('pics', 4000, ['bộ nhớ']);
  assert.match(plan.text, /photo\.jpg \(a picture with no text: source_view_page shows it\)/);
  assert.match(plan.text, /new exercises or practice problems/);
  assert.match(plan.text, /never with a preamble/); // how an answer reads
  assert.match(plan.text, /sources disagree .* cite each side/);
  const seen = await new Map(notebookTools('pics')).get('source_view_page')!.run({ name: 'photo.jpg' }, new AbortController().signal);
  assert.match(seen.image!.image_url.url, /^data:image\/jpeg;base64,/);
});

test('the pictures of a PDF source are taken out, shown for their page, and go with it; a full-page or repeated one is not kept', async () => {
  const { startImages, picturesIn } = await import('../../src/rag/images.ts');
  const { dropUnusedAttachments } = await import('../../src/chat/store.ts');
  run("INSERT OR IGNORE INTO notebooks (id, name, created_at, updated_at) VALUES ('imgs', 'i', 1, 1)");
  const add = async (bytes: Buffer, name: string) => {
    const { body } = await upload(bytes, name, 'application/pdf', true);
    run("INSERT INTO notebook_sources (notebook_id, attachment_id, added_at) VALUES ('imgs', ?, 1)", body[0].id);
    startImages();
    for (const end = Date.now() + 30_000; !get('SELECT 1 FROM source_image_scans WHERE attachment_id = ?', body[0].id); await new Promise((r) => setTimeout(r, 100))) if (Date.now() > end) assert.fail('no scan');
    return body[0].id as string;
  };
  const figure = scan('Hình 1');
  const tall = '0 0 300 400'; // the picture does not fill it
  const id = await add(pdf([`Text before ${'word '.repeat(9)}`, figure, 'After'], tall), 'fig.pdf');
  const [pic, ...more] = picturesIn(id, 0, text(id).length);
  assert.equal(more.length, 0);
  assert.deepEqual([pic.width, pic.height], [1200, 800]);
  const served = await fetch(`${base}/uploads/${pic.id}`);
  assert.ok(['image/png', 'image/jpeg'].includes(served.headers.get('content-type') ?? ''));
  assert.equal(picturesIn(id, 0, 3).length, 0); // page 1 has none

  assert.equal(picturesIn(await add(pdf([figure]), 'full.pdf'), 0, 1).length, 0); // fills its page, like a scan
  const logos = await add(pdf([figure, figure, figure, 'Text'], tall), 'logo.pdf');
  assert.equal(get<{ n: number }>('SELECT count(*) AS n FROM source_images WHERE attachment_id = ?', logos)!.n, 0); // on every page

  dropUnusedAttachments([pic.id]);
  assert.ok(existsSync(path.join(UPLOAD_DIR, pic.id))); // kept while its document is
  run("DELETE FROM notebook_sources WHERE attachment_id = ?", id);
  dropUnusedAttachments([id]);
  assert.ok(!existsSync(path.join(UPLOAD_DIR, pic.id)));
  assert.equal(get('SELECT 1 FROM attachments WHERE id = ?', pic.id), undefined);
});

test('a file other than a PDF is refused over 50 MB, a PDF over 3000 pages', async () => {
  const count = () => (db.prepare('SELECT COUNT(*) AS n FROM attachments').get() as { n: number }).n;
  const before = count();
  const { status, body } = await upload('a'.repeat(51 * 1024 * 1024), 'big.txt', 'text/plain');
  assert.equal(status, 400);
  assert.match(body.error, /larger than 50 MB \(a PDF may be up to 500 MB\)/);
  const long = await upload(pdf(Array.from({ length: 3001 }, (_, i) => `Trang ${i + 1}`)), 'long.pdf', 'application/pdf');
  assert.equal(long.status, 400);
  assert.match(long.body.error, /long\.pdf has 3001 pages; a file may have up to 3000: split it into parts/);
  assert.equal(count(), before);
  const files = readdirSync(UPLOAD_DIR).length;
  assert.equal((await upload(pdf(['Trang một', 'Trang hai']), 'ok.pdf', 'application/pdf')).status, 200); // still reading after a refusal
  assert.equal(readdirSync(UPLOAD_DIR).length, files + 1); // the refused files are gone
});

test('a stopped job goes on from where it was: pages already read are not read again', async () => {
  writeFileSync(path.join(UPLOAD_DIR, 'resume'), pdf([scan('Trang thứ nhất'), scan('Thanh ghi và bộ nhớ')]));
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'resume', 'r.pdf', 'application/pdf', 1, '', Date.now());
  run("INSERT INTO ocr_jobs VALUES ('resume', 'running', '[1,2]', NULL, ?, ?)", Date.now(), Date.now());
  run("INSERT INTO ocr_pages VALUES ('resume', 1, 'SENTINEL read before the restart', 90)");
  startOcr();
  await done('resume');
  assert.equal(get<{ text: string }>("SELECT text FROM ocr_pages WHERE attachment_id = 'resume' AND page = 1")?.text, 'SENTINEL read before the restart');
  const t = text('resume');
  assert.ok(t.startsWith('SENTINEL read before the restart'), t);
  assert.ok(plain(t).includes('thanh ghi'), t);
  assert.ok(existsSync(path.join(UPLOAD_DIR, 'resume')));
});

test('ocr=pdf queues scanned PDFs for chat/Trevs while keeping images un-OCR\'d and exposing GET /uploads/:id/ocr', async () => {
  const form = new FormData();
  form.append('files', new Blob([new Uint8Array(pdf([scan('Bộ nhớ đệm')]))], { type: 'application/pdf' }), 'chat-scan.pdf');
  const res = await fetch(`${base}/uploads?ocr=pdf`, { method: 'POST', body: form });
  assert.equal(res.status, 200);
  const [{ id, ocr }] = (await res.json()) as [{ id: string; ocr?: boolean }];
  assert.equal(ocr, true);
  assert.equal(job(id).pages, '[1]');
  await done(id);

  const statusRes = await fetch(`${base}/uploads/${id}/ocr`);
  assert.equal(statusRes.status, 200);
  const statusJson = (await statusRes.json()) as { ocr: { status: string; done: number; total: number }; tokens: number };
  assert.equal(statusJson.ocr.status, 'done');
  assert.equal(statusJson.ocr.done, 1);
  assert.equal(statusJson.ocr.total, 1);
  assert.ok(statusJson.tokens > 0);
  assert.ok(plain(text(id)).includes('bo nho dem'));

  const imgForm = new FormData();
  imgForm.append('files', new Blob([new Uint8Array(scan('Ảnh chat'))], { type: 'image/jpeg' }), 'chat-img.jpg');
  const imgRes = await fetch(`${base}/uploads?ocr=pdf`, { method: 'POST', body: imgForm });
  assert.equal(imgRes.status, 200);
  const [imgRow] = (await imgRes.json()) as [{ id: string; ocr?: boolean }];
  assert.equal(imgRow.ocr, undefined);
  assert.equal(job(imgRow.id), undefined);
  assert.equal(text(imgRow.id), null);
});

test('GET /projects/:id exposes OCR status and low-confidence count on scanned PDF files', async () => {
  const created = await fetch(`${base}/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'TrevOCR' }),
  });
  assert.equal(created.status, 200);
  const pid = ((await created.json()) as { project: { id: string } }).project.id;

  const form = new FormData();
  form.append('files', new Blob([new Uint8Array(pdf([scan('Bộ nhớ đệm')]))], { type: 'application/pdf' }), 'trev-scan.pdf');
  const up = await fetch(`${base}/uploads?ocr=pdf`, { method: 'POST', body: form });
  assert.equal(up.status, 200);
  const [{ id: fileId }] = (await up.json()) as [{ id: string }];

  const attach = await fetch(`${base}/projects/${pid}/files`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: [{ id: fileId, path: 'trev-scan.pdf' }] }),
  });
  assert.equal(attach.status, 200);
  await done(fileId);

  const view = await fetch(`${base}/projects/${pid}`);
  assert.equal(view.status, 200);
  const body = (await view.json()) as { files: { id: string; ocr?: { status: string; done: number; total: number } }[] };
  const f = body.files.find((x) => x.id === fileId);
  assert.equal(f?.ocr?.status, 'done');
  assert.equal(f?.ocr?.done, 1);
  assert.equal(f?.ocr?.total, 1);
});
