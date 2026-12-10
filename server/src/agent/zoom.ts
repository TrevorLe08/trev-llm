import { createCanvas, loadImage } from '@napi-rs/canvas';

// A closer look at part of a picture the agent saw (screenshot, browser_snapshot): small text, an icon, a 1 px border.
// `zoom` is [x, y, width, height] in the picture's own pixels, as it was shown; that part comes back enlarged so its
// longer side is about OUT pixels, at most MAX times.
const OUT = 1280;
const MAX = 4;

export const ZOOM_PARAM = {
  type: 'array',
  items: { type: 'number' },
  description: 'See part of it up close: [x, y, width, height] in pixels of the picture you were shown, e.g. [600, 40, 300, 120]; that part comes back enlarged (up to 4×)',
};

// A picture sent smaller costs fewer image tokens (about scale² of them); the pixels the agent gives back stay the full
// picture's, so the result says how to turn what it sees into them.
export const SCALE_PARAM = {
  type: 'number',
  description: 'Send the picture smaller, 0.25 to 1 (default 1): 0.5 costs about a quarter of the image tokens. Enough to check a layout; use 1 or zoom for small text',
};
export const scaleOf = (raw: unknown) => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 && n < 1 ? Math.max(0.25, n) : 1;
};
export async function scaledPicture(picture: Uint8Array, scale: number) {
  const img = await loadImage(Buffer.from(picture));
  const canvas = createCanvas(Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { jpeg: await canvas.encode('jpeg', 80), of: [img.width, img.height] as const, size: [canvas.width, canvas.height] as const };
}
export const scaledText = (p: Awaited<ReturnType<typeof scaledPicture>>, scale: number) =>
  ` It is shown at ${Math.round(scale * 100)}% (${p.size[0]}×${p.size[1]} of ${p.of[0]}×${p.of[1]}): multiply the pixel positions you see in it by ${Math.round((1 / scale) * 100) / 100} for clicks and zoom.`;

// The zoom asked for, checked: null when the call has none.
export function zoomOf(raw: unknown): [number, number, number, number] | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = (Array.isArray(raw) ? raw : String(raw).split(/[\s,]+/)).map(Number);
  if (n.length !== 4 || n.some((v) => !Number.isFinite(v)) || n[2] <= 0 || n[3] <= 0) throw new Error('zoom is [x, y, width, height] in pixels of the picture, e.g. [600, 40, 300, 120]');
  return n as [number, number, number, number];
}

// The part as a JPEG, with what was actually taken (cut to the picture's edges) and how much it was enlarged.
export async function zoomPicture(picture: Uint8Array, zoom: [number, number, number, number]) {
  const img = await loadImage(Buffer.from(picture));
  const x = Math.max(0, Math.min(img.width - 1, Math.round(zoom[0])));
  const y = Math.max(0, Math.min(img.height - 1, Math.round(zoom[1])));
  const w = Math.max(1, Math.min(img.width - x, Math.round(zoom[2])));
  const h = Math.max(1, Math.min(img.height - y, Math.round(zoom[3])));
  const scale = Math.max(1, Math.min(MAX, OUT / Math.max(w, h)));
  const canvas = createCanvas(Math.round(w * scale), Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return { jpeg: await canvas.encode('jpeg', 88), region: [x, y, w, h] as const, scale: Math.round(scale * 10) / 10, of: [img.width, img.height] as const };
}

// What a zoomed result says: "The part [600, 40, 300, 120] of the 1280×800 picture, enlarged 4×, …"
export const zoomText = (z: Awaited<ReturnType<typeof zoomPicture>>) =>
  `The part [${z.region.join(', ')}] of the ${z.of[0]}×${z.of[1]} picture, enlarged ${z.scale}×, is shown in the next message.`;
