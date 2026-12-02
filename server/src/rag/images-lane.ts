import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { extractImages, getDocumentProxy } from 'unpdf';
import { officeImages } from '../core/documents.ts';

// Takes the pictures out of one document, on a thread of its own (rag/images.ts) so decoding them never stalls the server.
// Only the ones worth showing are kept: not icons, not what fills a whole page (a slide's background, a scan) and not
// what comes back page after page (a logo).
const [MIN_WIDTH, MIN_HEIGHT] = [120, 80];
const REPEATED = 3;
const MAX_PICTURES = 1000;
const MAX_PNG = 1024 * 1024; // bytes: a bigger one is a photo, better as a JPEG

const { file, name, dir, pdf } = workerData as { file: string; name: string; dir: string; pdf: boolean };

export interface Found {
  id: string;
  page: number | null;
  slide: number;
  at: number;
  width: number;
  height: number;
  mime: string;
  size: number;
}
const found: (Found & { hash: string })[] = [];
const times = new Map<string, number>();
// Counts it; past the limit it is known to be a logo, so it is not even encoded.
const worthKeeping = (hash: string) => (times.set(hash, (times.get(hash) ?? 0) + 1).get(hash) ?? 0) < REPEATED;

function keep(hash: string, bytes: Uint8Array, mime: string, width: number, height: number, where: { page: number | null; slide: number; at: number }) {
  const id = randomUUID();
  parentPort!.postMessage({ type: 'wrote', id }); // first: if writing crashes the thread, the parent still removes it
  writeFileSync(path.join(dir, id), bytes);
  found.push({ id, hash, mime, width, height, size: bytes.length, ...where });
}

function encode(data: Uint8ClampedArray, width: number, height: number, channels: number) {
  if (![1, 3, 4].includes(channels) || data.length < width * height * channels) throw new Error('Unsupported pixel layout');
  const canvas = createCanvas(width, height);
  const g = canvas.getContext('2d');
  const rgba = g.createImageData(width, height);
  for (let i = 0, j = 0; i < width * height; i++, j += channels) {
    const o = i * 4;
    rgba.data[o] = data[j];
    rgba.data[o + 1] = data[channels === 1 ? j : j + 1];
    rgba.data[o + 2] = data[channels === 1 ? j : j + 2];
    rgba.data[o + 3] = channels === 4 ? data[j + 3] : 255;
  }
  g.putImageData(rgba, 0, 0);
  const png = canvas.toBuffer('image/png');
  return png.length > MAX_PNG ? { bytes: canvas.toBuffer('image/jpeg', 85), mime: 'image/jpeg' } : { bytes: png, mime: 'image/png' };
}

async function fromPdf() {
  const doc = await getDocumentProxy(undefined as never, { url: file });
  for (let n = 1; n <= doc.numPages && found.length < MAX_PICTURES; n++) {
    const page = await doc.getPage(n);
    const { width: pw, height: ph } = page.getViewport({ scale: 1 });
    for (const im of await extractImages(doc, n).catch(() => [])) {
      // shortcut: extractImages gives no placement, so "fills the page" is guessed: the page's shape AND at least ~72 dpi
      // over its whole width (a scan, a slide background). A 16:9 chart drawn small on a 16:9 page is kept; read the
      // operator list's transforms if real placement is ever needed.
      if (im.width < MIN_WIDTH || im.height < MIN_HEIGHT || (Math.abs(im.width / im.height - pw / ph) < 0.03 && im.width >= pw * 0.9)) continue;
      const hash = createHash('sha1').update(im.data).digest('hex');
      if (!worthKeeping(hash)) continue;
      try {
        const { bytes, mime } = encode(im.data, im.width, im.height, im.channels);
        keep(hash, bytes, mime, im.width, im.height, { page: n, slide: 0, at: 0 });
      } catch {
        // a picture that does not decode is left out, not the document
      }
    }
    page.cleanup();
  }
  // free PDF.js's memory for the document (its types here leave destroy out)
  await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
}

async function fromOffice() {
  for (const p of officeImages(new Uint8Array(readFileSync(file)), name).slice(0, MAX_PICTURES)) {
    const hash = createHash('sha1').update(p.bytes).digest('hex');
    if (!worthKeeping(hash)) continue;
    try {
      const { width, height } = await loadImage(Buffer.from(p.bytes));
      if (width >= MIN_WIDTH && height >= MIN_HEIGHT) keep(hash, p.bytes, p.mime, width, height, { page: null, slide: p.slide, at: p.at });
    } catch {
      // as above
    }
  }
}

await (pdf ? fromPdf() : fromOffice());
for (const f of found) if (times.get(f.hash)! >= REPEATED) rmSync(path.join(dir, f.id), { force: true });
parentPort!.postMessage({ type: 'done', found: found.filter((f) => times.get(f.hash)! < REPEATED).map(({ hash: _hash, ...f }) => f) });
