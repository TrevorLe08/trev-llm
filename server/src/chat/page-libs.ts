import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
