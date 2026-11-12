import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
const { screenshotTool } = await import('../../src/agent/screenshot.ts');

const work = mkdtempSync(path.join(tmpdir(), 'webgenai-shot-'));
after(() => rmSync(work, { recursive: true, force: true }));
writeFileSync(path.join(work, 'page.html'), '<h1 style="color:red">Hello</h1><script>missingFunction()</script>');
writeFileSync(path.join(work, 'notes.txt'), 'text');
// a 1×1 PNG
writeFileSync(path.join(work, 'dot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64'));

const run = (args: object, vision = true, dir: string | null = work) => screenshotTool(dir, () => vision)[1].run(args as never, new AbortController().signal);
const browser = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].some(existsSync) || !!process.env.BROWSER_PATH;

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
