import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import { transform } from 'sucrase';
import { all, get, run, type ProviderRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { ThinkSplitter } from '../models/reasoning.ts';
import { paramsFor } from './compare.ts';
import { cutOff, streamRound } from './stream.ts';

// Pages the AI writes in a Trev (.html, and .jsx/.tsx React components) run in the app's sandboxed frame
// (client FileViewer.tsx). What they may use besides their own code: the libraries below, served by the app (no
// network, so they work offline), their own stored data, and the AI, through window.trev (client: the bridge).

export const RUNS_AS_PAGE = /\.(html?|jsx|tsx)$/i;
const COMPONENT = /\.(jsx|tsx)$/i;

const MODULES = fileURLToPath(new URL('../../node_modules/', import.meta.url));
const read = (f: string) => readFileSync(path.join(MODULES, f), 'utf8').replace(/^\/\/# sourceMappingURL=.*$/gm, '');
// Preact stands in for React: it has a build that runs from a plain <script> (React 19 has none), and its compat layer
// takes React code. It has no createRoot, so the shim adds one.
const REACT_SHIM =
  ';(function(){var c=window.preactCompat;window.React=c;window.ReactDOM=Object.assign({},c,{createRoot:function(el){return{render:function(v){c.render(v,el)},unmount:function(){c.render(null,el)}}}})})();';
const LIBS: Record<string, () => string> = {
  'react.js': () => ['preact/dist/preact.umd.js', 'preact/hooks/dist/hooks.umd.js', 'preact/compat/dist/compat.umd.js'].map(read).join('\n;') + REACT_SHIM,
  'chart.js': () => read('chart.js/dist/chart.umd.min.js'),
  'd3.js': () => read('d3/dist/d3.min.js'),
  'tailwind.js': () => read('@tailwindcss/browser/dist/index.global.js'),
};
const libCache = new Map<string, string>();
export function pageLib(name: string) {
  const load = Object.hasOwn(LIBS, name) ? LIBS[name] : undefined;
  if (!load) return undefined;
  if (!libCache.has(name)) libCache.set(name, load());
  return libCache.get(name)!;
}

// What a component may import, and the global its library sets: read from globalThis, since the component's own
// `import * as d3` declares a d3 of its own.
const CHART = 'Object.assign({}, globalThis.Chart, { Chart: globalThis.Chart, default: globalThis.Chart })';
const IMPORTS: Record<string, { lib: string; value: string }> = {
  react: { lib: 'react.js', value: 'globalThis.React' },
  'react-dom': { lib: 'react.js', value: 'globalThis.ReactDOM' },
  'react-dom/client': { lib: 'react.js', value: 'globalThis.ReactDOM' },
  'chart.js': { lib: 'chart.js', value: CHART },
  'chart.js/auto': { lib: 'chart.js', value: CHART },
  d3: { lib: 'd3.js', value: 'globalThis.d3' },
};

// A .jsx/.tsx component as a script for the page: its imports come from the libraries' globals, and its default export
// is drawn into #root unless it drew something itself. libs: what the page must load first (React and Tailwind always).
export function compilePage(file: string, source: string) {
  let code: string;
  try {
    code = transform(source, {
      transforms: /\.tsx$/i.test(file) ? ['jsx', 'typescript', 'imports'] : ['jsx', 'imports'],
      production: true,
      jsxPragma: 'React.createElement',
      jsxFragmentPragma: 'React.Fragment',
      filePath: file,
    }).code;
  } catch (err) {
    throw new HttpError(400, `${file} does not compile: ${(err as Error).message}`);
  }
  const used = [...new Set([...code.matchAll(/\brequire\((['"])([^'"]+)\1\)/g)].map((m) => m[2]))];
  const unknown = used.filter((n) => !Object.hasOwn(IMPORTS, n));
  if (unknown.length) throw new HttpError(400, `${file} imports ${unknown.join(', ')}, which pages cannot load here. They can import react, react-dom, chart.js and d3, and use Tailwind classes.`);
  const modules = `{${used.map((n) => `${JSON.stringify(n)}: function () { return ${IMPORTS[n].value}; }`).join(', ')}}`;
  // the component's code in a function of its own, so its names never clash with the ones that run it
  const script =
    `(function () { var __module = { exports: {} }, __imports = ${modules};\n` +
    `(function (exports, module, require) {\n${code}\n})(__module.exports, __module, function (n) { return __imports[n](); });\n` +
    "var __App = __module.exports.default, __root = document.getElementById('root');\n" +
    'if (typeof __App === "function" && __root && !__root.hasChildNodes()) globalThis.ReactDOM.createRoot(__root).render(globalThis.React.createElement(__App)); })();';
  return { libs: [...new Set(['react.js', 'tailwind.js', ...used.map((n) => IMPORTS[n].lib)])], script };
}

// A page's own data (window.trev.storage): text under keys, kept per file (path), so a new version keeps it. Goes with
// the file (chat/projects.ts forgetFiles).
export const STORE = { key: 200, value: 100_000, keys: 1000, chars: 5_000_000 };
export type StoreOp = { op: 'get'; key: string } | { op: 'set'; key: string; value: string } | { op: 'delete'; key: string } | { op: 'list'; prefix: string };

export function pageStorage(projectId: string, file: string, o: StoreOp): string | string[] | null {
  if (o.op === 'list')
    return all<{ key: string }>('SELECT key FROM page_data WHERE project_id = ? AND path = ? AND substr(key, 1, ?) = ? ORDER BY key', projectId, file, o.prefix.length, o.prefix).map((r) => r.key);
  if (o.op === 'get') return get<{ value: string }>('SELECT value FROM page_data WHERE project_id = ? AND path = ? AND key = ?', projectId, file, o.key)?.value ?? null;
  if (o.op === 'delete') {
    run('DELETE FROM page_data WHERE project_id = ? AND path = ? AND key = ?', projectId, file, o.key);
    return null;
  }
  const now = get<{ n: number; chars: number }>(
    'SELECT count(*) AS n, coalesce(sum(length(key) + length(value)), 0) AS chars FROM page_data WHERE project_id = ? AND path = ? AND key != ?',
    projectId,
    file,
    o.key,
  )!;
  if (now.n + 1 > STORE.keys) throw new HttpError(400, `A page keeps up to ${STORE.keys} keys`);
  if (now.chars + o.key.length + o.value.length > STORE.chars) throw new HttpError(400, `A page keeps up to ${STORE.chars / 1_000_000}M characters of data`);
  run('INSERT INTO page_data (project_id, path, key, value) VALUES (?, ?, ?, ?) ON CONFLICT (project_id, path, key) DO UPDATE SET value = excluded.value', projectId, file, o.key, o.value);
  return null;
}

// window.trev.complete: one model call for a page, with the model the user has picked. A page runs code in a loop as
// easily as once, so calls are capped per file per minute; each counts in Usage like any other call.
export const COMPLETE = { prompt: 20_000, perMinute: 10 };
const recent = new Map<string, number[]>();

export async function pageComplete(projectId: string, file: string, provider: ProviderRow, model: string, prompt: string, signal: AbortSignal) {
  const key = `${projectId}\n${file.toLowerCase()}`;
  const now = Date.now();
  const calls = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  if (calls.length >= COMPLETE.perMinute) throw new HttpError(429, `This page asked the AI ${COMPLETE.perMinute} times in a minute; wait a little`);
  recent.set(key, [...calls, now]);
  const body = {
    model,
    stream: true,
    stream_options: { include_usage: true },
    messages: [
      { role: 'system', content: 'A small web page the user is running in Trev sends you its request. Do what it asks and reply with only the text the page needs: no greeting, no explanation unless asked.' },
      { role: 'user', content: prompt },
    ],
    ...(await paramsFor(provider, model, 'low')),
  } as ChatCompletionCreateParamsStreaming;
  const splitter = new ThinkSplitter();
  let text = '';
  const r = await streamRound(provider, body, signal, () => {}, (c) => (text += splitter.push(c).content), { kind: 'chat', mode: 'trev', explicit: true });
  text += splitter.flush().content;
  const cut = cutOff(r);
  if (cut && !text) throw new HttpError(502, cut === 'content_filter' ? 'The answer was blocked by a content filter' : `${provider.name} sent no answer`);
  return text;
}
