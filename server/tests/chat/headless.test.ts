import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { headless, headlessArgs } from '../../src/chat/video-render.ts';

// an Edge or Chrome on this computer stands in for the app's own Chromium (BROWSER_PATH), so tests never download it
const installed = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (installed) process.env.BROWSER_PATH ??= installed; // an undefined would be kept as "undefined"
const browser = !!process.env.BROWSER_PATH;

// The desktop app started by its installer has __COMPAT_LAYER: Edge started itself again without it and quit, so the
// launch failed ("Code: 0") and that Edge was left running.
test('headless: starts under a compatibility layer', { skip: !browser && 'no Edge or Chrome here' }, async () => {
  process.env.__COMPAT_LAYER = 'RunAsInvoker';
  try {
    const b = await headless('A test');
    assert.match(await b.version(), /Edg|Chrome/);
    await b.close();
  } finally {
    delete process.env.__COMPAT_LAYER;
  }
});

test('headlessArgs enables platform GPU flags when gpu=true and falls back to base flags when gpu=false', () => {
  assert.deepEqual(headlessArgs(false, 'win32'), ['--hide-scrollbars', '--mute-audio']);
  assert.deepEqual(headlessArgs(true, 'win32'), ['--hide-scrollbars', '--mute-audio', '--use-gl=angle', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist']);
  assert.deepEqual(headlessArgs(true, 'darwin'), ['--hide-scrollbars', '--mute-audio', '--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist']);
  assert.deepEqual(headlessArgs(true, 'linux'), ['--hide-scrollbars', '--mute-audio', '--enable-webgl', '--ignore-gpu-blocklist']);
});
