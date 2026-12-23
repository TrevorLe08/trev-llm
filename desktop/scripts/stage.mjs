// Puts together what the installer carries (src-tauri/app, a resource of the Tauri build): Node itself, the server
// with only the packages it runs on, the built page, and the client files the server imports. The desktop app runs
// `node --experimental-transform-types server/src/index.ts` from there (src-tauri/src/main.rs).
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const APP = fileURLToPath(new URL('../src-tauri/app', import.meta.url));
// No shell: the folder path (with spaces, like "My PC") goes through as one argument. pnpm is pnpm.cmd on Windows, which
// Node only starts through a shell, so there the arguments are quoted for cmd instead.
const sh = (...args) => {
  console.log(`> pnpm ${args.join(' ')}`);
  const win = process.platform === 'win32';
  const r = win
    ? spawnSync(`pnpm ${args.map((a) => `"${a.replaceAll('"', '')}"`).join(' ')}`, { cwd: ROOT, stdio: 'inherit', shell: true })
    : spawnSync('pnpm', args, { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) process.exit(1);
};

rmSync(APP, { recursive: true, force: true });
mkdirSync(APP, { recursive: true });
sh('--filter', 'client', 'build');
// a flat node_modules of real folders: the installer copies files, not pnpm's links
sh('--filter', 'server', 'deploy', '--prod', '--legacy', '--config.node-linker=hoisted', join(APP, 'server'));
cpSync(join(ROOT, 'client', 'dist'), join(APP, 'client', 'dist'), { recursive: true });
cpSync(join(ROOT, 'client', 'src'), join(APP, 'client', 'src'), { recursive: true }); // parse.ts, guides.ts: shared with the server
// The server and its packages in one file: read from their 1500 files, the first start after an install took over a
// minute (the virus scanner looks at each). index.ts only loads that file. The rest stays in place: worker threads,
// data files and the packages with parts of their own are still read from their folders.
const SRC = join(APP, 'server', 'src');
const esbuild = createRequire(realpathSync(join(ROOT, 'server', 'node_modules', 'tsx', 'package.json')))('esbuild'); // tsx's own
await esbuild.build({
  entryPoints: [join(SRC, 'index.ts')],
  outfile: join(SRC, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['@lydell/node-pty', '@napi-rs/canvas', 'pdfkit', 'tesseract.js', 'unpdf'],
  // require() for the packages written with it; __url, __dir: where a source file is, for own-place below
  banner: {
    js: `import { createRequire as __createRequire } from 'node:module';
import { fileURLToPath as __toPath } from 'node:url';
const require = __createRequire(import.meta.url);
const __url = (file) => new URL(file, import.meta.url).href;
const __dir = (file) => __toPath(new URL('.', __url(file)));`,
  },
  plugins: [
    {
      // files find what is beside them by import.meta: each keeps its own place
      name: 'own-place',
      setup: (b) =>
        b.onLoad({ filter: /[\\/]server[\\/]src[\\/].*\.ts$/ }, ({ path }) => {
          const at = JSON.stringify(`./${relative(SRC, path).replaceAll('\\', '/')}`);
          return { contents: readFileSync(path, 'utf8').replaceAll('import.meta.dirname', `__dir(${at})`).replaceAll('import.meta.url', `__url(${at})`), loader: 'ts' };
        }),
    },
  ],
});
writeFileSync(join(SRC, 'index.ts'), "import './server.mjs';\n");
// the Node this was built with (22.18 or newer: node:sqlite, type stripping), named for the app: Task Manager shows the
// server as trev-llm-server, not "Node.js JavaScript Runtime" (src-tauri/src/main.rs starts it by this name)
copyFileSync(process.execPath, join(APP, process.platform === 'win32' ? 'trev-llm-server.exe' : 'trev-llm-server'));
console.log(`Staged in ${APP}`);
