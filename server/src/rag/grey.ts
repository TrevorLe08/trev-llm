import { createCanvas, loadImage } from '@napi-rs/canvas';

// A picture in grey on white, for Tesseract. Read in colour, it drops whole lines of coloured text (brown on a cream box,
// for one): on dense Vietnamese pages 5-12.6% of characters came out wrong in colour, 1.2-1.3% in grey.
export async function grey(picture: Buffer): Promise<Buffer> {
  try {
    const img = await loadImage(picture);
    const c = createCanvas(img.width, img.height);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; // a drawn PDF page is see-through
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < d.data.length; i += 4) d.data[i] = d.data[i + 1] = d.data[i + 2] = 0.3 * d.data[i] + 0.59 * d.data[i + 1] + 0.11 * d.data[i + 2];
    g.putImageData(d, 0, 0);
    return await c.encode('png');
  } catch {
    return picture; // a picture the canvas cannot open still goes to Tesseract as it is
  }
}
