import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';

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
