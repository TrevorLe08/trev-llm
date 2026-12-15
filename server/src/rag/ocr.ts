import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism, totalmem } from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { DATA_DIR, UPLOAD_DIR, all, get, run } from '../core/db.ts';
import { MAX_TEXT, garbled, joinPages } from '../core/documents.ts';
import { savePages } from '../routes/uploads.ts';
import { dropIndex } from './chunks.ts';
import { detectTesseract, ensureNativeTessdata } from './tesseract.ts';

// Reads the scanned pages of PDFs on this computer (Tesseract, no network), one file at a time in the background.
// Each page is saved as soon as it is read, so a job stopped by a restart goes on from where it was. The pages of a file
// are read by several lanes at once; a lane is a thread (ocr-lane.ts), so the server stays responsive. Half the CPU's
// threads, up to 8: on 16 threads (Core 7 240H) 8 lanes read a scanned page in 0.41 s against 0.54 s with 4, and 12 no faster.
// A lane drawing a 250 dpi page holds a few hundred MB, so a small-memory computer gets fewer: one per 2 GB.
const LANES = Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2), Math.floor(totalmem() / 2 ** 31)));
const PAGE_TIMEOUT = Number(process.env.OCR_PAGE_TIMEOUT_MS ?? 180_000); // a page that never comes back counts as a crash

const require = createRequire(import.meta.url);
let running = false;

// Vietnamese data alone reads the English words in a Vietnamese book as well as vie+eng, with fewer mistakes, in about half
// the time. The folder is used where it is installed: nothing is fetched.
const langPath = () => path.join(path.dirname(require.resolve('@tesseract.js-data/vie')), '4.0.0_best_int');

interface Job {
  attachment_id: string;
  pages: string;
}
type Reply = { type: 'page'; page: number; text: string; confidence: number } | { type: 'layer'; pages: string[] } | { type: 'png'; png: Uint8Array } | { type: 'fatal'; message: string };

// Starts the queue if it is not running; call it after adding a job.
export function startOcr() {
  if (running) return;
  running = true;
  void drain().catch((err) => console.error('OCR queue stopped:', err)); // a database error must not crash the server
}

export const ocrIdle = () => !running;

// At startup: the unfinished jobs, and a job for the PDF sources added before garbled pages were looked for.
export function resumeOcr() {
  run("DELETE FROM attachment_pages WHERE attachment_id IN (SELECT id FROM attachments WHERE mime LIKE 'image/%')"); // saved by earlier versions
  for (const a of all<{ id: string; text: string }>("SELECT id, text FROM attachments WHERE mime = 'application/pdf' AND text IS NOT NULL AND id IN (SELECT attachment_id FROM notebook_sources) AND id NOT IN (SELECT attachment_id FROM ocr_jobs)")) {
    const saved = get<{ starts: string }>('SELECT starts FROM attachment_pages WHERE attachment_id = ?', a.id);
    if (!saved || !existsSync(path.join(UPLOAD_DIR, a.id))) continue;
    const starts = JSON.parse(saved.starts) as number[];
    const pages = starts.flatMap((from, i) => (garbled(a.text.slice(from, starts[i + 1] ?? a.text.length)) ? [i + 1] : []));
    if (pages.length) run("INSERT INTO ocr_jobs VALUES (?, 'queued', ?, NULL, ?, ?)", a.id, JSON.stringify(pages), Date.now(), Date.now());
  }
  startOcr();
}

export const savedTesseractPath = () => get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'ocr_tesseract_path'")?.value ?? null;
export const ocrEngineStatus = () => detectTesseract(savedTesseractPath());

const laneData = (id: string) => {
  const det = ocrEngineStatus();
  const lp = langPath();
  const tessdataDir = det.engine === 'native' ? (det.langs.includes('vie') ? null : ensureNativeTessdata(lp, DATA_DIR)) : null;
  return {
    file: path.join(UPLOAD_DIR, id),
    langPath: lp,
    image: !!get('SELECT 1 FROM attachments WHERE id = ? AND mime LIKE ?', id, 'image/%'),
    nativeBin: det.bin,
    tessdataDir,
    timeoutMs: PAGE_TIMEOUT,
  };
};

/** Rebuilds `attachments.text`, `attachment_pages`, and search index from `ocr_pages` (after vision re-read). */
export async function rebuildOcrText(id: string) {
  if (!exists(id)) return;
  const workerData = laneData(id);
  let layer: string[];
  if (workerData.image) {
    layer = [''];
  } else {
    const lane = new Worker(new URL('./ocr-lane.ts', import.meta.url), { workerData });
    try {
      layer = ((await ask(lane, { type: 'layer' })) as { pages: string[] }).pages;
    } finally {
      await lane.terminate();
    }
  }
  finish(id, layer, workerData.image);
}

// A page of a PDF as a PNG, drawn on its own thread like the OCR's so the server stays responsive.
export async function pagePng(id: string, page: number, opts?: { dpi?: number; width?: number }) {
  const lane = new Worker(new URL('./ocr-lane.ts', import.meta.url), { workerData: laneData(id) });
  try {
    return ((await ask(lane, { type: 'render', page, ...opts })) as { png: Uint8Array }).png;
  } finally {
    await lane.terminate();
  }
}

export async function drain() {
  try {
    for (;;) {
      const job = get<Job>("SELECT * FROM ocr_jobs WHERE status IN ('queued', 'running') ORDER BY created_at LIMIT 1");
      if (!job) break;
      await runJob(job);
    }
  } finally {
    running = false; // no await since the last look at the queue, so a job added meanwhile starts a new drain; an error never leaves it stuck
  }
}

const exists = (id: string) => !!get('SELECT 1 FROM attachments WHERE id = ?', id);
const setJob = (id: string, status: string, error: string | null = null) =>
  run('UPDATE ocr_jobs SET status = ?, error = ?, updated_at = ? WHERE attachment_id = ?', status, error, Date.now(), id);

// One request to a lane and its answer. A lane that stops meanwhile (a crash) rejects it; a fatal answer (the PDF does
// not open) rejects it with `fatal` set.
function ask(lane: Worker, request: { type: 'page'; page: number } | { type: 'render'; page: number; dpi?: number; width?: number } | { type: 'layer' }, timeoutMs = PAGE_TIMEOUT) {
  return new Promise<Reply>((resolve, reject) => {
    const timer = setTimeout(() => onStop(new Error(`The OCR thread did not answer within ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
    const off = () => {
      clearTimeout(timer);
      lane.off('message', onMessage);
      lane.off('error', onStop);
      lane.off('exit', onStop);
    };
    const onMessage = (m: Reply) => {
      off();
      if (m.type === 'fatal') reject(Object.assign(new Error(m.message), { fatal: true }));
      else resolve(m);
    };
    const onStop = (err?: Error) => {
      off();
      reject(err instanceof Error ? err : new Error('The OCR thread stopped'));
    };
    lane.on('message', onMessage);
    lane.once('error', onStop);
    lane.once('exit', onStop);
    lane.postMessage(request);
  });
}

async function runJob(job: Job) {
  const id = job.attachment_id;
  setJob(id, 'running');
  try {
    const todo = (JSON.parse(job.pages) as number[]).filter((n) => !get('SELECT 1 FROM ocr_pages WHERE attachment_id = ? AND page = ?', id, n));
    const workerData = laneData(id);
    const spawn = () => new Worker(new URL('./ocr-lane.ts', import.meta.url), { workerData });
    let failure: Error | undefined;
    let layer: string[] | undefined;

    // Takes pages off `todo` until none is left. A page that makes its thread crash is saved as empty and the lane goes
    // on with a new thread (but not for ever: three crashes in a row fail the job).
    const lane = async (first: boolean) => {
      let thread = spawn();
      let crashes = 0;
      try {
        for (let n; (n = todo.shift()) !== undefined && exists(id); ) {
          let read = { text: '', confidence: 0 };
          try {
            read = (await ask(thread, { type: 'page', page: n })) as typeof read;
            crashes = 0;
          } catch (err) {
            if ((err as { fatal?: boolean }).fatal || ++crashes >= 3) throw err;
            await thread.terminate().catch(() => undefined); // a hung thread would keep its memory and CPU
            thread = spawn();
          }
          if (!exists(id)) return;
          run('INSERT OR REPLACE INTO ocr_pages VALUES (?, ?, ?, ?)', id, n, read.text, read.confidence);
        }
        // the text layer, for the pages that were not read (here so the main thread does not have to open the PDF)
        if (first && !failure && exists(id)) layer = ((await ask(thread, { type: 'layer' })) as { pages: string[] }).pages;
      } catch (err) {
        failure ??= err as Error;
        todo.length = 0; // the other lanes stop too
      } finally {
        await thread.terminate();
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(LANES, todo.length)) }, (_, i) => lane(i === 0)));
    if (failure) throw failure;
    if (exists(id) && layer) finish(id, layer, workerData.image);
  } catch (err) {
    setJob(id, 'error', (err instanceof Error ? err.message : String(err)).slice(0, 200));
  }
}

// Every page again, as pdfText joins them: the text layer's text, or the OCR text for the pages that were read.
function finish(id: string, layer: string[], image: boolean) {
  const read = new Map(all<{ page: number; text: string }>('SELECT page, text FROM ocr_pages WHERE attachment_id = ?', id).map((r) => [r.page, r.text]));
  const { text, starts } = joinPages(layer.map((t, i) => read.get(i + 1) || t)); // ||: a page OCR could not read keeps the text it had
  run('UPDATE attachments SET text = ? WHERE id = ?', text.slice(0, MAX_TEXT), id);
  if (!image) savePages(id, starts); // an image has no pages: its passages cite no "page 1" of a PDF
  dropIndex(id);
  setJob(id, 'done');
}
