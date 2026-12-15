import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-tess-test-'));
process.env.DATA_DIR = dataDir;
const { db } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { settings } = await import('../../src/routes/settings.ts');
const { detectTesseract, ensureNativeTessdata, parseTsv, recognizeNative } = await import('../../src/rag/tesseract.ts');

const app = express().use(express.json()).use('/settings', settings);
app.use(((err, _req, res, _next) => void res.status(err instanceof HttpError ? err.status : 400).json({ error: err.message })) as ErrorRequestHandler);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(() => {
  server.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('parseTsv reconstructs Vietnamese + English paragraphs, averages word confidence, and ignores malformed rows', () => {
  const tsv = [
    'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
    '1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t',
    '4\t1\t1\t1\t1\t0\t10\t10\t200\t30\t-1\t',
    '5\t1\t1\t1\t1\t1\t10\t10\t40\t30\t90\tBộ',
    '5\t1\t1\t1\t1\t2\t55\t10\t40\t30\t80\tnhớ',
    '5\t1\t1\t1\t2\t1\t10\t50\t40\t30\t70\tCache',
    '5\t1\t2\t1\t1\t1\t10\t120\t40\t30\t100\tRAM',
    'bad\tline',
    '5\t1\t2\t1\t1\t2\t60\t120\t40\t30\t-1\t',
  ].join('\n');
  const parsed = parseTsv(tsv);
  assert.equal(parsed.text, 'Bộ nhớ\nCache\n\nRAM');
  assert.equal(parsed.confidence, 85);
  assert.deepEqual(parseTsv(''), { text: '', confidence: 0 });
  assert.deepEqual(parseTsv('level\tpage_num\n1\t1\t0'), { text: '', confidence: 0 });
});

test('PUT /settings/ocr rejects relative paths, traversal, non-tesseract executables, and missing files; null resets', async () => {
  const put = async (pathVal: string | null) => {
    const r = await fetch(`${base}/settings/ocr`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: pathVal }),
    });
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };

  assert.equal((await put('tesseract.exe')).status, 400);
  assert.equal((await put('..\\..\\tesseract.exe')).status, 400);
  assert.equal((await put(process.execPath)).status, 400); // node.exe must never be accepted as tesseract
  assert.equal((await put(path.join(dataDir, 'tesseract.exe'))).status, 400); // does not exist

  const reset = await put(null);
  assert.equal(reset.status, 200);
  assert.equal(reset.body.customPath, null);

  const getRes = await fetch(`${base}/settings/ocr`);
  assert.equal(getRes.status, 200);
  const status = (await getRes.json()) as { engine: string };
  assert.ok(status.engine === 'native' || status.engine === 'wasm');
});

test('detectTesseract respects OCR_ENGINE=wasm override, ensureNativeTessdata unpacks vie.traineddata, and recognizeNative rejects missing binary', async () => {
  const prev = process.env.OCR_ENGINE;
  process.env.OCR_ENGINE = 'wasm';
  try {
    assert.equal(detectTesseract().engine, 'wasm');
  } finally {
    if (prev === undefined) delete process.env.OCR_ENGINE;
    else process.env.OCR_ENGINE = prev;
  }

  const require = createRequire(import.meta.url);
  const langPath = path.join(path.dirname(require.resolve('@tesseract.js-data/vie')), '4.0.0_best_int');
  const dir = ensureNativeTessdata(langPath, dataDir);
  const trained = path.join(dir, 'vie.traineddata');
  assert.ok(existsSync(trained));
  assert.ok(statSync(trained).size > 100_000);
  assert.ok(readFileSync(trained).subarray(0, 2).length === 2);

  await assert.rejects(
    () => recognizeNative(path.join(dataDir, 'missing-tesseract'), Buffer.from([1, 2, 3]), { timeoutMs: 2000 }),
    /ENOENT|spawn|failed/i,
  );
});
