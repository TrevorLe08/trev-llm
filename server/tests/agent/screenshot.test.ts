import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
const { screenshotTool } = await import('../../src/agent/screenshot.ts');
const { db } = await import('../../src/core/db.ts'); // loaded by the module above: closed so its folder can go

const work = mkdtempSync(path.join(tmpdir(), 'webgenai-shot-'));
after(() => {
  rmSync(work, { recursive: true, force: true });
  db.close();
  rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});
writeFileSync(path.join(work, 'page.html'), '<h1 style="color:red">Hello</h1><script>missingFunction()</script>');
writeFileSync(path.join(work, 'notes.txt'), 'text');
// a 1×1 PNG
writeFileSync(path.join(work, 'dot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64'));

const run = (args: object, vision = true, dir: string | null = work) => screenshotTool(dir, () => vision)[1].run(args as never, new AbortController().signal);
// an Edge or Chrome on this computer stands in for the app's own Chromium (BROWSER_PATH), so tests never download it
const installed = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (installed) process.env.BROWSER_PATH ??= installed; // an undefined would be kept as "undefined"
const browser = !!process.env.BROWSER_PATH;

test('screenshot: a page of the folder as a browser shows it, with its script errors', { skip: !browser && 'no Edge or Chrome here' }, async () => {
  const r = await run({ target: 'page.html', width: 390 });
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /page\.html at 390×800 is shown[\s\S]*script error: .*missingFunction/);
  assert.match(String(r.image?.image_url.url), /^data:image\/jpeg;base64,\/9j\//); // a JPEG
});

test('screenshot: a picture file as it is; what it refuses', async () => {
  const pic = await run({ target: 'dot.png' });
  assert.match(String(pic.image?.image_url.url), /^data:image\/png;base64,iVBOR/);
  assert.match((await run({ target: 'https://example.com' })).text, /Only pages on this computer/);
  assert.match((await run({ target: 'notes.txt' })).text, /not a page .* or a picture/);
  assert.match((await run({ target: 'nope.html' })).text, /No file nope\.html/);
  assert.match((await run({ target: 'page.html' }, false)).text, /cannot see images/);
  assert.match((await run({ target: 'page.html' }, true, null)).text, /no working folder/);
  await assert.rejects(run({ target: '../outside.html' }), /outside the working folder/);
});

test('screenshot: a redirect off this computer and a file outside the folder are not loaded', { skip: !browser && 'no Edge or Chrome here' }, async () => {
  const outside = mkdtempSync(path.join(tmpdir(), 'webgenai-outside-'));
  writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  const secret = pathToFileURL(path.join(outside, 'secret.txt')).href;
  writeFileSync(path.join(work, 'frame.html'), `<h1>Frame</h1><iframe src="${secret}"></iframe>`);
  writeFileSync(path.join(work, 'away.html'), '<script>location.href = "https://example.com/"</script>');
  try {
    const framed = await run({ target: 'frame.html' });
    assert.match(framed.text, /not loaded: file:\/\/\/.*secret\.txt \(Only files of the working folder/);
    const away = await run({ target: 'away.html' });
    assert.equal(away.ok, true, away.text);
    assert.match(away.text, /not loaded: https:\/\/example\.com\/ \(Only pages on this computer/);
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

test('zoom: part of a picture enlarged, cut to its edges; a bad zoom is refused', async () => {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const { zoomOf, zoomPicture } = await import('../../src/agent/zoom.ts');
  // 400×300, a red 20×10 square at (300, 200) on white
  const c = createCanvas(400, 300);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 400, 300);
  g.fillStyle = '#f00';
  g.fillRect(300, 200, 20, 10);
  writeFileSync(path.join(work, 'board.png'), await c.encode('png'));
  assert.deepEqual(zoomOf('300, 200, 20, 10'), [300, 200, 20, 10]);
  assert.equal(zoomOf(undefined), null);
  assert.throws(() => zoomOf([1, 2, 0, 4]), /zoom is \[x, y, width, height\]/);
  // the square, 4× (its 20 px side would be 64× at 1280: the most is 4×), red all over
  const r = await run({ target: 'board.png', zoom: [300, 200, 20, 10] });
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /^board\.png: The part \[300, 200, 20, 10\] of the 400×300 picture, enlarged 4×/);
  const img = await loadImage(Buffer.from(String(r.image!.image_url.url).split(',')[1], 'base64'));
  assert.deepEqual([img.width, img.height], [80, 40]);
  const px = createCanvas(80, 40);
  px.getContext('2d').drawImage(img, 0, 0);
  const [red, green] = px.getContext('2d').getImageData(40, 20, 1, 1).data;
  assert.ok(red > 200 && green < 60, `${red} ${green}`);
  // past the edge: cut to it
  const edge = await zoomPicture(await c.encode('png'), [380, 290, 100, 100]);
  assert.deepEqual([...edge.region], [380, 290, 20, 10]);
  assert.match((await run({ target: 'board.png', zoom: 'nope' }).catch((e: Error) => ({ text: e.message }))).text, /zoom is \[x, y, width, height\]/);
});

test('scale: a picture sent smaller says how to turn its pixels back; out-of-range scales fall back', async () => {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const { scaleOf } = await import('../../src/agent/zoom.ts');
  assert.equal(scaleOf(0.5), 0.5);
  assert.equal(scaleOf(0.1), 0.25);
  for (const v of [undefined, 0, -1, 1, 2, 'nope']) assert.equal(scaleOf(v), 1, String(v));
  const c = createCanvas(400, 300);
  c.getContext('2d').fillRect(0, 0, 400, 300);
  writeFileSync(path.join(work, 'wide.png'), await c.encode('png'));
  const r = await run({ target: 'wide.png', scale: 0.5 });
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /shown at 50% \(200×150 of 400×300\): multiply the pixel positions you see in it by 2 /);
  const img = await loadImage(Buffer.from(String(r.image!.image_url.url).split(',')[1], 'base64'));
  assert.deepEqual([img.width, img.height], [200, 150]);
  // zoom wins over scale: the part comes back enlarged, not shrunk
  const z = await run({ target: 'wide.png', zoom: [0, 0, 100, 50], scale: 0.5 });
  assert.match(z.text, /enlarged/);
});

test('screenshot with the web on: a site is asked for by name and photographed; off in Local only mode', async () => {
  const tool = (web: boolean, approval: 'ask' | 'all' = 'ask') => screenshotTool(work, () => true, web, approval)[1];
  assert.equal(tool(true).approvalKey({ target: 'https://example.com/' }), 'agent:web:example.com');
  assert.equal(tool(true, 'all').approvalKey({ target: 'https://example.com/' }), null);
  assert.equal(tool(true).approvalKey({ target: 'http://localhost:5173/' }), null);
  assert.equal(tool(false).approvalKey({ target: 'https://example.com/' }), null); // refused when run, nothing to ask
  assert.match((await tool(false).run({ target: 'https://example.com' } as never, new AbortController().signal)).text, /the web is off for this chat/);
  if (!browser) return;
  const http = await import('node:http');
  const site = http.createServer((_q, res) => res.end('<title>Site</title><h1>Hello web</h1>'));
  await new Promise<void>((ok) => site.listen(0, '127.0.0.2', ok));
  try {
    const shot = await tool(true).run({ target: `http://127.0.0.2:${(site.address() as { port: number }).port}/` } as never, new AbortController().signal);
    assert.equal(shot.ok, true, shot.text);
    assert.match(shot.text, /is shown in the next message\.\nNo script errors/);
  } finally {
    site.close();
  }
});
