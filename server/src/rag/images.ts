import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { UPLOAD_DIR, all, get, run, tx } from '../core/db.ts';
import { OFFICE_MIME, pageAt } from '../core/documents.ts';
import type { Found } from './images-lane.ts';

// The pictures in a notebook's PDF, Word and PowerPoint sources, taken out once in the background, one document at a
// time. Each is saved as an attachment, so it is served and shown like any uploaded image. What a citation or a passage
// shows are the ones on its page (PDF), slide (PowerPoint) or at that place in the text (Word).
const MAX_SHOWN = 12; // pictures of one citation
const MAX_NOTED = 3; // links given to the model with one passage: each costs tokens on every message
let running = false;
const failed = new Set<string>(); // sources whose thread crashed: tried again at the next start, not over and over now

interface Doc {
  id: string;
  name: string;
  mime: string;
  text: string | null;
}

// Starts looking through the sources not looked through yet (after adding some, and at startup).
export function startImages() {
  if (running) return;
  running = true;
  void drain().catch((err) => console.error('Picture queue stopped:', err)); // a database error must not crash the server
}

async function drain() {
  try {
    for (;;) {
      const skip = [...failed];
      const s = get<Doc>(
        `SELECT id, name, mime, text FROM attachments WHERE mime IN (?, ?, ?) AND id IN (SELECT attachment_id FROM notebook_sources) AND id NOT IN (SELECT attachment_id FROM source_image_scans)${skip.length ? ` AND id NOT IN (${skip.map(() => '?').join(',')})` : ''} LIMIT 1`,
        'application/pdf', OFFICE_MIME.docx, OFFICE_MIME.pptx, ...skip,
      );
      if (!s) break;
      let found: Found[] = [];
      if (existsSync(path.join(UPLOAD_DIR, s.id))) {
        const wrote: string[] = [];
        try {
          found = await take(s, wrote);
        } catch {
          // the thread crashed: what it wrote goes, and the source is not marked as looked through
          for (const id of wrote) rmSync(path.join(UPLOAD_DIR, id), { force: true });
          failed.add(s.id);
          continue;
        }
      }
      if (!get('SELECT 1 FROM attachments WHERE id = ?', s.id)) {
        for (const f of found) rmSync(path.join(UPLOAD_DIR, f.id), { force: true }); // deleted meanwhile
        continue;
      }
      try {
        tx(() => {
          save(s, found);
          run('INSERT INTO source_image_scans VALUES (?)', s.id);
        });
      } catch (err) {
        for (const f of found) rmSync(path.join(UPLOAD_DIR, f.id), { force: true }); // no rows point at them
        throw err;
      }
    }
  } finally {
    running = false;
  }
}

// `wrote` collects each file as the thread writes it, so a crash half-way leaves none behind.
function take(s: Doc, wrote: string[]) {
  return new Promise<Found[]>((resolve, reject) => {
    const lane = new Worker(new URL('./images-lane.ts', import.meta.url), { workerData: { file: path.join(UPLOAD_DIR, s.id), name: s.name, dir: UPLOAD_DIR, pdf: s.mime === 'application/pdf' } });
    lane.on('message', (m: { type: 'wrote'; id: string } | { type: 'done'; found: Found[] }) => {
      if (m.type === 'wrote') return void wrote.push(m.id);
      resolve(m.found);
      void lane.terminate();
    });
    lane.once('error', reject);
    lane.once('exit', () => reject(new Error('The image thread stopped')));
  });
}

function save(s: Doc, found: Found[]) {
  const text = s.text ?? '';
  const now = Date.now();
  found.forEach((f, i) => {
    const heading = f.slide ? text.indexOf(`## Slide ${f.slide}\n`) : f.at;
    const from = Math.max(0, heading); // a slide whose heading is not in the text (cut at MAX_TEXT): the whole text
    const next = f.slide ? (heading < 0 ? -1 : text.indexOf('\n\n## Slide ', from + 1)) : from + 1;
    const where = f.page ? `page ${f.page}` : f.slide ? `slide ${f.slide}` : `picture ${i + 1}`;
    run('INSERT INTO attachments VALUES (?, ?, ?, ?, NULL, ?)', f.id, `${s.name}, ${where}.${f.mime === 'image/jpeg' ? 'jpg' : f.mime.slice(6)}`, f.mime, f.size, now);
    run('INSERT INTO source_images VALUES (?, ?, ?, ?, ?, ?, ?)', f.id, s.id, f.page, f.page ? null : from, f.page ? null : next < 0 ? text.length : next, f.width, f.height);
  });
}

interface Row {
  id: string;
  page: number | null;
  start_at: number | null;
  end_at: number | null;
  width: number;
  height: number;
}

// The pictures of the part of a source's text from `start`, `length` characters long.
export function picturesIn(id: string, start: number, length: number) {
  const rows = all<Row>('SELECT image_id AS id, page, start_at, end_at, width, height FROM source_images WHERE attachment_id = ? ORDER BY rowid', id);
  if (!rows.length) return [];
  const saved = get<{ starts: string }>('SELECT starts FROM attachment_pages WHERE attachment_id = ?', id);
  const starts = saved ? (JSON.parse(saved.starts) as number[]) : null;
  const [first, last] = starts ? [pageAt(starts, start), pageAt(starts, start + Math.max(0, length - 1))] : [0, 0];
  return rows
    .filter((r) => (r.page !== null ? r.page >= first && r.page <= last : r.start_at! <= start + length && r.end_at! >= start))
    .slice(0, MAX_SHOWN)
    .map(({ id: image, width, height }) => ({ id: image, width, height }));
}

export const hasPictures = (id: string) => !!get('SELECT 1 FROM source_images WHERE attachment_id = ?', id);

export interface SourcePicture {
  id: string;
  source_id: string;
  source_name: string;
  page: number | null;
  width: number;
  height: number;
  mime: string;
  about: string; // its caption, else how the text around it starts: '' when there is none
}

/** Lists extracted pictures belonging to the given source attachments, ordered by source and page. */
export function sourcePicturesOf(attachmentIds: string[], limit = 30): SourcePicture[] {
  if (!attachmentIds.length) return [];
  const placeholders = attachmentIds.map(() => '?').join(',');
  const rows = all<Omit<SourcePicture, 'about'> & Pick<Row, 'start_at' | 'end_at'>>(
    `SELECT si.start_at, si.end_at, si.image_id AS id, si.attachment_id AS source_id, a.name AS source_name, si.page, si.width, si.height, img.mime
     FROM source_images si
     JOIN attachments a ON a.id = si.attachment_id
     JOIN attachments img ON img.id = si.image_id
     WHERE si.attachment_id IN (${placeholders})
     ORDER BY a.name COLLATE NOCASE, COALESCE(si.page, 0), si.rowid
     LIMIT ?`,
    ...attachmentIds,
    Math.max(1, Math.floor(limit)),
  );
  const docs = new Map([...new Set(rows.map((r) => r.source_id))].map((id) => {
    const saved = get<{ starts: string }>('SELECT starts FROM attachment_pages WHERE attachment_id = ?', id);
    return [id, { text: get<{ text: string | null }>('SELECT text FROM attachments WHERE id = ?', id)?.text ?? '', starts: saved ? (JSON.parse(saved.starts) as number[]) : [] }];
  }));
  return rows.map(({ start_at, end_at, ...r }) => {
    const { text, starts } = docs.get(r.source_id)!;
    // a page, a slide without its "## Slide n" line, or the lines around a Word picture's place
    const near =
      r.page !== null ? (starts.length >= r.page ? text.slice(starts[r.page - 1], starts[r.page]) : '')
      : end_at! - start_at! > 1 ? text.slice(start_at!, end_at!).replace(/^## Slide \d+\n/, '')
      : text.slice(start_at!, start_at! + 200).trim() || text.slice(Math.max(0, start_at! - 200), start_at!);
    return { ...r, about: aboutPicture(near) };
  });
}

const CAPTION = /^[ \t]*(?:hình|sơ đồ|biểu đồ|figure|fig\.|chart|diagram)[ \t]*\d.*$/gim;
// Model-facing, one line: every caption there (which one is whose is not known), else the text's start.
export const aboutPicture = (text: string) => {
  const t = text.normalize('NFC');
  return (t.match(CAPTION)?.join(' / ') ?? t).replace(/\s+/g, ' ').trim().slice(0, 160);
};

// Model-facing, after a passage: the links of its pictures.
export function pictureNote(id: string, start: number, length: number) {
  const links = picturesIn(id, start, length).slice(0, MAX_NOTED).map((p) => `/api/uploads/${p.id}`);
  return links.length ? `\nPictures here: ${links.join(' ')}` : '';
}
