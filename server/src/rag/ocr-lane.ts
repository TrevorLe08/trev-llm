import { parentPort, workerData } from 'node:worker_threads';
import { createWorker, type Worker } from 'tesseract.js';
import { getDocumentProxy, renderPageAsImage } from 'unpdf';
import { pdfPages } from '../core/documents.ts';

// One OCR lane, run as a thread by ocr.ts so that drawing a page (heavy, and on this thread) never stalls the server.
// It opens the PDF once, then answers one request at a time: read a page (render it, Tesseract it), or give the text layer.
const DPI = 250;
const MAX_WIDTH = 2500; // px of a rendered page

const { file, langPath } = workerData as { file: string; langPath: string };
const port = parentPort!;
let doc: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
let tesseract: Worker | undefined;

port.on('message', async (m: { type: 'page'; page: number } | { type: 'layer' }) => {
  try {
    // by url, so PDF.js reads the file as it needs it instead of every lane holding a copy of a 300 MB scan
    doc ??= await getDocumentProxy(undefined as never, { url: file });
  } catch (err) {
    return port.postMessage({ type: 'fatal', message: `Could not open the PDF: ${(err as Error).message}` });
  }
  if (m.type === 'layer') {
    try {
      return port.postMessage({ type: 'layer', pages: await pdfPages(doc) });
    } catch (err) {
      return port.postMessage({ type: 'fatal', message: `Could not read the PDF: ${(err as Error).message}` });
    }
  }
  try {
    const page = await doc.getPage(m.page);
    const scale = Math.min(DPI / 72, MAX_WIDTH / page.getViewport({ scale: 1 }).width);
    const png = await renderPageAsImage(doc, m.page, { canvasImport: () => import('@napi-rs/canvas'), scale });
    page.cleanup();
    // cacheMethod none: the language data is not copied into the working folder; errorHandler: a failed page rejects
    // its own call, it must not crash the thread
    tesseract ??= await createWorker('vie', 1, { langPath, gzip: true, cacheMethod: 'none', errorHandler: () => {} });
    const { data } = await tesseract.recognize(Buffer.from(png));
    port.postMessage({ type: 'page', page: m.page, text: data.text, confidence: data.confidence });
  } catch {
    const broken = tesseract;
    tesseract = undefined; // the next page starts on a fresh worker
    void broken?.terminate();
    port.postMessage({ type: 'page', page: m.page, text: '', confidence: 0 });
  }
});
