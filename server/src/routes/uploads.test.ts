import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, get, run, UPLOAD_DIR } = await import('../core/db.ts');
const { HttpError } = await import('../core/http.ts');
const { pageAt, pdfText } = await import('../core/documents.ts');
const { uploads, pageStarts } = await import('./uploads.ts');

const app = express().use('/uploads', uploads);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => {
  server.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

// A small real PDF, one line of text per page ('' = an empty page).
function tinyPdf(pages: string[]) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  pages.forEach((t, i) => {
    const s = t ? `BT /F1 12 Tf 72 720 Td (${t}) Tj ET` : '';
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
  return new TextEncoder().encode(out);
}

test('pdfText keeps where each page starts; pageAt finds the page of a character', async () => {
  const { text, starts } = await pdfText(tinyPdf(['Solar   power', '', 'Wind power', 'Storage']));
  assert.equal(text, 'Solar power\n\nWind power\n\nStorage');
  assert.deepEqual(starts, [0, 11, 13, 25]);
  assert.equal(text.slice(starts[2], starts[2] + 10), 'Wind power');
  assert.equal(pageAt(starts, 0), 1);
  assert.equal(pageAt(starts, 10), 1);
  assert.equal(pageAt(starts, 13), 3);
  assert.equal(pageAt(starts, 24), 3);
  assert.equal(pageAt(starts, 26), 4);
  assert.equal(pageAt([0], 5), 1);
});

test('an uploaded PDF keeps its page starts; one from before is read again from its file', async () => {
  const form = new FormData();
  form.append('files', new Blob([tinyPdf(['Page one', 'Page two'])], { type: 'application/pdf' }), 'notes.pdf');
  const [up] = (await (await fetch(`${base}/uploads`, { method: 'POST', body: form })).json()) as { id: string }[];
  assert.equal(get<{ text: string }>('SELECT text FROM attachments WHERE id = ?', up.id)?.text, 'Page one\n\nPage two');
  assert.deepEqual(await pageStarts(up.id), [0, 10]);

  // Uploaded earlier: merged text, no page starts. The file is read again and its text replaced to fit them.
  writeFileSync(path.join(UPLOAD_DIR, 'old'), tinyPdf(['First', 'Second']));
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'old', 'old.pdf', 'application/pdf', 1, 'First\nSecond', Date.now());
  assert.deepEqual(await pageStarts('old'), [0, 7]);
  assert.equal(get<{ text: string }>('SELECT text FROM attachments WHERE id = ?', 'old')?.text, 'First\n\nSecond');
  assert.equal(get<{ n: number }>('SELECT COUNT(*) AS n FROM attachment_pages WHERE attachment_id = ?', 'old')?.n, 1);

  // Not a PDF, a PDF whose file is gone, or one that does not read: no pages.
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'txt', 'a.txt', 'text/plain', 1, 'hi', Date.now());
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'gone', 'g.pdf', 'application/pdf', 1, 'x', Date.now());
  writeFileSync(path.join(UPLOAD_DIR, 'bad'), 'not a pdf');
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'bad', 'b.pdf', 'application/pdf', 1, 'x', Date.now());
  for (const id of ['txt', 'gone', 'bad', 'nobody']) assert.equal(await pageStarts(id), null, id);

  // Deleting the upload deletes its pages.
  run('DELETE FROM attachments WHERE id = ?', 'old');
  assert.equal(get('SELECT 1 FROM attachment_pages WHERE attachment_id = ?', 'old'), undefined);
});
