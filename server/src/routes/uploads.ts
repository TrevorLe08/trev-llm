import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { extractText } from 'unpdf';
import { get, run, UPLOAD_DIR, type AttachmentRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';

export const uploads = Router();

const IMAGE = /^image\/(png|jpeg|webp|gif)$/;
const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|html?|css|scss|js|jsx|ts|tsx|mjs|cjs|py|java|kt|c|h|cpp|hpp|cs|go|rs|rb|php|swift|sh|ps1|bat|sql|ya?ml|toml|ini|env|log|vue|svelte)$/i;
const MAX_TEXT = 500_000;

const upload = multer({
  storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (_req, _file, cb) => cb(null, randomUUID()) }),
  limits: { fileSize: 20 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    const ok = IMAGE.test(file.mimetype) || file.mimetype === 'application/pdf' || file.mimetype.startsWith('text/') || TEXT_EXT.test(file.originalname);
    if (ok) cb(null, true);
    else cb(new HttpError(400, `Unsupported file type: ${file.originalname}`));
  },
});

uploads.post('/', upload.array('files', 10), async (req, res) => {
  const files = (req.files as Express.Multer.File[]) ?? [];
  const out = [];
  for (const f of files) {
    // busboy decodes filenames as latin1; browsers send utf8.
    const name = Buffer.from(f.originalname, 'latin1').toString('utf8');
    const mime = IMAGE.test(f.mimetype) || f.mimetype === 'application/pdf' ? f.mimetype : 'text/plain';
    let text: string | null = null;
    try {
      if (mime === 'application/pdf') text = (await extractText(new Uint8Array(readFileSync(f.path)), { mergePages: true })).text;
      else if (mime === 'text/plain') text = readFileSync(f.path, 'utf8');
    } catch {
      unlinkSync(f.path);
      throw new HttpError(400, `Could not read the contents of ${name}`);
    }
    run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', f.filename, name, mime, f.size, text?.slice(0, MAX_TEXT) ?? null, Date.now());
    out.push({ id: f.filename, name, mime });
  }
  res.json(out);
});

// Only images are served back (for thumbnails); serving uploaded HTML from our origin would be an XSS hole.
uploads.get('/:id', (req, res) => {
  const a = get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', req.params.id);
  if (!a || !IMAGE.test(a.mime)) throw new HttpError(404, 'File not found');
  res.set({ 'Content-Type': a.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable' });
  res.sendFile(path.join(UPLOAD_DIR, a.id));
});
