// Regenerates server/src/chat/slide-icons.json: the shapes of the lucide icons (lucide-react, ISC) that slides and
// infographics may name, for the server to draw them. Run `pnpm icons` after upgrading lucide-react.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const NAMES = [
  'cpu', 'memory-stick', 'database', 'layers', 'git-branch', 'calculator', 'clock', 'book-open', 'lightbulb', 'target',
  'shield', 'zap', 'gauge', 'network', 'binary', 'sigma', 'flask-conical', 'globe', 'users', 'scale',
  'trending-up', 'list-checks', 'alert-triangle', 'check-circle', 'arrow-right-left', 'puzzle', 'graduation-cap', 'code', 'hard-drive', 'timer',
];

const dir = path.join(path.dirname(createRequire(import.meta.url).resolve('lucide-react/package.json')), 'dist', 'esm', 'icons');
const out = {};
for (const name of NAMES) {
  // an old name (alert-triangle) only re-exports the icon's current file
  const file = path.join(dir, `${name}.mjs`);
  const real = /from '\.\/(.+?\.mjs)'/.exec(readFileSync(file, 'utf8').replace(/import createLucideIcon[^\n]*/, ''))?.[1];
  const { __iconData } = await import(pathToFileURL(real ? path.join(dir, real) : file).href);
  out[name] = __iconData.node.map(([tag, { key, ...attrs }]) => [tag, attrs]);
}
const file = new URL('../../server/src/chat/slide-icons.json', import.meta.url);
writeFileSync(file, JSON.stringify(out) + '\n');
console.log(`${NAMES.length} icons -> ${file.pathname}`);
