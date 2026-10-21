import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { GUIDES } from './guides.ts';
import { SECTIONS, type HelpLang } from './sections.ts';

const LANGS: HelpLang[] = ['vi', 'en'];
const publicDir = new URL('../../../public/help-img/', import.meta.url);

test('every section has a guide in both languages', () => {
  for (const s of SECTIONS) for (const l of LANGS) assert.ok(GUIDES[s.id]?.[l]?.length > 200, `${s.id}/${l}`);
  assert.deepEqual(Object.keys(GUIDES).sort(), SECTIONS.map((s) => s.id).sort());
});

test('screenshots referenced by the guides exist in light and dark', () => {
  for (const s of SECTIONS)
    for (const l of LANGS)
      for (const [, name] of GUIDES[s.id][l].matchAll(/\(help:([\w-]+)\)/g))
        for (const theme of ['light', 'dark']) assert.ok(existsSync(new URL(`${name}-${theme}.png`, publicDir)), `${s.id}/${l}: ${name}-${theme}.png`);
});

test('links between guides point at real sections', () => {
  const ids = new Set(SECTIONS.map((s) => s.id));
  for (const s of SECTIONS)
    for (const l of LANGS)
      for (const [, id] of GUIDES[s.id][l].matchAll(/\]\(\/help\/([\w-]+)\)/g)) assert.ok(ids.has(id), `${s.id}/${l} links to /help/${id}`);
});

test('both languages show the same screenshots in the same order', () => {
  const shots = (t: string) => [...t.matchAll(/\(help:([\w-]+)\)/g)].map((m) => m[1]);
  for (const s of SECTIONS) assert.deepEqual(shots(GUIDES[s.id].vi), shots(GUIDES[s.id].en), s.id);
});
