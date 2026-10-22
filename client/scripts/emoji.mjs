// The emoji pictures of the picker and of the icons users pick (Google's Noto style, from the emoji-datasource-google
// package, MIT): copied once into public/emoji/<codepoints>.png so they are served by the app itself, with no internet.
// Vite runs this when it starts (vite.config.ts); public/emoji is not committed.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export function ensureEmoji() {
  const require = createRequire(import.meta.url);
  const pkg = path.dirname(require.resolve('emoji-datasource-google/package.json'));
  const { version } = JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf8'));
  const out = path.resolve(import.meta.dirname, '../public/emoji');
  const marker = path.join(out, '.version');
  if (existsSync(marker) && readFileSync(marker, 'utf8') === version) return;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const from = path.join(pkg, 'img/google/64');
  for (const f of readdirSync(from)) copyFileSync(path.join(from, f), path.join(out, f));
  copyFileSync(path.join(pkg, 'LICENSE'), path.join(out, 'LICENSE-emoji-datasource-google.txt'));
  writeFileSync(marker, version);
  console.log(`emoji: copied the ${version} pictures to public/emoji`);
}

if (process.argv[1] === import.meta.filename) ensureEmoji();
