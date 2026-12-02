// What the app's state modules read from the browser at import time, for tests in Node. Import it first.
globalThis.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never;
globalThis.requestAnimationFrame ??= (cb) => setTimeout(() => cb(performance.now()), 0) as unknown as number;
globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id);
const node = () => ({ style: {}, classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, appendChild() {}, insertBefore() {} });
globalThis.document ??= { documentElement: node(), head: { ...node(), firstChild: null }, createElement: node, createTextNode: node, addEventListener() {}, removeEventListener() {} } as never;
globalThis.window ??= Object.assign(globalThis, { addEventListener() {}, removeEventListener() {} }) as never;
const saved = new Map<string, string>();
globalThis.localStorage ??= { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, String(v)), removeItem: (k: string) => void saved.delete(k), clear: () => saved.clear(), key: () => null, length: 0 } as never;
