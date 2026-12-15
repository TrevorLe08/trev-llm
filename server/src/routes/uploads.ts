import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, openSync, readFileSync, readSync, statSync, unlinkSync } from 'node:fs';
import { getDocumentProxy } from 'unpdf';
import path from 'node:path';
import { z } from 'zod';
import { all, get, run, UPLOAD_DIR, type AttachmentRow } from '../core/db.ts';
import { HttpError, isSafeId } from '../core/http.ts';
import { MAX_TEXT, OFFICE_EXT, OFFICE_MIME, TEXT_EXT, garbled, joinPages, officeText, pdfPages, pdfText } from '../core/documents.ts';
import { estTokens } from '../chat/context.ts';
import { buildFile } from '../chat/office.ts';
import { attachment } from '../chat/slides.ts';
import { startOcr } from '../rag/ocr.ts';
import { resolveOcrTarget, startVisionOcr, visionState } from '../rag/ocr-vision.ts';

export const uploads = Router();

const IMAGE = /^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm))$/; // and the clips video_create made
const LEGACY_OFFICE = /\.(doc|xls|ppt)$/i;
// Sizes a PC reads safely: pdf.js holds a few times the file in memory while it reads it, so files are read one at a
// time; past MAX_PAGES a book is better split (its OCR alone would take hours). The client checks the same sizes.
const MB = 1024 * 1024;
const MAX_PDF = 500 * MB; // scanned books are big
const MAX_FILE = 50 * MB; // every other kind
const MAX_PAGES = 3000;
const SCAN_PAGE = 20; // a PDF page with fewer characters than this has no text layer worth keeping

let reading: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(job: () => Promise<T>) {
  const next = reading.then(job);
  reading = next.catch(() => {});
  return next;
}

// A file's bytes as the Uint8Array pdf.js and the Office readers take, without a copy (pdf.js refuses a Buffer).
function bytes(file: string) {
  const b = readFileSync(file);
  return new Uint8Array(b.buffer, b.byteOffset, b.length);
}

// What can be read from an upload: its text, and for a PDF where each page starts and which pages are scans.
async function readUpload(file: string, name: string, mime: string, office: boolean): Promise<{ text: string | null; starts?: number[]; scanned: number[]; garbled?: number[] }> {
  if (office) return { text: officeText(bytes(file), name), scanned: [] };
  if (mime === 'text/plain') return { text: readFileSync(file, 'utf8'), scanned: [] };
  if (mime !== 'application/pdf') return { text: null, scanned: [1] }; // an image: one page to read, as a notebook source
  const doc = await getDocumentProxy(bytes(file));
  try {
    if (doc.numPages > MAX_PAGES) throw new HttpError(400, `${name} has ${doc.numPages} pages; a file may have up to ${MAX_PAGES}: split it into parts`);
    const pages = await pdfPages(doc);
    return { ...joinPages(pages), scanned: pages.flatMap((p, i) => (p.replace(/\s/g, '').length < SCAN_PAGE ? [i + 1] : [])), garbled: pages.flatMap((p, i) => (garbled(p) ? [i + 1] : [])) };
  } finally {
    await doc.loadingTask.destroy(); // frees what pdf.js holds of a big file now, not whenever the garbage collector runs
  }
}

const upload = multer({
  storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (_req, _file, cb) => cb(null, randomUUID()) }),
  limits: { fileSize: MAX_PDF, files: 10 },
  fileFilter: (_req, file, cb) => {
    const ok = IMAGE.test(file.mimetype) || file.mimetype === 'application/pdf' || file.mimetype.startsWith('text/') || TEXT_EXT.test(file.originalname) || OFFICE_EXT.test(file.originalname);
    if (ok) cb(null, true);
    else if (LEGACY_OFFICE.test(file.originalname)) cb(new HttpError(400, `${file.originalname}: old Office format, save it as .docx, .xlsx or .pptx first`));
    else cb(new HttpError(400, `Unsupported file type: ${file.originalname}`));
  },
});

function detectedImageMime(file: string): string | null {
  const fd = openSync(file, 'r');
  const b = Buffer.alloc(12);
  let n = 0;
  try {
    n = readSync(fd, b, 0, 12, 0);
  } finally {
    closeSync(fd);
  }
  if (n >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (n >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (n >= 6 && (b.subarray(0, 6).toString('ascii') === 'GIF87a' || b.subarray(0, 6).toString('ascii') === 'GIF89a')) return 'image/gif';
  if (n >= 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

uploads.post('/', upload.array('files', 10), async (req, res) => {
  const files = (req.files as Express.Multer.File[]) ?? [];
  const out: Awaited<ReturnType<typeof ingest>>[] = [];
  const ocrMode: boolean | 'pdf' = req.query.ocr === '1' ? true : req.query.ocr === 'pdf' ? 'pdf' : false;
  // busboy decodes filenames as latin1; browsers send utf8.
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    try {
      out.push(await ingest(f.filename, Buffer.from(f.originalname, 'latin1').toString('utf8'), f.mimetype, f.size, ocrMode));
    } catch (err) {
      for (const rest of files.slice(i + 1)) {
        try {
          unlinkSync(rest.path);
        } catch {
          // already gone
        }
      }
      for (const done of out) {
        run('DELETE FROM attachments WHERE id = ?', done.id);
        try {
          unlinkSync(path.join(UPLOAD_DIR, done.id));
        } catch {
          // already gone
        }
      }
      throw err;
    }
  }
  res.json(out);
});

// A file on this computer (an agent's folder) as an upload, read as a notebook source is: copied into the uploads.
export async function uploadFile(file: string, ocr = true) {
  const name = path.basename(file);
  if (LEGACY_OFFICE.test(name)) throw new HttpError(400, `${name}: old Office format, save it as .docx, .xlsx or .pptx first`);
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const type = ext === 'pdf' ? 'application/pdf' : ext === 'jpg' ? 'image/jpeg' : /^(png|jpeg|webp|gif)$/.test(ext) ? `image/${ext}` : 'text/plain';
  if (type === 'text/plain' && !TEXT_EXT.test(name) && !OFFICE_EXT.test(name)) throw new HttpError(400, `Unsupported file type: ${name}`);
  const size = statSync(file).size;
  if (size > MAX_PDF) throw new HttpError(400, `${name} is larger than ${MAX_PDF / MB} MB`);
  const id = randomUUID();
  copyFileSync(file, path.join(UPLOAD_DIR, id));
  return ingest(id, name, type, size, ocr);
}

// Reads an upload saved as UPLOAD_DIR/<id> and records it; the file is deleted when it cannot be read.
// ocr: true reads scanned PDFs and images (notebooks); 'pdf' reads scanned/garbled PDFs only (chat & Trevs).
export async function ingest(id: string, name: string, type: string, size: number, ocr: boolean | 'pdf') {
  const file = path.join(UPLOAD_DIR, id);
  const office = OFFICE_EXT.test(name) ? OFFICE_MIME[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] : undefined;
  let mime = office ?? (IMAGE.test(type) || type === 'application/pdf' ? type : 'text/plain');
  if (IMAGE.test(mime)) {
    const actual = detectedImageMime(file);
    if (!actual) {
      unlinkSync(file);
      throw new HttpError(400, `${name} is not a valid image file`);
    }
    mime = actual;
  }
  if (mime !== 'application/pdf' && size > MAX_FILE) {
    unlinkSync(file);
    throw new HttpError(400, `${name} is larger than ${MAX_FILE / MB} MB (a PDF may be up to ${MAX_PDF / MB} MB)`);
  }
  let text: string | null;
  let starts: number[] | undefined; // a PDF's page starts
  let scanned: number[], broken: number[] | undefined; // the pages of a PDF with no text layer, and with one that is garbage
  try {
    ({ text, starts, scanned, garbled: broken } = await oneAtATime(() => readUpload(file, name, mime, !!office)));
  } catch (err) {
    unlinkSync(file);
    throw err instanceof HttpError ? err : new HttpError(400, `Could not read the contents of ${name}`);
  }
  const ocrPdf = ocr === true || ocr === 'pdf';
  const ocrImage = ocr === true;
  // A notebook source reads scans and images; chat/Trev uploads read scanned or garbled PDFs while keeping images for vision.
  const toOcr = mime === 'application/pdf' ? ocrPdf && (scanned.length * 2 > (starts?.length ?? 0) || !!broken?.length) : ocrImage && scanned.length > 0;
  // A document with nothing to read (a scan, or only pictures) would reach the AI as an empty file; say so instead.
  if (text !== null && !text.trim() && mime !== 'text/plain' && !toOcr) {
    unlinkSync(file);
    throw new HttpError(400, `${name}: no text found in it (a scan or only pictures?), so the AI could not read it. A notebook can read scans: add it there.`);
  }
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, name, mime, size, text?.slice(0, MAX_TEXT) ?? null, Date.now());
  if (starts) savePages(id, starts);
  if (toOcr) {
    run("INSERT INTO ocr_jobs VALUES (?, 'queued', ?, NULL, ?, ?)", id, JSON.stringify([...new Set([...scanned, ...(broken ?? [])])]) /* a page can be both */, Date.now(), Date.now());
    startOcr();
  }
  return { id, name, mime, ...(toOcr && { ocr: toOcr }) };
}

// Page starts past the stored text (cut at MAX_TEXT) are dropped.
export function savePages(id: string, starts: number[]) {
  const kept = starts.filter((s) => s < MAX_TEXT);
  run('INSERT OR REPLACE INTO attachment_pages VALUES (?, ?)', id, JSON.stringify(kept));
  return kept;
}

// Where each page of a PDF upload starts in its text (see pdfText); null for other files. A PDF uploaded before pages
// were kept is read again from its file, and its text is replaced so the offsets fit it. Null too when that file is
// gone or no longer reads.
export async function pageStarts(id: string): Promise<number[] | null> {
  const saved = get<{ starts: string }>('SELECT starts FROM attachment_pages WHERE attachment_id = ?', id);
  if (saved) return JSON.parse(saved.starts);
  const file = path.join(UPLOAD_DIR, id);
  if (get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', id)?.mime !== 'application/pdf' || !existsSync(file)) return null;
  try {
    const { text, starts } = await pdfText(new Uint8Array(readFileSync(file)));
    run('UPDATE attachments SET text = ? WHERE id = ?', text.slice(0, MAX_TEXT), id);
    return savePages(id, starts);
  } catch {
    return null;
  }
}

// Word, Excel, PowerPoint or PDF built from Markdown made in the page (a Studio output's export); nothing is stored.
uploads.post('/render', async (req, res) => {
  const { name, markdown } = req.body ?? {};
  if (typeof name !== 'string' || typeof markdown !== 'string' || !/\.(docx|xlsx|pptx|pdf)$/i.test(name)) throw new HttpError(400, 'Send a name ending in .docx, .xlsx, .pptx or .pdf and its Markdown');
  const file = await buildFile(name, markdown).catch((e: Error) => {
    throw new HttpError(400, e.message);
  });
  res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': attachment(name), 'X-Content-Type-Options': 'nosniff' });
  res.send(file.bytes);
});

// A file the AI made in a chat (create_file). Always a download, never shown by the browser: a created .html must not run inside this app.
uploads.get('/:id/download', (req, res) => {
  const a = get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', req.params.id);
  if (!a) throw new HttpError(404, 'File not found');
  res.attachment(a.name);
  res.set({ 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
  res.sendFile(path.join(UPLOAD_DIR, a.id));
});

export type OcrStatusDto = {
  status: string;
  error: string | null;
  done: number;
  total: number;
  low: number;
  vision?: ReturnType<typeof visionState>;
};

/** Returns OCR job + low-confidence counts + active vision progress for the given attachment IDs. */
export function ocrStatusMap(ids: string[]): Map<string, OcrStatusDto> {
  const out = new Map<string, OcrStatusDto>();
  if (!ids.length) return out;
  const placeholders = ids.map(() => '?').join(', ');
  for (const j of all<{ attachment_id: string; status: string; error: string | null; pages: string; done: number; low: number }>(
    `SELECT j.attachment_id, j.status, j.error, j.pages,
       (SELECT count(*) FROM ocr_pages p WHERE p.attachment_id = j.attachment_id) AS done,
       (SELECT count(*) FROM ocr_pages p WHERE p.attachment_id = j.attachment_id AND p.confidence < 60) AS low
     FROM ocr_jobs j WHERE j.attachment_id IN (${placeholders})`,
    ...ids,
  )) {
    const vision = visionState(j.attachment_id);
    out.set(j.attachment_id, {
      status: j.status,
      error: j.error,
      done: j.done,
      total: (JSON.parse(j.pages) as number[]).length,
      low: j.low,
      ...(vision && { vision }),
    });
  }
  return out;
}

export const ocrStatusOf = (id: string) => ocrStatusMap([id]).get(id) ?? null;

uploads.get('/:id/ocr', (req, res) => {
  if (!isSafeId(req.params.id)) throw new HttpError(400, 'Invalid file id');
  const a = get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', req.params.id);
  if (!a) throw new HttpError(404, 'File not found');
  res.json({ ocr: ocrStatusOf(a.id), tokens: Math.round(estTokens(a.text ?? '')) });
});

uploads.post('/:id/ocr-vision', async (req, res) => {
  if (!isSafeId(req.params.id)) throw new HttpError(400, 'Invalid file id');
  const a = get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', req.params.id);
  if (!a) throw new HttpError(404, 'File not found');
  const { providerId, model, pages } = z
    .object({ providerId: z.string().optional(), model: z.string().min(1).optional(), pages: z.array(z.number().int().min(1)).max(50).optional() })
    .parse(req.body ?? {});
  const target = resolveOcrTarget({ providerId, model });
  await startVisionOcr(a.id, target.provider, target.model, { pages });
  res.json({ ocr: ocrStatusOf(a.id) });
});

// Only images and videos are served back (to show them); serving uploaded HTML from our origin would be an XSS hole.
uploads.get('/:id', (req, res) => {
  const a = get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', req.params.id);
  if (!a || !IMAGE.test(a.mime)) throw new HttpError(404, 'File not found');
  res.set({ 'Content-Type': a.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable' });
  res.sendFile(path.join(UPLOAD_DIR, a.id));
});
