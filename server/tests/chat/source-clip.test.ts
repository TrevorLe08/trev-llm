import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import express, { type ErrorRequestHandler } from 'express';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-clip-test-'));
process.env.DATA_DIR = dataDir;
const { db, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { uploads } = await import('../../src/routes/uploads.ts');
const { notebookContext, notebookTools } = await import('../../src/chat/notebooks.ts');
const { attachmentUsed, contentUploadIdsOf, dropUnusedAttachments, sweepUnsentUploads } = await import('../../src/chat/store.ts');

const app = express().use(express.json()).use('/uploads', uploads);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(() => {
  server.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

// Minimal single- or multi-page PDF with vector shape + text operators (no embedded raster images).
function vectorPdf(pages: string[], box = '0 0 600 400') {
  const parts: Buffer[] = [];
  let len = 0;
  const add = (b: string | Buffer) => {
    const buf = Buffer.from(b);
    parts.push(buf);
    len += buf.length;
  };
  const at: number[] = [];
  const obj = (n: number, body: string) => {
    at[n] = len;
    add(`${n} 0 obj\n${body}\nendobj\n`);
  };
  add('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((stream, i) => {
    const n = 4 + i * 2;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [${box}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  });
  const xref = len;
  const total = 4 + pages.length * 2;
  add(`xref\n0 ${total}\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  add(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

const uploadFile = async (bytes: Buffer | string, name: string, type: string) => {
  const form = new FormData();
  form.append('files', new Blob([typeof bytes === 'string' ? bytes : new Uint8Array(bytes)], { type }), name);
  const res = await fetch(`${base}/uploads`, { method: 'POST', body: form });
  assert.equal(res.status, 200);
  return (await res.json()) as { id: string; name: string; mime: string }[];
};

const clipUrlId = (text: string) => {
  const m = /\/api\/uploads\/([\w-]+)/.exec(text);
  assert.ok(m, `Expected /api/uploads/<id> in: ${text}`);
  return m[1];
};

// Slide 1: left half blue flowchart box + arrow + "Start", right half C++ text.
const slideStream = [
  '0.1 0.2 0.7 RG 2 w 40 240 180 80 re S',
  '130 240 m 130 160 l S',
  'BT /F1 18 Tf 85 275 Td (Start) Tj ET',
  'BT /F1 16 Tf 340 280 Td (while i <= n) Tj ET',
].join('\n');

const nbId = 'nb-clip-1';
const now = Date.now();
run('INSERT INTO notebooks (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', nbId, 'DSA Slides', now, now);

const pdfRes = await uploadFile(vectorPdf([slideStream]), 'flowcharts.pdf', 'application/pdf');
const pdfId = pdfRes[0].id;
run('INSERT INTO notebook_sources (notebook_id, attachment_id, selected, added_at) VALUES (?, ?, 1, ?)', nbId, pdfId, now);

// PNG fixture (400x200) for direct image source cropping.
const imgCanvas = createCanvas(400, 200);
const imgCtx = imgCanvas.getContext('2d');
imgCtx.fillStyle = '#eee';
imgCtx.fillRect(0, 0, 400, 200);
imgCtx.fillStyle = '#0369a1';
imgCtx.fillRect(100, 50, 200, 100);
const pngBuf = await imgCanvas.encode('png');
const pngRes = await uploadFile(pngBuf, 'diagram.png', 'image/png');
const pngId = pngRes[0].id;
// Make sure the image source counts as readable even without OCR text.
run("UPDATE attachments SET text = '' WHERE id = ?", pngId);
run('INSERT INTO notebook_sources (notebook_id, attachment_id, selected, added_at) VALUES (?, ?, 1, ?)', nbId, pngId, now);

// Unselected PDF, plain text source, and PPTX source for rejection tests.
const hiddenRes = await uploadFile(vectorPdf([slideStream]), 'hidden.pdf', 'application/pdf');
const hiddenId = hiddenRes[0].id;
run('INSERT INTO notebook_sources (notebook_id, attachment_id, selected, added_at) VALUES (?, ?, 0, ?)', nbId, hiddenId, now);

const txtRes = await uploadFile('plain text notes', 'notes.txt', 'text/plain');
run('INSERT INTO notebook_sources (notebook_id, attachment_id, selected, added_at) VALUES (?, ?, 1, ?)', nbId, txtRes[0].id, now);

const pptxId = 'pptx-fake-id';
writeFileSync(path.join(UPLOAD_DIR, pptxId), 'placeholder');
run(
  'INSERT INTO attachments (id, name, mime, size, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  pptxId,
  'deck.pptx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  11,
  'slide text',
  now,
);
run('INSERT INTO notebook_sources (notebook_id, attachment_id, selected, added_at) VALUES (?, ?, 1, ?)', nbId, pptxId, now);

const sig = new AbortController().signal;
const getClipTool = (vision = true) => {
  const tools = new Map(notebookTools(nbId, [], () => vision));
  const entry = tools.get('source_clip');
  assert.ok(entry);
  return (args: Record<string, unknown>) => entry.run(args, sig);
};

test('source_clip crops vector PDF region (0..1000), paints opaque white background, and serves via GET /uploads/:id', async () => {
  const clip = getClipTool(true);
  const fullRes = await clip({ name: 'flowcharts.pdf', page: 1 });
  assert.equal(fullRes.ok, true);
  assert.ok(fullRes.shot);
  assert.ok(fullRes.image);
  const fullId = clipUrlId(fullRes.text);
  assert.equal(fullRes.shot, fullId);

  const halfRes = await clip({ name: 'flowcharts.pdf', page: 1, box: [0, 0, 500, 1000], label: 'loop flowchart' });
  assert.equal(halfRes.ok, true);
  assert.ok(halfRes.shot);
  assert.ok(halfRes.image);
  const halfId = clipUrlId(halfRes.text);
  assert.equal(halfRes.shot, halfId);
  assert.match(halfRes.text, /!\[short description\]\(\/api\/uploads\/[\w-]+\)/);

  const fetched = await fetch(`${base}/uploads/${halfId}`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.headers.get('content-type'), 'image/png');
  assert.equal(fetched.headers.get('x-content-type-options'), 'nosniff');
  const bytes = Buffer.from(await fetched.arrayBuffer());
  const fullImg = await loadImage(Buffer.from(fullRes.image!.image_url.url.split(',')[1], 'base64'));
  const halfImg = await loadImage(bytes);

  assert.ok(Math.abs(halfImg.width - Math.round(fullImg.width / 2)) <= 2, `Expected half width, got ${halfImg.width} vs full ${fullImg.width}`);
  assert.equal(halfImg.height, fullImg.height);

  // Corner pixel must be opaque white (#fff), not transparent PDF.js canvas alpha 0.
  const c = createCanvas(halfImg.width, halfImg.height);
  const g = c.getContext('2d');
  g.drawImage(halfImg, 0, 0);
  const px = g.getImageData(0, 0, 1, 1).data;
  assert.deepEqual([px[0], px[1], px[2], px[3]], [255, 255, 255, 255]);
});

test('source_clip accepts 0..1 normalized boxes and crops PNG image sources', async () => {
  const clip = getClipTool(true);
  const pdfNorm = await clip({ name: 'flowcharts.pdf', page: 1, box: [0, 0, 0.5, 0.5] });
  assert.equal(pdfNorm.ok, true);
  const pdfThousand = await clip({ name: 'flowcharts.pdf', page: 1, box: [0, 0, 500, 500] });
  assert.equal(pdfThousand.ok, true);
  const normImg = await loadImage(Buffer.from(pdfNorm.image!.image_url.url.split(',')[1], 'base64'));
  const thousandImg = await loadImage(Buffer.from(pdfThousand.image!.image_url.url.split(',')[1], 'base64'));
  assert.equal(normImg.width, thousandImg.width);
  assert.equal(normImg.height, thousandImg.height);

  const imgCrop = await clip({ name: 'diagram.png', box: [250, 250, 750, 750] });
  assert.equal(imgCrop.ok, true);
  const cropped = await loadImage(Buffer.from(imgCrop.image!.image_url.url.split(',')[1], 'base64'));
  assert.equal(cropped.width, 200);
  assert.equal(cropped.height, 100);
});

test('source_clip works for non-vision models on full-page clip without attaching image payload', async () => {
  const clip = getClipTool(false);
  const res = await clip({ name: 'flowcharts.pdf', page: 1 });
  assert.equal(res.ok, true);
  assert.equal(res.image, undefined);
  assert.ok(res.shot);
  assert.match(res.text, /\/api\/uploads\/[\w-]+/);
});

test('source_clip rejects unknown/unselected, non-clippable, bad-page, and invalid-box inputs cleanly', async () => {
  const clip = getClipTool(true);
  for (const args of [
    { name: 'missing.pdf', page: 1 },
    { name: 'hidden.pdf', page: 1 },
    { name: 'notes.txt', page: 1 },
    { name: 'deck.pptx', page: 1 },
    { name: 'flowcharts.pdf', page: 0 },
    { name: 'flowcharts.pdf', page: -1 },
    { name: 'flowcharts.pdf', page: 99 },
    { name: 'flowcharts.pdf', page: 1.5 },
    { name: 'flowcharts.pdf', page: 1, box: [0, 0, 500] },
    { name: 'flowcharts.pdf', page: 1, box: [600, 0, 200, 500] },
    { name: 'flowcharts.pdf', page: 1, box: [-1, 0, 500, 500] },
    { name: 'flowcharts.pdf', page: 1, box: [0, 0, 1001, 500] },
    { name: 'flowcharts.pdf', page: 1, box: [0, 0, 5, 5] },
  ]) {
    const r = await clip(args);
    assert.equal(r.ok, false, `Expected ok:false for ${JSON.stringify(args)}`);
  }
});

test('clipped upload survives 24h sweep when referenced in message content and is deleted when message goes', async () => {
  const clip = getClipTool(true);
  const clipped = await clip({ name: 'flowcharts.pdf', page: 1, box: [0, 0, 500, 1000] });
  assert.equal(clipped.ok, true);
  const clipId = clipUrlId(clipped.text);

  // Age attachment past 48h to simulate sweepUnsentUploads running a day+ later.
  const oldTime = Date.now() - 48 * 3600_000;
  run('UPDATE attachments SET created_at = ? WHERE id = ?', oldTime, clipId);

  const convId = 'conv-clip-retention';
  const msgId = 'msg-clip-retention';
  run('INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)', convId, 'Flowchart chat', now, now);
  run(
    'INSERT INTO messages (id, conversation_id, parent_id, role, content, attachments_json, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?)',
    msgId,
    convId,
    'assistant',
    `Here is the flowchart:\n\n![Start loop flowchart](/api/uploads/${clipId})`,
    '[]',
    now,
  );

  assert.equal(attachmentUsed(clipId), true);
  sweepUnsentUploads();
  assert.ok(get('SELECT id FROM attachments WHERE id = ?', clipId), 'Clipped image in message content must survive 24h sweep');
  assert.equal(existsSync(path.join(UPLOAD_DIR, clipId)), true);

  const msg = get<{ content: string }>('SELECT content FROM messages WHERE id = ?', msgId)!;
  const referenced = contentUploadIdsOf([msg]);
  assert.deepEqual(referenced, [clipId]);

  run('DELETE FROM messages WHERE id = ?', msgId);
  assert.equal(attachmentUsed(clipId), false);
  dropUnusedAttachments(referenced);
  assert.equal(get('SELECT id FROM attachments WHERE id = ?', clipId), undefined);
  assert.equal(existsSync(path.join(UPLOAD_DIR, clipId)), false);
});

test('notebookContext instructs the AI about source_clip when a PDF source has no raster pictures', async () => {
  const plan = await notebookContext(nbId, 8000, ['explain the loop flowchart']);
  assert.match(plan.lead ?? plan.text, /source_clip/);
});
