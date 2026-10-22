import { all, get, type AttachmentRow, type NotebookRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { ensureIndexed, listPassages, searchChunks, type Passage } from '../rag/chunks.ts';
import type { Entry } from '../tools/index.ts';
import { estTokens } from './context.ts';
import { fn, type ProjectPlan } from './projects.ts';

// Notebooks: a set of sources (uploaded documents) to study from, with chats that answer from the sources the user
// selected. Kept apart from projects, which are workspaces with instructions, folders, helpers and files the AI writes.
export const MAX_SOURCES = 300;
const MAX_LISTED = 100; // sources named in the prompt
const READ_CHUNK = 40_000; // characters per source_read call, as for project_read
const RANKED = 8; // passages source_search returns

export const getNotebook = (id: string) => {
  const n = get<NotebookRow>('SELECT * FROM notebooks WHERE id = ?', id);
  if (!n) throw new HttpError(404, 'Notebook not found');
  return n;
};

export type Source = AttachmentRow & { selected: number }; // selected 0: left out of the chats
export const notebookSources = (id: string) =>
  all<Source>('SELECT a.*, s.selected FROM notebook_sources s JOIN attachments a ON a.id = s.attachment_id WHERE s.notebook_id = ? ORDER BY a.name COLLATE NOCASE', id);
// The sources a chat reads: selected, and with text (an image has none).
const readable = (id: string) => notebookSources(id).filter((s) => s.selected && s.text !== null);

// Tokens of passages a selective reply gets: a quarter of what could go whole, 1.5k to 8k (less for a small local model).
export const passageBudget = (budget: number) => Math.min(budget, 8000, Math.max(1500, Math.floor(budget / 4)));
const POOL = 40; // ranked passages considered per question
const MIN_SCORE = 0.2; // of the best passage's score: weaker ones only cost tokens

// What a reply was sent from the sources, shown under the chat's context.
export interface SourcesSent {
  mode: 'full' | 'selective';
  tokens: number;
  passages?: number;
}
export type NotebookPlan = ProjectPlan & { sources?: SourcesSent };

// Model-facing. Full: the selected sources that fit `budget` go in whole, the others are listed for the source tools.
// Selective: only the passages that best match `questions` (the latest user message, then a quarter more for the one
// before, for a follow-up like "and the second one?"), within passageBudget. Auto is full while every source fits that.
export async function notebookContext(id: string, budget: number, questions: string[] = []): Promise<NotebookPlan> {
  const n = get<NotebookRow>('SELECT * FROM notebooks WHERE id = ?', id);
  if (!n) return { text: '', images: [] };
  const head = `This conversation is about the user's notebook "${n.name}". Answer from its sources, the documents the user selected: say plainly when they do not cover something, and never guess what a source says.`;
  const docs = readable(id);
  if (!docs.length) return { text: `${head}\nNo source is selected yet: answer from what you know, and say that sources can be added or selected on the notebook page.`, images: [] };
  const sizes = docs.map((s) => estTokens(s.text ?? ''));
  const listed = [`Sources (${docs.length}):`, ...docs.slice(0, MAX_LISTED).map((s, i) => `- ${s.name} (~${Math.round(sizes[i])} tokens)`), docs.length > MAX_LISTED ? `…and ${docs.length - MAX_LISTED} more.` : ''];
  const room = passageBudget(budget);
  if (n.mode === 'selective' || (n.mode === 'auto' && sizes.reduce((a, b) => a + b, 0) > room)) {
    const ids = docs.map((s) => s.id);
    await ensureIndexed(ids);
    const seen = new Set<number>();
    const picked: Passage[] = [];
    let used = 0;
    for (const [i, q] of questions.entries()) {
      const hits = searchChunks(q, ids, POOL);
      const cap = i === 0 ? room : Math.min(room, used + room / 4); // an earlier question only tops up
      for (const p of hits) {
        if (p.score < hits[0].score * MIN_SCORE) break; // the rest barely match
        const t = estTokens(p.text);
        if (seen.has(p.id) || used + t > cap) continue; // a smaller passage further down may still fit
        seen.add(p.id);
        picked.push(p);
        used += t;
      }
    }
    const name = new Map(docs.map((s) => [s.id, s.name]));
    const note = picked.length
      ? `Below are the ${picked.length} passages of these sources that best match the user's message (source, page, section). They are excerpts, not the whole sources: when they do not answer the question, call source_search with other words or source_read to open a source before saying the sources do not cover it.`
      : 'No passage of the sources matched the user\'s message. If it is about the sources, call source_search with other words or source_read before answering.';
    const passages = picked.map((p, i) => `[${i + 1}] ${name.get(p.attachment_id)}${p.page ? `, page ${p.page}` : ''}${p.heading ? ` · ${p.heading}` : ''}\n${p.text}`);
    const text = [head, [...listed, note].filter(Boolean).join('\n'), ...passages].join('\n\n');
    return { text, images: [], sources: { mode: 'selective', tokens: Math.round(used), passages: picked.length } };
  }
  let used = 0;
  const whole = docs.filter((_, i) => {
    if (used + sizes[i] > budget) return false;
    used += sizes[i];
    return true;
  });
  const list = [
    ...listed,
    whole.length === docs.length
      ? 'The full text of every source is below.'
      : `The full text of ${whole.length} of the ${docs.length} sources is below. For the others, call source_search to find passages and source_read to open a source before answering about it.`,
  ].filter(Boolean);
  const text = [head, list.join('\n'), ...whole.map((s) => `--- Source: ${s.name} ---\n${s.text}`)].join('\n\n');
  return { text, images: [], sources: { mode: 'full', tokens: Math.round(used) } };
}

// Search and read the selected sources, for those not sent whole.
export function notebookTools(id: string): [string, Entry][] {
  return [
    [
      'source_search',
      {
        def: fn(
          'source_search',
          "Search the notebook's selected sources. Returns the passages that match best (ranked; any of the words may match; case and accents ignored) with source, page and the offset to read from.",
          { query: { type: 'string' } },
          ['query'],
        ),
        approvalKey: () => null,
        run: async (a) => {
          const q = String(a.query ?? '');
          if (!q.trim()) return { ok: false, text: 'Empty query' };
          const docs = readable(id);
          await ensureIndexed(docs.map((s) => s.id));
          const hits = searchChunks(q, docs.map((s) => s.id), RANKED);
          return { ok: true, text: hits.length ? listPassages(hits, new Map(docs.map((s) => [s.id, s.name])), 'source_read').join('\n\n') : 'No matches.' };
        },
      },
    ],
    [
      'source_read',
      {
        def: fn(
          'source_read',
          `Read a selected source (the text extracted from it). Returns up to ${READ_CHUNK / 1000}k characters from offset.`,
          { name: { type: 'string', description: 'The source as listed, e.g. chapter2.pdf' }, offset: { type: 'number', description: 'Character to start from (default 0)' } },
          ['name'],
        ),
        approvalKey: () => null,
        run: async (a) => {
          const docs = readable(id);
          // shortcut: two sources with the same name read the first; tell them apart by id if that ever matters
          const s = docs.find((x) => x.name === String(a.name));
          if (!s) return { ok: false, text: `No selected source "${String(a.name)}". Sources: ${docs.map((x) => x.name).join(', ') || 'none'}` };
          const from = Math.max(0, Math.floor(Number(a.offset) || 0));
          const end = from + READ_CHUNK;
          const more = s.text!.length - end;
          return { ok: true, text: s.text!.slice(from, end) + (more > 0 ? `\n…[${more} more characters: call source_read with offset ${end}]` : '') };
        },
      },
    ],
  ];
}
