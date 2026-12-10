import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client.ts';
import { useStore } from '@/state/store.ts';
import { ask } from '@/components/layout/AskDialog.tsx';

// A page the AI wrote in a Trev (.html, or a .jsx/.tsx component the server compiles: chat/pages.ts) runs here only in
// a sandbox: scripts on, but an origin of its own (no cookies, no app API, no parent page), no popups or top navigation,
// and no network (the CSP: inline code and data: URLs only). Forms are on, since without allow-forms the browser drops a
// submit before its handler runs (an "Add" button in a <form> did nothing); form-action 'none' keeps them from sending
// anything. The csp attribute makes the browser refuse any page the frame navigates to that does not take the same
// policy. The app's page libraries (<script src="/api/page-libs/…">)
// are read by the app and put inline. What a page may ask of the app goes through window.trev (the bridge below), and
// only for its own file.
export const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'";

// First in the page, before its own code: errors go to the app (only their text, which the user sees before sending it
// anywhere), and window.trev sends calls to the app and waits for the replies (only from the app's window).
const RUNTIME = `<script>(() => {
  const say = (m) => parent.postMessage({ trevPageError: String(m).slice(0, 300) }, '*');
  addEventListener('error', (e) => say(e.message + (e.lineno ? ' (line ' + e.lineno + ')' : '')));
  addEventListener('unhandledrejection', (e) => say('Unhandled promise rejection: ' + (e.reason && e.reason.message || e.reason)));
  let next = 0;
  const waiting = new Map();
  addEventListener('message', (e) => {
    const r = e.source === parent && e.data && e.data.trevReply;
    const w = r && waiting.get(r.id);
    if (!w) return;
    waiting.delete(r.id);
    r.ok ? w[0](r.value) : w[1](new Error(r.error));
  });
  const call = (op, args) => new Promise((ok, no) => {
    const id = ++next;
    waiting.set(id, [ok, no]);
    parent.postMessage({ trevCall: { id, op, args } }, '*');
  });
  window.trev = Object.freeze({
    complete: (prompt) => call('complete', [String(prompt)]),
    tool: (server, tool, args) => call('tool', [String(server), String(tool), JSON.parse(JSON.stringify(args == null ? {} : args))]),
    storage: Object.freeze({
      get: (key) => call('get', [String(key)]),
      set: (key, value) => call('set', [String(key), String(value)]),
      delete: (key) => call('delete', [String(key)]),
      list: (prefix) => call('list', [prefix == null ? '' : String(prefix)]),
    }),
  });
})()</script>`;

export const withRuntime = (html: string, dark = false) => {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${CSP}"><style>:root{color-scheme:${dark ? 'dark' : 'light'};}</style>`;
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? '';
  return doctype + meta + RUNTIME + html.slice(doctype.length);
};

// The page's library tags, each replaced by the library itself (one that does not exist: by an error the page reports).
const LIB_TAG = /<script\b[^>]*\ssrc=["']\/api\/page-libs\/([\w.-]+)["'][^>]*>\s*<\/script>/gi;
const libs = new Map<string, Promise<string>>();
const lib = (name: string) => {
  if (!libs.has(name)) {
    const p = fetch(`/api/page-libs/${encodeURIComponent(name)}`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`No page library ${name}`))));
    p.catch(() => libs.delete(name)); // asked again next time
    libs.set(name, p);
  }
  return libs.get(name)!;
};
const inline = (js: string) => `<script>${js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}</script>`;
export async function withLibs(html: string) {
  const names = [...new Set([...html.matchAll(LIB_TAG)].map((m) => m[1]))];
  const code = new Map(await Promise.all(names.map(async (n) => [n, await lib(n).then(inline, (e: Error) => inline(`throw new Error(${JSON.stringify(e.message)})`))] as const)));
  return html.replace(LIB_TAG, (_, n: string) => code.get(n)!);
}

// A compiled component as a page: its libraries, then its script, drawn into #root.
export const componentHtml = ({ libs, script }: { libs: string[]; script: string }) =>
  `<!doctype html><html><head><meta charset="utf-8">${libs.map((l) => `<script src="/api/page-libs/${encodeURIComponent(l)}"></script>`).join('')}</head>` +
  `<body><div id="root"></div>${inline(script)}</body></html>`;

export type Bridge = (op: string, args: unknown[]) => Promise<unknown>;

// What a page's window.trev calls do: its own storage; the AI with the model picked in the chat box, and the tools of
// MCP servers (each tool apart), after the user allows it (once per page while the app is open). A refusal holds only while the page stays open: opened again,
// it asks again (one Cancel by mistake had shut the page out until the app closed), and a page that keeps calling
// does not bring the question back at once.
const allowed = new Map<string, Promise<boolean>>();
export function pageBridge(projectId: string, fileId: string, path: string): Bridge {
  let refused = false;
  const refusedTools = new Set<string>();
  // a tool's arguments: an object of JSON values
  const args_ = (a: unknown) => {
    if (a === null || typeof a !== 'object' || Array.isArray(a)) throw new Error('tool: the arguments must be an object, e.g. { query: "x" }');
    return a as Record<string, unknown>;
  };
  return async (op, args) => {
    const text = (i: number) => {
      if (typeof args[i] !== 'string') throw new Error(`${op}: argument ${i + 1} must be text`);
      return args[i] as string;
    };
    if (op === 'complete') {
      const { providerId, model } = useStore.getState();
      const key = `${projectId}\n${path}`;
      const no = 'The user did not let this page use the AI (it asks again when the page is opened again)';
      if (refused) throw new Error(no);
      if (!allowed.has(key))
        allowed.set(
          key,
          ask({
            title: 'Let this page use the AI?',
            description: `${path} wants to send text to ${model || 'the model picked in the chat box'} and use its answer. Each request is a model call: it counts in Usage and may cost money. Allow it until you close the app?`,
            confirm: 'Allow',
          }).then((r) => r !== null),
        );
      const asked = allowed.get(key)!;
      if (!(await asked)) {
        refused = true;
        if (allowed.get(key) === asked) allowed.delete(key);
        throw new Error(no);
      }
      return (await api<{ text: string }>(`/projects/${projectId}/files/${fileId}/complete`, 'POST', { providerId, model, prompt: text(0) })).text;
    }
    if (op === 'tool') {
      const [server, tool] = [text(0), text(1)];
      const input = args_(args[2]);
      const scope = `${server.toLowerCase()}\n${tool}`;
      const key = `${projectId}\n${path}\n${scope}`;
      const no = `The user did not let this page call ${tool} of ${server} (it asks again when the page is opened again)`;
      if (refusedTools.has(scope)) throw new Error(no);
      if (!allowed.has(key))
        allowed.set(
          key,
          ask({
            title: 'Let this page call an MCP tool?',
            description: `${path} wants to call ${tool} of the MCP server ${server} and read what it returns, now and each time it opens. The tool runs as if the AI called it in a chat. Allow it until you close the app?`,
            confirm: 'Allow',
          }).then((r) => r !== null),
        );
      const asked = allowed.get(key)!;
      if (!(await asked)) {
        refusedTools.add(scope);
        if (allowed.get(key) === asked) allowed.delete(key);
        throw new Error(no);
      }
      return api<{ text: string; data: unknown }>(`/projects/${projectId}/files/${fileId}/tool`, 'POST', { server, tool, args: input });
    }
    const body =
      op === 'get' || op === 'delete' ? { op, key: text(0) } : op === 'set' ? { op, key: text(0), value: text(1) } : op === 'list' ? { op, prefix: text(0) } : null;
    if (!body) throw new Error(`Unknown call: ${op}`);
    return (await api<{ value: unknown }>(`/projects/${projectId}/files/${fileId}/storage`, 'POST', body)).value;
  };
}

// onError: an error the page's code threw. bridge: answers its window.trev calls. Only messages from this frame count.
export function PageFrame({ html, title, onError, bridge, full = false }: { html: string; title: string; onError?: (message: string) => void; bridge?: Bridge; full?: boolean }) {
  const dark = useStore((s) => s.dark);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      const win = frame.current?.contentWindow;
      if (!win || e.source !== win) return;
      const d = e.data as { trevPageError?: unknown; trevCall?: { id?: unknown; op?: unknown; args?: unknown } } | null;
      if (typeof d?.trevPageError === 'string') return onError?.(d.trevPageError);
      const c = d?.trevCall;
      if (!c || typeof c.id !== 'number' || typeof c.op !== 'string' || !Array.isArray(c.args)) return;
      const reply = (r: { ok: boolean; value?: unknown; error?: string }) => win.postMessage({ trevReply: { id: c.id, ...r } }, '*'); // '*': the frame's origin is opaque
      if (!bridge) return reply({ ok: false, error: 'window.trev is not available here' });
      bridge(c.op, c.args).then(
        (value) => reply({ ok: true, value }),
        (err: Error) => reply({ ok: false, error: err.message }),
      );
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  }, [onError, bridge]);
  const [doc, setDoc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setDoc(null);
    void withLibs(html).then((h) => live && setDoc(withRuntime(h, dark)));
    return () => {
      live = false;
    };
  }, [html, dark]);
  const sizeClass = full ? 'h-full w-full' : 'h-[70vh] w-full rounded-lg border';
  if (doc === null) return <div className={`${sizeClass} animate-pulse bg-muted/40`} />;
  return <iframe ref={frame} sandbox="allow-scripts allow-forms" srcDoc={doc} {...({ csp: CSP } as object)} referrerPolicy="no-referrer" title={title} className={`${sizeClass} bg-white`} />;
}
