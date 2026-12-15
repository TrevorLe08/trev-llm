import { readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { createWorker, type Worker } from 'tesseract.js';
import { getDocumentProxy, renderPageAsImage } from 'unpdf';
import { pdfPages } from '../core/documents.ts';
import { grey } from './grey.ts';
import { recognizeNative } from './tesseract.ts';

// One OCR lane, run as a thread by ocr.ts so that drawing a page (heavy, and on this thread) never stalls the server.
// It opens the PDF once, then answers one request at a time: read a page (render it, Tesseract it), give the text layer,
// or draw a page for a model to look at. An image is a file of one page with no text layer.
const DPI = 250;
const MAX_WIDTH = 2500; // px of a rendered page
const LOOK = { dpi: 150, width: 1600 }; // a page for a model: enough to read a formula, a fraction of the tokens
const [MIN_CONFIDENCE, MIN_LETTERS] = [60, 4]; // below these, what OCR found in an image is noise; a short label is still text

const { file, langPath, image, nativeBin, tessdataDir, timeoutMs } = workerData as {
  file: string;
  langPath: string;
  image?: boolean;
  nativeBin?: string | null;
  tessdataDir?: string | null;
  timeoutMs?: number;
};
const port = parentPort!;
let doc: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
let tesseract: Worker | undefined;

async function draw(n: number, dpi: number, width: number) {
  const page = await doc!.getPage(n);
  const scale = Math.min(dpi / 72, width / page.getViewport({ scale: 1 }).width);
  const png = await renderPageAsImage(doc!, n, { canvasImport: () => import('@napi-rs/canvas'), scale });
  page.cleanup();
  return Buffer.from(png);
}

port.on('message', async (m: { type: 'page'; page: number } | { type: 'render'; page: number; dpi?: number; width?: number } | { type: 'layer' }) => {
  try {
    // by url, so PDF.js reads the file as it needs it instead of every lane holding a copy of a 300 MB scan
    if (!image) doc ??= await getDocumentProxy(undefined as never, { url: file });
  } catch (err) {
    return port.postMessage({ type: 'fatal', message: `Could not open the PDF: ${(err as Error).message}` });
  }
  if (m.type === 'layer') {
    try {
      return port.postMessage({ type: 'layer', pages: image ? [''] : await pdfPages(doc!) });
    } catch (err) {
      return port.postMessage({ type: 'fatal', message: `Could not read the PDF: ${(err as Error).message}` });
    }
  }
  if (m.type === 'render') {
    try {
      return port.postMessage({ type: 'png', png: await draw(m.page, m.dpi ?? LOOK.dpi, m.width ?? LOOK.width) });
    } catch (err) {
      return port.postMessage({ type: 'fatal', message: `Could not draw page ${m.page}: ${(err as Error).message}` });
    }
  }
  try {
    const picture = await grey(image ? readFileSync(file) : await draw(m.page, DPI, MAX_WIDTH));
    let data: { text: string; confidence: number } | undefined;
    if (nativeBin) {
      try {
        data = await recognizeNative(nativeBin, picture, { tessdataDir, timeoutMs: timeoutMs ?? 180_000 });
      } catch {
        data = undefined;
      }
    }
    if (!data) {
      try {
        // cacheMethod none: the language data is not copied into the working folder; errorHandler: a failed page rejects
        // its own call, it must not crash the thread. Tesseract that cannot start (language data missing, WASM failing)
        // fails the job with its reason instead of saving every page as empty.
        tesseract ??= await createWorker('vie', 1, { langPath, gzip: true, cacheMethod: 'none', errorHandler: () => {} });
      } catch (err) {
        return port.postMessage({ type: 'fatal', message: `OCR could not start: ${(err as Error)?.message ?? err}` });
      }
      const res = await tesseract.recognize(picture);
      data = { text: res.data.text, confidence: res.data.confidence };
    }
    // an image with no text worth keeping (a photo, a diagram) stays a picture, for a model to look at
    const none = image && (data.confidence < MIN_CONFIDENCE || data.text.replace(/\s/g, '').length < MIN_LETTERS);
    port.postMessage({ type: 'page', page: m.page, text: none ? '' : data.text, confidence: data.confidence });
  } catch {
    const broken = tesseract;
    tesseract = undefined; // the next page starts on a fresh worker
    void broken?.terminate();
    port.postMessage({ type: 'page', page: m.page, text: '', confidence: 0 });
  }
});
