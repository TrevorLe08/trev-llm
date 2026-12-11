import { randomUUID } from 'node:crypto';
import { all, get, run, type ConversationRow, type NotebookRow, type ProjectRow, type ProviderRow, type StudioOutputRow } from '../core/db.ts';
import { PLAN_KEY, type Entry } from '../tools/index.ts';
import { fileBudget, fn } from '../chat/projects.ts';
import { estTokens } from '../chat/context.ts';
import { CITE, MAX_SOURCES, addNote, keepNoteVersion, checkCites, notebookContext, notebookSources, readable, saveNote, splitReadParts, withSources, type Cite, type Source } from '../chat/notebooks.ts';
import type { ChatCompletionCreateParamsStreaming } from 'openai/resources/chat/completions';
import { streamRound } from '../chat/stream.ts';
import { Params, apiParams } from '../chat/schema.ts';
import { ThinkSplitter } from '../models/reasoning.ts';
import { settingsFor } from '../models/model-settings.ts';
import { effortParams, listModels } from '../models/providers.ts';
import { KINDS, STUDIO_PARAMS, studioTool } from '../chat/studio.ts';
import { approvalOf, type ApprovalSrc, type SelfCheck } from './tools.ts';
import { ensureIndexed, listPassages } from '../rag/chunks.ts';
import { hybridSearch } from '../rag/embed.ts';
import { startImages } from '../rag/images.ts';
import { pageStarts, uploadFile } from '../routes/uploads.ts';
import { importWebPages } from '../routes/notebooks.ts';
import { localOnlyMode } from '../chat/privacy.ts';
import { findSources } from '../chat/web-research.ts';
import { freshSummaries, pagesLabel } from '../chat/summaries.ts';
import { pageAt } from '../core/documents.ts';
import { editText, inWorkspace, lineChange, workspaceRoots, type AgentOptions } from './tools.ts';

// An agent run's way into the user's notebooks (the Agent page's "Notebooks" switch): an overview of all of them, so it
// sees what the user studies and how far they are, reading their sources, notes and chats, and changing them as asked
// (notes, sources, Studio items, new notebooks). Changes here are not in the folder's snapshots, so Undo cannot take
// them back; a note's text before the agent changes it is kept (chat/notebooks.ts keepNoteVersion), restored from its History.

const MAX_OUT = 12_000; // characters of one result
const READ_CHUNK = 12_000; // characters nb_read returns
const RANKED = 8;
const OUTLINE_LINE = 240; // characters of each part's summary in a source's map (nb_read with outline)
const CHATS = 8; // chats per notebook in the overview
const ASKED = 3; // of each, the latest questions shown

// Model-facing: the lines of the agent prompt about the notebooks. Every run may read them; `write` (the My notebooks
// switch) lets it change them too.
const READ_PROMPT = [
  "The user's notebooks are open to you with the nb_ tools. Each notebook is a subject they study: its sources (documents), notes, Studio items (quizzes, flashcards, summaries…) and the chats where they asked about it.",
  'To understand what they study and how far they are, start with nb_overview, then read what matters with nb_read: a chat (what they asked and were answered), a note, a source; and nb_search. Name notebooks, sources and chats exactly as nb_overview lists them.',
  'A long source (over about 15k tokens, a book or a long course) is not read whole: nb_read with outline gives its parts with their pages (from its summaries), nb_search with that source finds the passages a task needs, by meaning and by words; then nb_read only those parts, by page or offset.',
  // the user asks here what their documents say: the notebook answers, not what the model knows
  'When the user asks about what they study (a definition, a rule, an exercise, what a course says), and a notebook holds it, ask that notebook with nb_ask rather than answering from what you know: it answers from the ticked sources only, with each claim cited to a source and page. Give the user its answer with those sources, and add no facts it does not give; when it says the sources do not cover something, say so too.',
  'To see what a Studio item holds (the questions of a quiz, the cards, a summary, the slides), read it with nb_read and item.',
  // as a notebook chat's answers: the [n] become buttons that open the passage at its page
  'What you take from a source, cite right after it with the [n] that nb_read, nb_search and nb_ask gave it, like [3] or [3, 5]: the user clicks it to see that passage and page. The numbers hold for the whole run; never make one up.',
];
const READ_ONLY = 'You can only read the notebooks in this run: to write notes, tick sources or make Studio items, the user turns on "My notebooks" on the Agent page for a new run. Say so when a task needs it.';
const READS = new Set(['nb_overview', 'nb_read', 'nb_search', 'nb_ask', 'nb_find_sources']); // nb_find_sources adds nothing
// Model-facing, for nb_ask's own call: it has no tools, and unlike the notebook chat no general knowledge to fall back on.
const ASK_RULES =
  'This answer goes to an assistant that passes it on to the user, so it must hold only what the passages below say. You have no tools in it: use only these passages. ' +
  'Where they do not answer the question, or only part of it, say plainly which part the sources do not cover, and do not answer that part from general knowledge (this overrides what is said above about it). ' +
  'Cite each claim with its passage number, like [2]. Answer in the language of the question, briefly and exactly, keeping formulas, figures and terms as the sources write them.';
export const notebooksPrompt =(write: boolean) => [...READ_PROMPT, ...(write ? WRITE_PROMPT : [READ_ONLY])].join('\n');
// Model-facing: all a run is told when there is no notebook to read and it may not make one (generate.ts leaves the nb_ tools out).
export const NO_NOTEBOOKS = 'The user has no notebooks in the app yet. To have you make one, they turn on "My notebooks" on the Agent page for a new run: say so when a task needs it.';
const WRITE_PROMPT = [
  'A note you write is added unticked: the notebook chats do not read it until the user ticks it (nb_tick, when they ask). What you change in notebooks cannot be undone with Undo.',
  // a study plan the agent keeps up to date, and quizzes whose mistakes feed it
  'A study plan is a note titled "Study plan" in the notebook: a Markdown checklist by date, one line a day, e.g. "- [ ] Thu 13/11 · Chapter 2.1–2.3, then the flashcards (Computer Architecture.pdf)", sized to the time the user has. Ask them first (ask_user) what you cannot see: the goal and its date, the time per day, the days off.',
  'To follow a plan up: read it with nb_read, see what the user did since (nb_overview: chats, Studio items and their dates; the "Mistakes" note), tick what is done with nb_note_edit ("- [ ]" to "- [x]"), move what was missed to the next days (when several lines change, write the whole plan again with nb_note and replace: true: one step, and the old text is kept), add a review of the parts they got wrong, and tell them in short where they stand.',
  'To check what the user understood (after a part of the plan, or when they ask): make a quiz with nb_studio (kind quiz, topic: that part, count fewer; questionTypes with cloze for fill-in-the-blank and match for matching questions, when the user asks for them); it shows in this chat for them to take, so finish and tell them to send their results with the button at its end. ask_user is only for asking them, never for a quiz. When the results come back, add each question they got wrong to the note "Mistakes" with nb_note and append: true (the question, their answer, the right one), then give their score and what to go over again.',
];

const cap = (s: string) => (s.length > MAX_OUT ? `${s.slice(0, MAX_OUT)}\n…[cut]` : s);
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const oneLine = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};
const touch = (id: string) => run('UPDATE notebooks SET updated_at = ? WHERE id = ?', Date.now(), id);

// Newest first by the latest change to the notebook or one of its chats, as the Notebooks page lists them.
const notebooks = () => all<NotebookRow & { active_at: number }>('SELECT n.*, max(n.updated_at, coalesce((SELECT max(c.updated_at) FROM conversations c WHERE c.notebook_id = n.id), 0)) AS active_at FROM notebooks n ORDER BY active_at DESC');

// One of `list` by its name (case ignored) or the start of its id; `what` names the kind in the errors.
export function byName<T extends { id: string; name: string }>(list: T[], ref: unknown, what: string) {
  const r = String(ref ?? '').trim();
  // letters and digits only: Gemini wrote "Toán rời rạc 🥶" for the notebook "Toán rời rạc"
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const exact = list.filter((n) => n.name.toLowerCase() === r.toLowerCase());
  const byName = exact.length || !plain(r) ? exact : list.filter((n) => plain(n.name) === plain(r));
  const hits = byName.length ? byName : r.length >= 4 ? list.filter((n) => n.id.startsWith(r)) : [];
  if (hits.length === 1) return hits[0];
  if (hits.length) throw new Error(`Several ${what}s are called "${r}": give the id instead (${hits.map((n) => n.id.slice(0, 8)).join(', ')})`);
  throw new Error(`No ${what} "${r}". ${what[0].toUpperCase() + what.slice(1)}s: ${list.map((n) => n.name).join(', ') || 'none yet'}`);
}
export const notebookOf = (ref: unknown) => byName(notebooks(), ref, 'notebook');

function sourceOf(nb: NotebookRow, ref: unknown) {
  const r = String(ref ?? '').trim();
  const list = notebookSources(nb.id);
  // shortcut: two sources with the same name give the first; tell them apart by id if that ever matters
  const s = list.find((x) => x.name === r) ?? list.find((x) => x.name.toLowerCase() === r.toLowerCase());
  if (!s) throw new Error(`No source or note "${r}" in ${nb.name}. It has: ${list.map((x) => x.name).join(', ') || 'nothing yet'}`);
  return s;
}

// A chat's messages along the branch the user is on (its leaf back to the first message).
function branch(chat: { id: string; leaf_id: string | null }) {
  const rows = all<{ id: string; parent_id: string | null; role: string; content: string }>('SELECT id, parent_id, role, content FROM messages WHERE conversation_id = ? ORDER BY created_at', chat.id);
  const byId = new Map(rows.map((m) => [m.id, m]));
  const out: typeof rows = [];
  const seen = new Set<string>();
  for (let m = chat.leaf_id ? byId.get(chat.leaf_id) : undefined; m && !seen.has(m.id); m = m.parent_id ? byId.get(m.parent_id) : undefined) {
    seen.add(m.id);
    out.unshift(m);
  }
  return out.length ? out : rows;
}

type Chat = { id: string; title: string; updated_at: number; leaf_id: string | null };
const chatsOf = (notebookId: string) => all<Chat>('SELECT id, title, updated_at, leaf_id FROM conversations WHERE notebook_id = ? AND agent_dir IS NULL ORDER BY updated_at DESC', notebookId);

// Model-facing. One notebook as the overview shows it; `full`: every chat, with more of what was asked.
function describe(nb: NotebookRow & { active_at: number }, full: boolean) {
  const sources = notebookSources(nb.id);
  const docs = sources.filter((s) => !s.note);
  const notes = sources.filter((s) => s.note);
  const size = (s: Source) => (s.text === null ? 'no text yet' : `~${Math.round(estTokens(s.text) / 100) / 10}k tokens${freshSummaries(s.id, s.text.length) ? ', summarized' : ''}`);
  const studio = all<StudioOutputRow>('SELECT * FROM studio_outputs WHERE notebook_id = ? ORDER BY created_at DESC', nb.id);
  const chats = chatsOf(nb.id);
  const shown = full ? chats : chats.slice(0, CHATS);
  const lines = [
    `## ${nb.name} (id ${nb.id.slice(0, 8)}) · last active ${day(nb.active_at)}`,
    `Sources (${docs.length}, ${docs.filter((s) => s.selected).length} ticked): ${docs.map((s) => `${s.name} (${size(s)}${s.selected ? '' : ', unticked'})`).join('; ') || 'none'}`,
    `Notes (${notes.length}): ${notes.map((s) => `${s.name} (${size(s)}${s.selected ? '' : ', unticked'})`).join('; ') || 'none'}`,
    `Studio (${studio.length}): ${studio.map((o) => `${KINDS[o.kind]?.label ?? o.kind} "${o.title}" ${day(o.created_at)}${o.status === 'done' ? '' : ` (${o.status})`}`).join('; ') || 'none'}`,
    `Chats (${chats.length}, newest first${shown.length < chats.length ? `; ${shown.length} shown, nb_overview with this notebook lists all` : ''}):`,
    ...shown.map((c) => {
      const asked = branch(c).filter((m) => m.role === 'user' && m.content.trim());
      const last = asked.slice(-(full ? 2 * ASKED : ASKED)).map((m) => `"${oneLine(m.content, full ? 200 : 100)}"`);
      return `- chat ${c.id.slice(0, 8)} "${c.title}" · ${day(c.updated_at)} · ${asked.length} question${asked.length === 1 ? '' : 's'}${last.length ? `, latest: ${last.join(' / ')}` : ''}`;
    }),
  ];
  return lines.join('\n');
}

// The agent's notebook tools. Reading runs freely; writing asks in the "ask" approval mode, and a Studio item (which
// costs a model's tokens) asks unless nothing asks; `mustPlan` asks for every change until a plan is OK'd, as for files.
// `dir`: the run's folder, from which nb_add_source takes files (none: that tool is left out).
export function notebookAgentTools(o: { dir: string | string[] | null; approval: ApprovalSrc; mustPlan: boolean; conversationId: string; conv?: Pick<ConversationRow, 'id' | 'project_id'>; who: () => { provider: ProviderRow; model: string }; ui: boolean; check?: SelfCheck; write?: boolean; web?: boolean; cites?: Cite[]; onUsage?: (usage: { prompt_tokens: number; completion_tokens: number; cached?: number } | undefined, providerId: string, model: string) => void }): [string, Entry][] {
  const roots = workspaceRoots(o.dir);
  const webBlocked = () => o.web === false || localOnlyMode() || !!(o.conv?.project_id && get<Pick<ProjectRow, 'local_only'>>('SELECT local_only FROM projects WHERE id = ?', o.conv.project_id)?.local_only);
  const writeKey = () => (o.mustPlan ? `${PLAN_KEY}agent:notebooks:write` : approvalOf(o.approval) === 'ask' ? 'agent:notebooks:write' : null);
  const costKey = () => (o.mustPlan ? `${PLAN_KEY}agent:notebooks:studio` : approvalOf(o.approval) === 'all' ? null : 'agent:notebooks:studio');
  const ok = (text: string) => ({ ok: true, text: cap(text) });
  const keepOld = (s: Source) => keepNoteVersion(s.id, s.text ?? ''); // restored from the note's History in the app
  const kinds = Object.keys(KINDS);
  // a note written whole or edited is checked against the sources before finish (tools.ts); not the plan, nor an append
  // (the mistakes of a quiz, whose answers the app already checked)
  const check = o.check ?? { note: '' };
  const wrote = (title: string) => {
    if (title.toLowerCase() !== 'study plan') check.note = title;
  };
  const nbArg = { type: 'string', description: 'The notebook, by its name or id as nb_overview lists it' };
  // the run's citations, numbered for the whole run: generate.ts saves those the answer uses, as a notebook chat does
  const cites = o.cites ?? [];
  const cite = (nb: NotebookRow, c: Omit<Cite, 'notebook'>) => cites.push({ ...c, notebook: nb.id });

  // nb_read's other kinds: a chat, a long source's map, a Studio item (one tool for all reading, as each def goes with
  // every round of a run)
  const readChat = async (a: Record<string, unknown>) => {
    const ref = String(a.chat ?? '').trim();
    const escaped = ref.replace(/[\\%_]/g, '\\$&');
    const chat = ref.length >= 4 ? get<Chat & { notebook_id: string }>("SELECT id, title, updated_at, leaf_id, notebook_id FROM conversations WHERE id LIKE ? ESCAPE '\\' AND notebook_id IS NOT NULL AND agent_dir IS NULL", `${escaped}%`) : undefined;
    if (!chat) return { ok: false, text: `No notebook chat "${ref}": use a chat id from nb_overview.` };
    const msgs = branch(chat).filter((m) => m.content.trim());
    const blocks = msgs.map((m, i) => `[${i + 1}] ${m.role === 'user' ? 'User' : 'AI'}: ${m.content.length > 1500 ? `${m.content.slice(0, 1500)}…[cut]` : m.content}`);
    const from = Math.floor(Number(a.from) || 0);
    let start = from > 0 ? Math.min(from, blocks.length) - 1 : blocks.length;
    let end = start;
    let size = 0;
    if (from > 0) for (; end < blocks.length && size + blocks[end].length < READ_CHUNK; end++) size += blocks[end].length;
    else for (; start > 0 && size + blocks[start - 1].length < READ_CHUNK; start--) size += blocks[start - 1].length;
    if (from <= 0) end = blocks.length;
    const head = `Chat "${chat.title}" in ${get<NotebookRow>('SELECT * FROM notebooks WHERE id = ?', chat.notebook_id)?.name ?? 'a notebook'}, ${blocks.length} messages${start > 0 ? `; messages 1-${start} left out (from 1 reads them)` : ''}${end < blocks.length ? `; ${end + 1}-${blocks.length} left out (from ${end + 1})` : ''}:`;
    return ok([head, ...blocks.slice(start, end)].join('\n\n'));
  };
  const readOutline = async (a: Record<string, unknown>) => {
    const s = sourceOf(notebookOf(a.notebook), a.source);
    if (s.text === null) return { ok: false, text: `${s.name} has no text yet (a picture or a scan still being read).` };
    const starts = await pageStarts(s.id);
    const head = `${s.name}: ${s.text.length} characters${starts ? `, ${starts.length} pages` : ''}.`;
    const rows = freshSummaries(s.id, s.text.length);
    // shortcut: no summaries, no map (the user makes them in the Sources panel); the run then searches instead
    if (!rows?.length) return ok(`${head} It has no summaries yet, so no map: find what you need with nb_search and this source, then nb_read those parts. (The user can make them once with Prepare summaries under the notebook's sources, the source ticked.)`);
    const parts = rows.filter((r) => r.level === 0);
    return ok(
      [
        head,
        `About: ${rows.at(-1)!.text.trim()}`,
        `Parts (${parts.length}):`,
        ...parts.map((r) => `- ${pagesLabel(r.page_from, r.page_to) || 'part'} (offset ${r.start}): ${oneLine(r.text, OUTLINE_LINE)}`),
      ].join('\n'),
    );
  };
  const readStudio = async (a: Record<string, unknown>) => {
    const nb = notebookOf(a.notebook);
    const rows = all<StudioOutputRow>('SELECT * FROM studio_outputs WHERE notebook_id = ? ORDER BY created_at DESC', nb.id);
    const it = byName(rows.map((r) => ({ ...r, name: r.title })), a.item, 'Studio item');
    if (!it.content) return ok(`"${it.title}" (${KINDS[it.kind]?.label ?? it.kind}) has no content: it is ${it.status}${it.error ? `, ${it.error}` : ''}.`);
    // the passages each item quotes are left out: long, and nb_read opens the source itself
    let data: string;
    try {
      data = JSON.stringify(JSON.parse(it.content), (k, v) => (k === 'quote' ? undefined : v));
    } catch {
      data = it.content;
    }
    const from = Math.max(0, Math.floor(Number(a.offset) || 0));
    const end = from + READ_CHUNK;
    return ok(`${KINDS[it.kind]?.label ?? it.kind} "${it.title}" (${it.status}, ${day(it.created_at)}), characters ${from}-${Math.min(end, data.length)} of ${data.length}:\n${data.slice(from, end)}${end < data.length ? `\n…[more: nb_read with this item and offset ${end}]` : ''}`);
  };

  const tools: [string, Entry][] = [
    [
      'nb_overview',
      {
        def: fn(
          'nb_overview',
          "Overview of the user's notebooks, newest first: each one's sources, notes, Studio items and chats with the latest questions asked. Give a notebook to see all of its chats.",
          { notebook: { ...nbArg, description: 'Only this notebook, in full (optional)' } },
          [],
        ),
        approvalKey: () => null,
        parallel: true,
        run: async (a) => {
          if (a.notebook) return ok(describe(notebookOf(a.notebook), true));
          const list = notebooks();
          if (!list.length) return ok('The user has no notebook yet.');
          let text = `${list.length} notebook${list.length === 1 ? '' : 's'}:`;
          for (const [i, nb] of list.entries()) {
            const part = describe(nb, false);
            if (text.length + part.length > MAX_OUT)
              return ok(
                `${text}\n\n…and ${list.length - i} more: ${list
                  .slice(i)
                  .map((n) => n.name)
                  .join(', ')} (nb_overview with one of them shows it).`,
              );
            text += `\n\n${part}`;
          }
          return ok(text);
        },
      },
    ],
    [
      'nb_read',
      {
        def: fn(
          'nb_read',
          `Read one thing of a notebook, named as nb_overview lists it. source: a source or note (ticked or not), up to ${READ_CHUNK / 1000}k characters from offset or from a page; with outline, instead the map of a long source (its parts with pages and offsets, from its summaries). item: a Studio item as data (a quiz's questions and answers, flashcards, a summary, a mind map, slides, a podcast's script, a table). chat: a notebook chat, the questions and answers in order, from the end when long.`,
          {
            notebook: nbArg,
            source: { type: 'string', description: 'A source or note' },
            outline: { type: 'boolean', description: "With source: the source's map instead of its text" },
            item: { type: 'string', description: "A Studio item's title (or the start of its id)" },
            chat: { type: 'string', description: 'A chat id (no notebook needed)' },
            offset: { type: 'number', description: 'Character to start from, for a source or an item (default 0)' },
            page: { type: 'number', description: 'A PDF: the page to start from, instead of offset' },
            from: { type: 'number', description: 'A chat: the message number to start from, from 1' },
          },
          [],
        ),
        approvalKey: () => null,
        run: async (a) => {
          if (a.chat) return readChat(a);
          if (a.item) return readStudio(a);
          if (!a.source) return { ok: false, text: 'Name what to read: source (and notebook), item (and notebook) or chat.' };
          if (a.outline === true || a.outline === 'true') return readOutline(a);
          const nb = notebookOf(a.notebook);
          const s = sourceOf(nb, a.source);
          if (s.text === null) return { ok: false, text: `${s.name} has no text yet (a picture or a scan still being read).` };
          if (!s.note) check.note = '';
          const starts = await pageStarts(s.id);
          const page = Math.floor(Number(a.page) || 0);
          if (page && !starts) return { ok: false, text: `${s.name} has no pages: read it by offset.` };
          if (page && starts && (page < 1 || page > starts.length)) return { ok: false, text: `${s.name} has ${starts.length} pages.` };
          const from = page && starts ? starts[page - 1] : Math.max(0, Math.floor(Number(a.offset) || 0));
          const end = from + READ_CHUNK;
          const stop = Math.min(end, s.text.length);
          const pages = starts ? `, ${pagesLabel(pageAt(starts, from), pageAt(starts, Math.max(from, stop - 1)))}` : '';
          // one [n] per page read for PDFs, or ~2k-char segments for non-PDF sources
          const parts = splitReadParts(s.text, from, stop, starts);
          const lines = parts.map((p) => {
            const n = cite(nb, { attachment_id: s.id, name: s.name, page: p.page, heading: p.heading, start: p.start, length: p.length });
            return `[${n}]${p.page ? ` page ${p.page}` : p.heading ? ` · ${p.heading}` : ''}\n${s.text!.slice(p.start, p.start + p.length)}`;
          });
          // not cut by `ok`: the markers make it longer than READ_CHUNK, and the "more" line must stay
          return { ok: true, text: `${s.name}${s.note ? ' (note)' : ''}, characters ${from}-${stop} of ${s.text.length}${pages}; cite each part with its [n]:\n${lines.join('\n')}${end < s.text.length ? `\n…[more: nb_read with offset ${end}]` : ''}` };
        },
      },
    ],
    [
      'nb_search',
      {
        def: fn(
          'nb_search',
          "Search a notebook's sources and notes (ticked or not), or only one of them, for the passages that match best: by meaning when an embedding model is set, and by the words. Each comes with its source, page and the offset to nb_read from.",
          { notebook: nbArg, query: { type: 'string' }, source: { type: 'string', description: 'Only in this source or note (optional)' } },
          ['notebook', 'query'],
        ),
        approvalKey: () => null,
        run: async (a) => {
          const q = String(a.query ?? '');
          if (!q.trim()) return { ok: false, text: 'Empty query' };
          const nb = notebookOf(a.notebook);
          const docs = (a.source ? [sourceOf(nb, a.source)] : notebookSources(nb.id)).filter((s) => s.text !== null);
          await ensureIndexed(docs.map((s) => s.id));
          if (docs.some((s) => !s.note)) check.note = '';
          const hits = await hybridSearch(
            q,
            docs.map((s) => s.id),
            RANKED,
            o.conv,
          );
          const names = new Map(docs.map((s) => [s.id, s.name]));
          const first = cites.length + 1;
          for (const h of hits) cite(nb, { attachment_id: h.attachment_id, name: names.get(h.attachment_id)!, page: h.page, heading: h.heading, start: h.start, length: h.text.length });
          return ok(hits.length ? listPassages(hits, names, 'nb_read', first).join('\n\n') : 'No matches.');
        },
      },
    ],
    [
      'nb_ask',
      {
        def: fn(
          'nb_ask',
          "Ask a notebook a question and get its answer from its ticked sources only, as its own chat would answer: the passages that match best are found, a separate call answers from them alone, and each claim is cited [n] to a source and page (listed after the answer, the numbers checked). Use it for what the user asks about their documents, so the answer comes from them and not from what you know.",
          { notebook: nbArg, question: { type: 'string', description: "The question whole and on its own (it does not see this chat), in the user's language" } },
          ['notebook', 'question'],
        ),
        approvalKey: () => null,
        run: async (a, signal) => {
          const question = String(a.question ?? '').trim();
          if (!question) return { ok: false, text: 'Empty question' };
          const nb = notebookOf(a.notebook);
          if (!readable(nb.id).length) return ok(`No source of "${nb.name}" is ticked, so it has nothing to answer from. Search its sources with nb_search instead, or tick some with nb_tick when the user asks.`);
          const { provider, model } = o.who();
          const info = (await listModels(provider).catch(() => [])).find((i) => i.id === model);
          const found: Cite[] = [];
          const plan = await notebookContext(nb.id, fileBudget(info), [question], found, false, [], undefined, o.conv);
          const body = {
            model,
            messages: [
              { role: 'system', content: `${plan.lead ?? plan.text}\n\n${ASK_RULES}` },
              { role: 'user', content: `[Found in the notebook's sources for the question below]\n${plan.found ?? ''}\n\n[The question]\n${question}` },
            ],
            stream: true,
            stream_options: { include_usage: true },
            ...apiParams(Params.parse(settingsFor(provider.id, model).params), provider),
            ...effortParams(info, 'low', provider.kind),
          } as ChatCompletionCreateParamsStreaming;
          const splitter = new ThinkSplitter();
          let text = '';
          const r = await streamRound(provider, body, signal ?? new AbortController().signal, () => {}, (c) => (text += splitter.push(c).content), { kind: 'chat', conversationId: o.conversationId, notebookId: nb.id, explicit: true });
          o.onUsage?.(r.usage, provider.id, model);
          text = (text + splitter.flush().content).trim();
          if (!text) return { ok: false, text: `${model} sent no answer: try again, or use nb_search.` };
          const { cites: used, bad } = checkCites(text, found);
          // its own [n] become the run's numbers; one not among its passages is dropped (said below)
          const runN = new Map(Object.entries(used).map(([n, c]) => [Number(n), cite(nb, c)]));
          text = text.replace(CITE, (_, list: string) => {
            const ns = list.split(',').flatMap((x) => runN.get(Number(x)) ?? []);
            return ns.length ? `[${ns.join(', ')}]` : '';
          });
          const list = [...runN].map(([local, n]) => `[${n}] ${used[local].name}${used[local].page ? `, page ${used[local].page}` : ''}${used[local].heading ? ` · ${used[local].heading}` : ''}`);
          return ok(
            [
              `"${nb.name}" answers, from its ticked sources (keep its [n] where you use it):`,
              text,
              list.length ? `Sources:\n${list.join('\n')}` : 'It cited no passage: treat the answer as not from the sources.',
              bad.length ? `Cited but not among its passages, so unchecked: [${bad.join('], [')}]` : '',
            ].filter(Boolean).join('\n\n'),
          );
        },
      },
    ],
    [
      'nb_note',
      {
        def: fn(
          'nb_note',
          'Write a note in a notebook, in Markdown: a new one, more at the end of the note with that name (append), or its whole text again (replace: the old text goes). To change part of a note use nb_note_edit.',
          {
            notebook: nbArg,
            // not `title`: 9Router's Gemini translation drops a property of that name
            name: { type: 'string', description: 'Its title, short, e.g. Study plan' },
            content: { type: 'string', description: 'The whole note, or with append what to add' },
            append: { type: 'boolean', description: 'Add content at the end of the note with that name (made if there is none)' },
            replace: { type: 'boolean', description: 'content is the whole new text of the note with that name, its old text included where it stays' },
          },
          ['notebook', 'name', 'content'],
        ),
        approvalKey: writeKey,
        run: async (a) => {
          const nb = notebookOf(a.notebook);
          const title =
            String(a.name ?? a.title ?? '') // title: the name before
              .trim()
              .slice(0, 200) || 'Note';
          const content = withSources(String(a.content ?? ''), cites); // its [n] listed at the end, as a notebook chat's notes
          const old = notebookSources(nb.id).find((s) => s.note && s.name.toLowerCase() === title.toLowerCase());
          if (old && a.append === true) {
            saveNote(old.id, old.name, `${(old.text ?? '').trimEnd()}\n\n${content.trim()}\n`);
            touch(nb.id);
            return ok(`Added to the end of the note "${old.name}" in ${nb.name}.`);
          }
          // a note of that name, neither append nor replace: the model meant to add, or did not know it was there
          if (old && a.replace !== true) return { ok: false, text: `${nb.name} already has a note "${old.name}". To add to its end: nb_note with append: true. To write its whole text again (the old text goes): replace: true, with all of it you keep. To change a part: nb_note_edit. For another note: another name.` };
          if (old) {
            keepOld(old);
            saveNote(old.id, old.name, content);
            touch(nb.id);
            wrote(old.name);
            return ok(`Replaced the text of the note "${old.name}" in ${nb.name} ${lineChange(old.text ?? '', content)}.`);
          }
          const { name } = addNote(nb.id, title, content, false);
          if (a.append !== true) wrote(name);
          return ok(`Added the note "${name}" to ${nb.name}, unticked.`);
        },
      },
    ],
    [
      'nb_note_edit',
      {
        def: fn(
          'nb_note_edit',
          'Replace one exact piece of a note with new text. old_str must appear exactly once in it: copy it from nb_read.',
          { notebook: nbArg, note: { type: 'string', description: 'The note as nb_overview lists it' }, old_str: { type: 'string' }, new_str: { type: 'string' } },
          ['notebook', 'note', 'old_str', 'new_str'],
        ),
        approvalKey: writeKey,
        run: async (a) => {
          const nb = notebookOf(a.notebook);
          const s = sourceOf(nb, a.note);
          if (!s.note) return { ok: false, text: `${s.name} is a source the user added, not a note: only notes can be changed.` };
          const done = editText(s.text ?? '', String(a.old_str ?? ''), String(a.new_str ?? ''), (t) => {
            keepOld(s);
            saveNote(s.id, s.name, t);
          }, false, 'nb_read');
          touch(nb.id);
          wrote(s.name);
          return ok(`Edited the note "${s.name}" in ${nb.name}: ${done}`);
        },
      },
    ],
    [
      'nb_find_sources',
      {
        def: fn(
          'nb_find_sources',
          "Search the web for new sources for a notebook, as its Sources panel does: up to ten pages, ranked, each with its url and what it gives. Use it rather than web_search when the user asks to find sources for a notebook. Nothing is added: add the ones worth keeping with nb_add_source and urls. They also show under your reply, where the user can tick and import others.",
          {
            notebook: nbArg,
            query: { type: 'string', description: "What to find sources about, in the language of the notebook's sources" },
            kind: { type: 'string', enum: ['web', 'news', 'academic'], description: 'web (default), news for recent events, academic for papers' },
          },
          ['notebook', 'query'],
        ),
        approvalKey: () => null,
        run: async (a, signal) => {
          if (webBlocked()) return { ok: false, text: 'Local only mode is on: nothing is searched on the web. The user can turn it off in Settings → Privacy.' };
          const nb = notebookOf(a.notebook);
          const r = await findSources(nb.id, o.who(), a, signal);
          if (typeof r === 'string') return { ok: false, text: r };
          if (!r.items.length) return ok(`Nothing found for "${r.query}". Searched: ${r.searched.join('; ')}${r.notes.length ? `\n${r.notes.join('\n')}` : ''}`);
          // the id: the list under the reply (client WebResearch.tsx FoundInChat) reads it to find the notebook
          return ok(`Found for ${nb.name} (notebook id ${nb.id}):\n${r.summary ? `${r.summary}\n` : ''}${r.items.map((p, i) => `${i + 1}. ${p.title} ${p.url}${p.about ? `\n   ${p.about}` : ''}`).join('\n')}`);
        },
      },
    ],
    [
      'nb_add_source',
      {
        def: fn(
          'nb_add_source',
          'Add sources to a notebook, ticked: web pages or online PDFs by their urls (as nb_find_sources or web_search found them), read and kept as the Sources panel of a notebook does; or a file of the working folder, when the run has one (PDF, Word, Excel, PowerPoint, images, text and code; scans are read by OCR in the background).',
          {
            notebook: nbArg,
            urls: { type: 'array', items: { type: 'string' }, description: 'Addresses of web pages or PDFs, http or https' },
            path: { type: 'string', description: 'Instead of urls: a file path in the working folder, e.g. docs/chapter1.pdf' },
          },
          ['notebook'],
        ),
        approvalKey: writeKey,
        run: async (a, signal) => {
          if (webBlocked()) return { ok: false, text: 'Local only mode is on: nothing is searched on the web. The user can turn it off in Settings → Privacy.' };
          const nb = notebookOf(a.notebook);
          const room = MAX_SOURCES - notebookSources(nb.id).length;
          if (room <= 0) return { ok: false, text: `${nb.name} already holds ${MAX_SOURCES} sources, the most a notebook can.` };
          const urls = [a.urls, a.url].flat().filter(Boolean).map((u) => String(u).trim()); // url: the old one-page form
          if (urls.length) {
            if (webBlocked()) return { ok: false, text: 'Local only mode is on: nothing is read from the web. The user can turn it off in Settings → Privacy.' };
            const bad = urls.find((u) => !/^https?:\/\/\S+$/i.test(u) || u.length > 2000);
            if (bad) return { ok: false, text: `Not a web address: ${bad}` };
            if (urls.length > room) return { ok: false, text: `${nb.name} has room for ${room} more sources, not ${urls.length}.` };
            const r = await importWebPages(nb.id, urls.map((url) => ({ url, title: '', engine: '' })), signal);
            if (r.added) touch(nb.id);
            const failed = r.failed.map((f) => `${f.url}: ${f.error}`).join('\n');
            if (!r.added) return { ok: false, text: `Nothing added.${failed ? `\n${failed}` : ''}` };
            return ok(`Added to ${nb.name} as sources, ticked: ${r.names.join(', ')}.${failed ? `\nNot added:\n${failed}` : ''}`);
          }
          if (!a.path) return { ok: false, text: 'Give urls (web pages) or path (a file of the working folder).' };
          const up = await uploadFile(inWorkspace(roots, a.path).full);
          run('INSERT OR IGNORE INTO notebook_sources (notebook_id, attachment_id, added_at) VALUES (?, ?, ?)', nb.id, up.id, Date.now());
          startImages();
          touch(nb.id);
          return ok(`Added ${up.name} to ${nb.name} as a source, ticked${up.ocr ? '. It is a scan: OCR reads it in the background, so its text comes later' : ''}.`);
        },
      },
    ],
    [
      'nb_tick',
      {
        def: fn(
          'nb_tick',
          'Tick sources or notes of a notebook (its chats and Studio read them) or untick them (left out).',
          { notebook: nbArg, sources: { type: 'array', items: { type: 'string' }, description: 'Names as nb_overview lists them' }, ticked: { type: 'boolean' } },
          ['notebook', 'sources', 'ticked'],
        ),
        approvalKey: writeKey,
        run: async (a) => {
          const nb = notebookOf(a.notebook);
          const list = (Array.isArray(a.sources) ? a.sources : [a.sources]).map((r) => sourceOf(nb, r));
          for (const s of list) run('UPDATE notebook_sources SET selected = ? WHERE notebook_id = ? AND attachment_id = ?', a.ticked ? 1 : 0, nb.id, s.id);
          return ok(`${a.ticked ? 'Ticked' : 'Unticked'} in ${nb.name}: ${list.map((s) => s.name).join(', ')}.`);
        },
      },
    ],
    [
      'nb_create',
      {
        def: fn('nb_create', 'Create a new, empty notebook for a subject.', { name: { type: 'string' } }, ['name']),
        approvalKey: writeKey,
        run: async (a) => {
          const name = String(a.name ?? '')
            .trim()
            .slice(0, 100);
          if (!name) return { ok: false, text: 'name is empty' };
          if (notebooks().some((n) => n.name.toLowerCase() === name.toLowerCase())) return { ok: false, text: `A notebook called "${name}" already exists.` };
          const now = Date.now();
          run('INSERT INTO notebooks (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', randomUUID(), name, now, now);
          return ok(`Created the notebook "${name}".`);
        },
      },
    ],
    [
      'nb_studio',
      {
        def: fn(
          'nb_studio',
          `Start making a Studio item from a notebook's ticked sources: ${kinds.map((k) => `${k} (${KINDS[k].label})`).join(', ')}. It is made in the background and shows in this chat when ready (and in that notebook's Studio panel).`,
          {
            notebook: nbArg,
            kind: { type: 'string', enum: kinds },
            ...STUDIO_PARAMS, // every choice of the Studio dialog (chat/studio.ts)
          },
          ['notebook', 'kind'],
        ),
        approvalKey: costKey,
        run: async (a, signal) => {
          const { notebook, ...rest } = a;
          return studioTool(notebookOf(notebook).id, o.conversationId, o.who, o.ui, o.conv)[1].run(rest, signal);
        },
      },
    ],
  ];
  // without the My notebooks switch, only reading; without web, no web source search
  return tools.filter(([name]) => (o.write !== false || READS.has(name)) && (o.web !== false || name !== 'nb_find_sources'));
}
