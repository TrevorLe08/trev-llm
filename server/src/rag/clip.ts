import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { saveUpload } from '../chat/images.ts';
import { UPLOAD_DIR, type AttachmentRow } from '../core/db.ts';
import { pagePng } from './ocr.ts';

export const CLIP_RENDER = { dpi: 220, width: 2400 };
export const MIN_CLIP_PX = 32;

export type ClipBox = [number, number, number, number];

/** Validates and normalizes a `[x1, y1, x2, y2]` clip region (`0..1000` or `0..1`). */
export function parseClipBox(raw: unknown): { ok: true; box: ClipBox | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, box: null };
  if (!Array.isArray(raw) || raw.length !== 4 || raw.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
    return { ok: false, error: 'box must be 4 finite numbers [x1, y1, x2, y2] in 0..1000 (left, top, right, bottom).' };
  }
  let [x1, y1, x2, y2] = raw as number[];
  if (x1 >= 0 && y1 >= 0 && x2 <= 1 && y2 <= 1 && x2 > x1 && y2 > y1) {
    [x1, y1, x2, y2] = [x1 * 1000, y1 * 1000, x2 * 1000, y2 * 1000];
  }
  if (x1 < 0 || y1 < 0 || x2 > 1000 || y2 > 1000 || x2 <= x1 || y2 <= y1) {
    return { ok: false, error: 'box must satisfy 0 <= x1 < x2 <= 1000 and 0 <= y1 < y2 <= 1000.' };
  }
  return { ok: true, box: [x1, y1, x2, y2] };
}

/** Crops PNG/raster image bytes to `box` (or full frame) onto an opaque white background. */
export async function cropImagePng(bytes: Uint8Array | Buffer, box?: ClipBox | null) {
  const img = await loadImage(Buffer.from(bytes));
  const sx = box ? Math.max(0, Math.min(img.width, Math.floor((box[0] / 1000) * img.width))) : 0;
  const sy = box ? Math.max(0, Math.min(img.height, Math.floor((box[1] / 1000) * img.height))) : 0;
  const ex = box ? Math.max(0, Math.min(img.width, Math.ceil((box[2] / 1000) * img.width))) : img.width;
  const ey = box ? Math.max(0, Math.min(img.height, Math.ceil((box[3] / 1000) * img.height))) : img.height;
  const cw = ex - sx;
  const ch = ey - sy;
  if (cw < MIN_CLIP_PX || ch < MIN_CLIP_PX) {
    throw new Error(`Clipped region is too small (${cw}x${ch} px, minimum ${MIN_CLIP_PX}x${MIN_CLIP_PX} px). Expand the box in 0..1000 coordinates.`);
  }
  const c = createCanvas(cw, ch);
  const g = c.getContext('2d');
  // PDF.js renders transparent page backgrounds; paint white so dark strokes stay legible in dark themes.
  g.fillStyle = '#fff';
  g.fillRect(0, 0, cw, ch);
  g.drawImage(img, sx, sy, cw, ch, 0, 0, cw, ch);
  const png = await c.encode('png');
  return { png, width: cw, height: ch, fullWidth: img.width, fullHeight: img.height };
}

function clipFileName(source: Pick<AttachmentRow, 'name' | 'mime'>, page: number, label?: string) {
  const cleanLabel = label
    ?.replaceAll('\\', '/')
    .replace(/[:*?"<>|\u0000-\u001f/]+/g, ' ')
    .trim();
  if (cleanLabel) {
    const base = cleanLabel.replace(/\.png$/i, '').slice(0, 80).trim() || 'clip';
    return `${base}.png`;
  }
  const stem = path.parse(source.name).name.replace(/[:*?"<>|\u0000-\u001f/\\]+/g, ' ').trim().slice(0, 60) || 'source';
  return source.mime === 'application/pdf' ? `${stem}-p${page}-clip.png` : `${stem}-clip.png`;
}

/** Renders (for PDF) or loads (for image) a source region, crops it to PNG, and stores it as an upload. */
export async function clipSourceRegion(
  source: Pick<AttachmentRow, 'id' | 'name' | 'mime'>,
  page: number,
  box?: ClipBox | null,
  label?: string,
) {
  let bytes: Uint8Array;
  if (source.mime === 'application/pdf') {
    bytes = await pagePng(source.id, page, CLIP_RENDER);
  } else if (source.mime.startsWith('image/')) {
    bytes = readFileSync(path.join(UPLOAD_DIR, source.id));
  } else {
    throw new Error(`${source.name} is not a PDF or image source.`);
  }
  const cropped = await cropImagePng(bytes, box);
  const fileName = clipFileName(source, page, label);
  const id = saveUpload(fileName, { bytes: cropped.png, mime: 'image/png' });
  return { id, url: `/api/uploads/${id}`, name: fileName, ...cropped };
}
