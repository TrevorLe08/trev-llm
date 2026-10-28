import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { GUIDES } from '../../../src/components/help/guides.ts';
import { SECTIONS, type HelpLang } from '../../../src/components/help/sections.ts';
import { parseUi } from '../../../src/components/ui-intelligent/parse.ts';
import { studioDemos } from '../../../src/components/help/studio-demos.ts';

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

test('every ```ui block in the guides can be drawn', () => {
  let n = 0;
  for (const s of SECTIONS)
    for (const l of LANGS)
      for (const [, json] of GUIDES[s.id][l].matchAll(/```ui\n([\s\S]*?)\n```/g)) {
        const r = parseUi(json);
        assert.ok(!('error' in r), `${s.id}/${l}: ${'error' in r && r.error}`);
        n++;
      }
  assert.ok(n >= 28, `only ${n} blocks`); // the gallery: 14 in each language
});

test('every {{studio:<kind>}} in the guides has a sample to draw', () => {
  const kinds = new Set(Object.keys(studioDemos('vi')));
  let n = 0;
  for (const s of SECTIONS)
    for (const l of LANGS)
      for (const [, kind] of GUIDES[s.id][l].matchAll(/\{\{studio:(\w+)\}\}/g)) {
        assert.ok(kinds.has(kind), `${s.id}/${l}: no sample for ${kind}`);
        n++;
      }
  assert.equal(n, 10); // the gallery: 5 in each language
});
