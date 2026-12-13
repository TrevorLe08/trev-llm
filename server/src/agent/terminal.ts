import { randomUUID } from 'node:crypto';
import * as pty from '@lydell/node-pty';
import type { IPty } from '@lydell/node-pty';

export type TermEvent = { type: 'data'; d: string } | { type: 'exit'; code: number };

export type TermView = {
  id: string;
  cwd: string;
  shell: string;
  exit: number | null;
  created: number;
};

export type Term = {
  id: string;
  conversationId: string;
  cwd: string;
  shell: string;
  pty: IPty;
  buf: string;
  exit: number | null;
  listeners: Set<(ev: TermEvent) => void>;
  created: number;
};

export const MAX_TERMS = 8;
const MAX_BUF = 256_000;

const terms = new Map<string, Term>();

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function defaultShell(): { file: string; args: string[] } {
  if (process.platform === 'win32') return { file: 'powershell.exe', args: ['-NoLogo'] };
  return { file: process.env.SHELL || '/bin/bash', args: [] };
}

function toView(t: Term): TermView {
  return { id: t.id, cwd: t.cwd, shell: t.shell, exit: t.exit, created: t.created };
}

function emit(t: Term, ev: TermEvent) {
  for (const fn of t.listeners) {
    try {
      fn(ev);
    } catch {
      // listener errors shouldn't break other subscribers or the pty stream
    }
  }
}

function safeKill(proc: IPty) {
  try {
    proc.kill();
  } catch {
    // process may have already exited
  }
}

/** Spawns an interactive shell PTY for a conversation folder. */
export function openTerminal(conversationId: string, cwd: string, cols = 100, rows = 30): TermView {
  let count = 0;
  for (const t of terms.values()) if (t.conversationId === conversationId) count++;
  if (count >= MAX_TERMS) throw new Error(`At most ${MAX_TERMS} terminals can be open at once`);

  const { file, args } = defaultShell();
  const c = clamp(cols, 20, 500);
  const r = clamp(rows, 5, 200);
  const proc = pty.spawn(file, args, {
    name: 'xterm-256color',
    cols: c,
    rows: r,
    cwd,
    env: { ...process.env, TERM: 'xterm-256color' },
  });

  const term: Term = {
    id: randomUUID().slice(0, 8),
    conversationId,
    cwd,
    shell: file,
    pty: proc,
    buf: '',
    exit: null,
    listeners: new Set(),
    created: Date.now(),
  };

  proc.onData((d) => {
    term.buf = (term.buf + d).slice(-MAX_BUF);
    emit(term, { type: 'data', d });
  });

  proc.onExit(({ exitCode }) => {
    term.exit = exitCode ?? 0;
    emit(term, { type: 'exit', code: term.exit });
  });

  terms.set(term.id, term);
  return toView(term);
}

/** Lists terminals belonging to a conversation, ordered oldest first. */
export function listTerminals(conversationId: string): TermView[] {
  const list: Term[] = [];
  for (const t of terms.values()) if (t.conversationId === conversationId) list.push(t);
  list.sort((a, b) => a.created - b.created);
  return list.map(toView);
}

/** Looks up a terminal and ensures it belongs to the given conversation. */
export function getTerminal(conversationId: string, id: string): Term {
  const t = terms.get(id);
  if (!t || t.conversationId !== conversationId) throw new Error('Terminal not found');
  return t;
}

/** Sends raw keystrokes/data to a running terminal. */
export function writeTerminal(conversationId: string, id: string, data: string) {
  const t = getTerminal(conversationId, id);
  if (t.exit !== null) return;
  t.pty.write(data);
}

/** Resizes a running terminal PTY. */
export function resizeTerminal(conversationId: string, id: string, cols: number, rows: number) {
  const t = getTerminal(conversationId, id);
  if (t.exit !== null) return;
  t.pty.resize(clamp(cols, 20, 500), clamp(rows, 5, 200));
}

/** Kills a terminal if still running and removes it. */
export function closeTerminal(conversationId: string, id: string) {
  const t = getTerminal(conversationId, id);
  if (t.exit === null) safeKill(t.pty);
  t.listeners.clear();
  terms.delete(id);
}

/** Closes and removes all terminals belonging to a conversation. */
export function closeTerminals(conversationId: string) {
  for (const t of [...terms.values()]) {
    if (t.conversationId !== conversationId) continue;
    if (t.exit === null) safeKill(t.pty);
    t.listeners.clear();
    terms.delete(t.id);
  }
}

/** Subscribes to terminal data and exit events; returns an unsubscribe function. */
export function subscribe(term: Term, fn: (ev: TermEvent) => void): () => void {
  term.listeners.add(fn);
  return () => {
    term.listeners.delete(fn);
  };
}

/** Kills and removes all open terminals across all conversations. */
export function closeAllTerminals() {
  for (const t of [...terms.values()]) {
    if (t.exit === null) safeKill(t.pty);
    t.listeners.clear();
    terms.delete(t.id);
  }
}

process.on('exit', closeAllTerminals);
