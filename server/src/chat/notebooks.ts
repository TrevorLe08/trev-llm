import { all, get, type AttachmentRow, type NotebookRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { ensureIndexed, listPassages, searchChunks } from '../rag/chunks.ts';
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

// Model-facing. The selected sources that fit `budget` go in whole; the others are listed for the source tools.
export function notebookContext(id: string, budget: number): ProjectPlan {
  const n = get<NotebookRow>('SELECT * FROM notebooks WHERE id = ?', id);
  if (!n) return { text: '', images: [] };
  const head = `This conversation is about the user's notebook "${n.name}". Answer from its sources, the documents the user selected: say plainly when they do not cover something, and never guess what a source says.`;
  const docs = readable(id);
  if (!docs.length) return { text: `${head}\nNo source is selected yet: answer from what you know, and say that sources can be added or selected on the notebook page.`, images: [] };
  let used = 0;
  const whole = docs.filter((s) => {
    const t = estTokens(s.text ?? '');
    if (used + t > budget) return false;
    used += t;
    return true;
  });
  const list = [
    `Sources (${docs.length}):`,
    ...docs.slice(0, MAX_LISTED).map((s) => `- ${s.name} (~${Math.round(estTokens(s.text ?? ''))} tokens)`),
    docs.length > MAX_LISTED ? `…and ${docs.length - MAX_LISTED} more.` : '',
    whole.length === docs.length
      ? 'The full text of every source is below.'
      : `The full text of ${whole.length} of the ${docs.length} sources is below. For the others, call source_search to find passages and source_read to open a source before answering about it.`,
  ].filter(Boolean);
  return { text: [head, list.join('\n'), ...whole.map((s) => `--- Source: ${s.name} ---\n${s.text}`)].join('\n\n'), images: [] };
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
