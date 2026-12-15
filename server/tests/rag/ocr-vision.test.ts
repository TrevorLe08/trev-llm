import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createCanvas } from '@napi-rs/canvas';
import express, { type ErrorRequestHandler } from 'express';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-ocr-vision-'));
process.env.DATA_DIR = dataDir;
const { db, get, run, UPLOAD_DIR } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { setLocalOnlyMode } = await import('../../src/chat/privacy.ts');
const { resetPaidGuardState } = await import('../../src/chat/paid-guard.ts');
const { notebooks } = await import('../../src/routes/notebooks.ts');
const { uploads } = await import('../../src/routes/uploads.ts');
const { settings } = await import('../../src/routes/settings.ts');

let mockVisionCap = true;
const seen: { model: string; messages: { role: string; content: unknown }[] }[] = [];
let mockReply = 'Trang 2 đọc bằng vision.';
const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) {
    return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        object: 'list',
        data: [
          { id: 'vision-m', object: 'model', capabilities: { vision: true } },
          { id: 'text-only', object: 'model', capabilities: { vision: false } },
          ...(mockVisionCap ? [] : []),
        ],
      }),
    );
  }
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    seen.push(JSON.parse(raw));
    const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'vision-m', ...(c as object) })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: mockReply } }] }));
    res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
    res.write(chunk({ choices: [], usage: { prompt_tokens: 120, completion_tokens: 15 } }));
    res.end('data: [DONE]\n\n');
  });
});
await once(mock.listen(0, '127.0.0.1'), 'listening');
const mockBase = `http://127.0.0.1:${(mock.address() as AddressInfo).port}/v1`;

run("INSERT INTO providers (id, name, kind, base_url, api_key, location, category) VALUES ('loc', 'Local', 'openai', ?, '', 'local', 'local')", mockBase);
run("INSERT INTO providers (id, name, kind, base_url, api_key, location, category, guard_json) VALUES ('paid', 'PaidCloud', 'openai', ?, 'sk-test', 'cloud', 'paid', ?)", mockBase, JSON.stringify({ dailyTokenLimit: 100 }));

const app = express().use(express.json()).use('/notebooks', notebooks).use('/uploads', uploads).use('/settings', settings);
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

function scan(line: string) {
  const c = createCanvas(600, 400);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 600, 400);
  g.fillStyle = '#000';
  g.font = '48px Arial';
  g.fillText(line, 40, 200);
  return c.toBuffer('image/jpeg', 90);
}

function twoPagePdf() {
  const pages = [scan('Page 1'), scan('Page 2')];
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
  obj(2, '<< /Type /Pages /Kids [4 0 R 7 0 R] /Count 2 >>');
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((p, i) => {
    const n = 4 + i * 3;
    const draw = 'q 300 0 0 200 0 0 cm /Im0 Do Q';
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width 600 /Height 400 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.length} >>\nstream\n`, p, '\nendstream');
  });
  const xref = len;
  add(`xref\n0 10\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  add(`trailer\n<< /Size 10 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

const post = async (url: string, body: unknown) => {
  const r = await fetch(`${base}${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};

test('vision OCR enforces localOnlyMode, Paid daily quota, Auto, vision capability, and empty-low guards via real routes', async () => {
  resetPaidGuardState();
  setLocalOnlyMode(false);
  run("INSERT INTO notebooks (id, name, created_at, updated_at) VALUES ('nb-v', 'V', 1, 1)");
  writeFileSync(path.join(UPLOAD_DIR, 'att-v'), twoPagePdf());
  run("INSERT INTO attachments VALUES ('att-v', 'scan.pdf', 'application/pdf', 100, 'Page one text\n\ngarbled', 1)");
  run("INSERT INTO notebook_sources (notebook_id, attachment_id, added_at) VALUES ('nb-v', 'att-v', 1)");
  run("INSERT INTO ocr_jobs VALUES ('att-v', 'done', '[1,2]', NULL, 1, 1)");
  run("INSERT INTO ocr_pages VALUES ('att-v', 1, 'Page one text', 92)");
  run("INSERT INTO ocr_pages VALUES ('att-v', 2, 'garbled', 35)");

  seen.length = 0;

  // 1. Local-only mode blocks cloud provider before any outbound call or DB write
  setLocalOnlyMode(true);
  const blockedLocal = await post('/notebooks/nb-v/sources/att-v/ocr-vision', { providerId: 'paid', model: 'vision-m' });
  assert.equal(blockedLocal.status, 400);
  assert.equal(seen.length, 0);
  assert.equal(get<{ confidence: number }>("SELECT confidence FROM ocr_pages WHERE attachment_id = 'att-v' AND page = 2")?.confidence, 35);
  setLocalOnlyMode(false);

  // 2. Paid provider daily limit blocks when exhausted
  run("INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, 'paid', 'vision-m', 'chat', 150, 0, 0)", Date.now());
  const blockedQuota = await post('/notebooks/nb-v/sources/att-v/ocr-vision', { providerId: 'paid', model: 'vision-m' });
  assert.equal(blockedQuota.status, 429);
  assert.equal(seen.length, 0);

  // 3. Auto model rejected
  const autoRes = await post('/notebooks/nb-v/sources/att-v/ocr-vision', { providerId: 'loc', model: 'auto' });
  assert.equal(autoRes.status, 400);

  // 4. Non-vision model rejected
  const textRes = await post('/notebooks/nb-v/sources/att-v/ocr-vision', { providerId: 'loc', model: 'text-only' });
  assert.equal(textRes.status, 400);
  assert.match(textRes.body.error, /does not support vision/);
  assert.equal(seen.length, 0);

  // 5. Happy path: only low-confidence page 2 is sent as image_url; rebuilt text + usage logged + low drops to 0
  run("INSERT INTO rag_indexed VALUES ('att-v')");
  const started = await post('/notebooks/nb-v/sources/att-v/ocr-vision', { providerId: 'loc', model: 'vision-m' });
  assert.equal(started.status, 200);

  // Wait until vision finishes and low drops to 0
  let ocrState: any;
  for (let i = 0; i < 100; i++) {
    const r = await fetch(`${base}/uploads/att-v/ocr`);
    const d = (await r.json()) as { ocr: any };
    ocrState = d.ocr;
    if (!ocrState?.vision && ocrState?.low === 0) break;
    await new Promise((res) => setTimeout(res, 50));
  }
  assert.equal(ocrState?.low, 0);
  assert.equal(seen.length, 1);
  const parts = seen[0].messages[1].content as { type: string; text?: string; image_url?: { url: string } }[];
  assert.match(parts[0].text ?? '', /Page 2/);
  assert.match(parts[1].image_url?.url ?? '', /^data:image\/png;base64,/);

  const p2 = get<{ text: string; confidence: number }>("SELECT text, confidence FROM ocr_pages WHERE attachment_id = 'att-v' AND page = 2");
  assert.equal(p2?.text, 'Trang 2 đọc bằng vision.');
  assert.equal(p2?.confidence, 99);
  const att = get<{ text: string }>("SELECT text FROM attachments WHERE id = 'att-v'");
  assert.match(att?.text ?? '', /Page one text[\s\S]*Trang 2 đọc bằng vision\./);
  assert.equal(get("SELECT 1 FROM rag_indexed WHERE attachment_id = 'att-v'"), undefined);
  const usage = get<{ kind: string }>("SELECT kind FROM usage_log WHERE provider_id = 'loc' AND kind = 'ocr'");
  assert.equal(usage?.kind, 'ocr');

  // 6. Calling again when 0 low-confidence pages remain returns 400 via both routes
  const noneLeftNb = await post('/notebooks/nb-v/sources/att-v/ocr-vision', { providerId: 'loc', model: 'vision-m' });
  assert.equal(noneLeftNb.status, 400);
  const noneLeftUp = await post('/uploads/att-v/ocr-vision', { providerId: 'loc', model: 'vision-m' });
  assert.equal(noneLeftUp.status, 400);
});

test('Vision OCR role defaults to null (Same as chat), enforces localOnly, tests multimodal, and overrides chat model', async () => {
  setLocalOnlyMode(false);
  const initial = await (await fetch(`${base}/settings/ocr-model`)).json();
  assert.deepEqual(initial, { choice: null });

  const putRole = async (choice: unknown) => {
    const r = await fetch(`${base}/settings/ocr-model`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ choice }),
    });
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };

  setLocalOnlyMode(true);
  const cloudBlocked = await putRole({ providerId: 'paid', model: 'vision-m' });
  assert.equal(cloudBlocked.status, 400);
  setLocalOnlyMode(false);

  const saved = await putRole({ providerId: 'loc', model: 'vision-m' });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.choice, { providerId: 'loc', model: 'vision-m' });

  seen.length = 0;
  mockReply = 'OK';
  const testRes = await post('/settings/ocr/test', { choice: { providerId: 'loc', model: 'vision-m' } });
  assert.equal(testRes.status, 200);
  assert.equal(testRes.body.sample, 'OK');
  assert.equal(seen.length, 1);
  assert.match(JSON.stringify(seen[0].messages[0].content), /data:image\/png;base64,/);

  // With dedicated role set, ocr-vision works even when body omits providerId/model (or top bar is Auto)
  run("INSERT OR REPLACE INTO ocr_pages VALUES ('att-v', 2, 'blurry', 30)");
  seen.length = 0;
  mockReply = 'Dedicated role read page 2.';
  const runViaRole = await post('/notebooks/nb-v/sources/att-v/ocr-vision', {});
  assert.equal(runViaRole.status, 200);
  for (let i = 0; i < 100; i++) {
    const d = (await (await fetch(`${base}/uploads/att-v/ocr`)).json()) as { ocr: any };
    if (!d.ocr?.vision && d.ocr?.low === 0) break;
    await new Promise((res) => setTimeout(res, 50));
  }
  assert.equal(seen.length, 1);
  assert.equal(seen[0].model, 'vision-m');
  assert.equal(get<{ text: string }>("SELECT text FROM ocr_pages WHERE attachment_id = 'att-v' AND page = 2")?.text, 'Dedicated role read page 2.');

  // Resetting to null restores "Same as chat"
  const reset = await putRole(null);
  assert.equal(reset.status, 200);
  assert.deepEqual(reset.body, { choice: null });
  run("INSERT OR REPLACE INTO ocr_pages VALUES ('att-v', 2, 'blurry', 30)");
  const needsModelAgain = await post('/notebooks/nb-v/sources/att-v/ocr-vision', {});
  assert.equal(needsModelAgain.status, 400);
});
