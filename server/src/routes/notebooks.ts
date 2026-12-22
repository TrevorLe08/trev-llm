import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { all, get, run, tx, UPLOAD_DIR, type AttachmentRow, type NotebookRow } from '../core/db.ts';
import { HttpError, isSafeId } from '../core/http.ts';
import { activeJob } from '../core/jobs.ts';
import { estTokens } from '../chat/context.ts';
import { MAX_SOURCES, addNote, getNotebook, keepNoteVersion, notebookSources, noteVersions, readable, saveNote, uniqueName, VERSION_ID } from '../chat/notebooks.ts';
import { checkPaidRequest } from '../chat/paid-guard.ts';
import { assertMayUse, localOnlyMode } from '../chat/privacy.ts';
import { estimateSummaries, freshSummaries, ocrBusy, queueSummaries, summaryStates } from '../chat/summaries.ts';
import { attachment, deckPptx, fileName, layoutDeck, LOOKS, slidePng, type Deck, type Pictures } from '../chat/slides.ts';
import { audioDir, continueStudio, dropAudio, dropPictures, EditedCard, KINDS, pictureName, picturesDir, POSTER_ASPECTS, POSTER_STYLES, recordAgain, retryStudio, reviseInfographic, reviseSlide, undoRevise, saveVideo, startStudio, stopStudio, StudioOptions, studioOutputs, type Podcast, type Video } from '../chat/studio.ts';
import { compareAction, CompareAction, compareNote, CompareStart, reconcileColumn, startCompare, suggestColumns, suggestQuestions } from '../chat/compare.ts';
import { OutlineAsk, ResearchStart, retryResearch, setMade, startResearch, suggestOutline } from '../chat/research.ts';
import { joinSounds } from '../chat/speech.ts';
import { checkCitations } from '../chat/cite-check.ts';
import multer from 'multer';
import { AUTO } from '../models/auto.ts';
import { choiceProvider } from '../models/endpoint.ts';
import { getProvider } from '../models/providers.ts';
import { embedAllSources, embedChoice, notebookEmbedStatus } from '../rag/embed.ts';
import { picturesIn, startImages } from '../rag/images.ts';
import { resolveOcrTarget, startVisionOcr, stopVisionOcr } from '../rag/ocr-vision.ts';
import { attachmentIdsOf, contentUploadIdsOf, dropUnusedAttachments, flushDeleted, shotIdsOf } from '../chat/store.ts';
import { fetchSource, paperSource, renderSource } from '../chat/web-sources.ts';
import { chromiumState } from '../chat/chromium.ts';
import { academicEmail, SEARCH_KINDS, searchLinks } from '../tools/search.ts';
import { dropWebResearch, normalUrl, runs, sameRuns, startWebResearch, suggestSearches, thin, webResearchOf } from '../chat/web-research.ts';
import { ingest, ocrStatusMap } from './uploads.ts';

export const notebooks = Router();

// The notebook page: the notebook and its sources.
function view(id: string) {
  const notebook = getNotebook(id);
  const list = notebookSources(id);
  const jobs = ocrStatusMap(list.map((s) => s.id));
  const summaries = summaryStates(id, list);
  const sources = list.map((s) => ({ id: s.id, name: s.name, mime: s.mime, size: s.size, selected: !!s.selected, note: !!s.note, ...meta(s.meta_json), tokens: sourceTokens(s.id, s.text ?? ''), ocr: jobs.get(s.id), summary: summaries.get(s.id) }));
  return { notebook, sources };
}
// what a source found on the web says of where it came from
function meta(json: string | null) {
  if (!json) return { url: undefined, abstractOnly: undefined };
  const m = JSON.parse(json) as {
    url?: string;
    title?: string;
    authors?: string[];
    year?: number | null;
    venue?: string;
    doi?: string | null;
    arxiv?: string | null;
    abstract_only?: boolean;
  };
  const hasCitation = !!(m.authors?.length || m.doi || m.arxiv || m.venue || m.year != null || m.title || m.url);
  return {
    url: m.url,
    abstractOnly: m.abstract_only || undefined,
    ...(hasCitation && {
      citation: {
        ...(m.title && { title: m.title }),
        ...(m.authors?.length && { authors: m.authors }),
        ...(m.year !== undefined && m.year !== null && { year: m.year }),
        ...(m.venue && { venue: m.venue }),
        ...(m.doi && { doi: m.doi }),
        ...(m.arxiv && { arxiv: m.arxiv }),
        ...(m.url && { url: m.url }),
      },
    }),
  };
}
// Counting tokens in a multi-megabyte scan on every call adds up (the page asks every few seconds while a scan is read).
const tokenMemo = new Map<string, { length: number; tokens: number }>();
function sourceTokens(id: string, text: string) {
  const hit = tokenMemo.get(id);
  if (hit?.length === text.length) return hit.tokens;
  const tokens = Math.round(estTokens(text));
  tokenMemo.set(id, { length: text.length, tokens });
  return tokens;
}
const touch = (id: string) => run('UPDATE notebooks SET updated_at = ? WHERE id = ?', Date.now(), id);
const Name = z.string().trim().min(1).max(100);

// active_at: the latest change to the notebook or any of its chats.
notebooks.get('/', (_req, res) => {
  res.json(
    all<NotebookRow & { sources: number; chats: number; active_at: number }>(
      `SELECT n.*, (SELECT count(*) FROM notebook_sources s WHERE s.notebook_id = n.id) AS sources,
         (SELECT count(*) FROM conversations c WHERE c.notebook_id = n.id AND c.agent_dir IS NULL) AS chats,
         max(n.updated_at, coalesce((SELECT max(c.updated_at) FROM conversations c WHERE c.notebook_id = n.id), 0)) AS active_at
       FROM notebooks n ORDER BY active_at DESC`,
    ),
  );
});

notebooks.post('/', (req, res) => {
  const { name } = z.object({ name: Name }).parse(req.body);
  const id = randomUUID();
  const now = Date.now();
  run('INSERT INTO notebooks (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', id, name, now, now);
  res.json(view(id));
});

notebooks.get('/:id', (req, res) => {
  res.json(view(req.params.id));
});

// Search by meaning for this notebook only (rag/embed.ts): how far its sources are embedded, and embedding them now
// rather than as questions reach them.
notebooks.get('/:id/embedding', (req, res) => {
  res.json(notebookEmbedStatus(getNotebook(req.params.id).id));
});

notebooks.post('/:id/embedding', async (req, res) => {
  const n = getNotebook(req.params.id);
  const c = embedChoice();
  if (!c) throw new HttpError(400, 'Pick an embedding model first under Roles → Embedding');
  const p = choiceProvider(c);
  assertMayUse(p);
  checkPaidRequest(p, { kind: 'embed', isExplicit: true, peekBypass: true });
  await embedAllSources(n.id, true);
  res.json(notebookEmbedStatus(n.id));
});

notebooks.patch('/:id', (req, res) => {
  const { name, icon } = z.object({ name: Name, icon: z.string().trim().max(16) }).partial().parse(req.body);
  const n = getNotebook(req.params.id);
  run('UPDATE notebooks SET name = ?, icon = ?, updated_at = ? WHERE id = ?', name ?? n.name, icon ?? n.icon, Date.now(), n.id);
  res.json(view(req.params.id));
});

// Adds already-uploaded files (POST /api/uploads) as sources, selected.
notebooks.post('/:id/sources', (req, res) => {
  const { files } = z.object({ files: z.array(z.object({ id: z.string() })).min(1).max(MAX_SOURCES) }).parse(req.body);
  const n = getNotebook(req.params.id);
  for (const { id } of files) if (!get<AttachmentRow>('SELECT id FROM attachments WHERE id = ?', id)) throw new HttpError(400, 'File not found');
  const have = new Set(notebookSources(n.id).map((s) => s.id));
  if (new Set([...have, ...files.map((f) => f.id)]).size > MAX_SOURCES) throw new HttpError(400, `A notebook holds up to ${MAX_SOURCES} sources`);
  const now = Date.now();
  for (const { id } of files) run('INSERT OR IGNORE INTO notebook_sources (notebook_id, attachment_id, added_at) VALUES (?, ?, ?)', n.id, id, now);
  startImages();
  touch(n.id);
  res.json(view(n.id));
});

// Search the web for sources (plans N5, N7): the search engines of Tools → Web search; a fast or deep research
// (chat/web-research.ts) in the background, which the page asks after; then the pages ticked, read and added as sources,
// with a deep research's report as a note. Nothing leaves this computer in local-only mode.
const webAllowed = () => {
  if (localOnlyMode()) throw new HttpError(400, 'Local only mode is on: nothing is searched or read on the web. Turn it off in Settings → Privacy.');
};
notebooks.post('/:id/web/search', async (req, res) => {
  webAllowed();
  getNotebook(req.params.id);
  const { query, kind } = z.object({ query: z.string().trim().min(1).max(300), kind: z.enum(SEARCH_KINDS).default('web') }).parse(req.body);
  const ac = new AbortController();
  res.on('close', () => !res.writableEnded && ac.abort());
  res.json(await searchLinks(query, kind, ac.signal));
});
notebooks.post('/:id/web/research', (req, res) => {
  webAllowed();
  const n = getNotebook(req.params.id);
  const b = z
    .object({ query: z.string().trim().min(1).max(1000), kind: z.enum(SEARCH_KINDS).default('web'), mode: z.enum(['fast', 'deep']).default('fast'), answers: z.string().trim().max(1000).optional() })
    .and(Who.partial({ providerId: true, model: true }))
    .parse(req.body);
  // a fast research without a model (Auto) searches the words typed as they are
  const who = b.providerId && b.model && b.model !== AUTO ? { provider: whoFor(n.id, { ...b, providerId: b.providerId, model: b.model }), model: b.model } : null;
  res.json(startWebResearch(n.id, who, b));
});
notebooks.get('/:id/web/research', (req, res) => void res.json(webResearchOf(getNotebook(req.params.id).id)));
// A few searches the model suggests from the sources' names, for the add-sources dialog.
notebooks.post('/:id/web/suggestions', async (req, res) => {
  webAllowed();
  const n = getNotebook(req.params.id);
  const b = Who.parse(req.body);
  const ac = new AbortController();
  res.on('close', () => !res.writableEnded && ac.abort());
  const names = notebookSources(n.id).map((s) => s.name.replace(/\.(md|pdf|docx?|pptx?|xlsx?|txt)$/i, ''));
  res.json(await suggestSearches(n.id, { provider: whoFor(n.id, b), model: b.model }, n.name, names, ac.signal));
});
notebooks.delete('/:id/web/research', (req, res) => {
  dropWebResearch(getNotebook(req.params.id).id);
  res.json(null);
});
const Url = z.string().trim().url().max(2000);
// a paper of an academic search (tools/academic.ts Paper), as the search gave it
const PaperPick = z.object({
  title: z.string().trim().min(1).max(500),
  authors: z.array(z.string().max(200)).max(100).default([]),
  year: z.number().int().nullable().default(null),
  venue: z.string().max(300).default(''),
  doi: z.string().max(300).nullable().default(null),
  arxiv: z.string().max(100).nullable().default(null),
  url: Url,
  pdfUrl: Url.nullable().default(null),
  abstract: z.string().max(20_000).default(''),
  citations: z.number().int().nullable().default(null),
});
const WebPick = z.object({ url: Url, title: z.string().trim().max(300).default(''), engine: z.string().trim().max(200).default(''), content: z.string().max(20_000).optional(), paper: PaperPick.optional() });
notebooks.post('/:id/web/import', async (req, res) => {
  webAllowed();
  const n = getNotebook(req.params.id);
  const { items, report } = z
    .object({ items: z.array(WebPick).max(30), report: z.object({ title: z.string().trim().min(1).max(200), text: z.string().min(1).max(200_000) }).optional() })
    .refine((b) => b.items.length || b.report, 'Nothing to add')
    .parse(req.body);
  if (notebookSources(n.id).length + items.length + (report ? 1 : 0) > MAX_SOURCES) throw new HttpError(400, `A notebook holds up to ${MAX_SOURCES} sources`);
  const ac = new AbortController();
  res.on('close', () => !res.writableEnded && ac.abort());
  const failed: { url: string; error: string }[] = [];
  let added = 0;
  if (report) {
    addNote(n.id, report.title, report.text, true);
    added++;
  }
  const r = await importWebPages(n.id, items, ac.signal);
  failed.push(...r.failed);
  added += r.added;
  if (added) touch(n.id);
  res.json({ view: view(n.id), failed });
});

// Web pages (or papers) read and added to a notebook as sources, ticked: also an agent's nb_add_source with a url.
// Not one already there, nor a page that is only a menu or the text of another source; why each failed is answered.
type WebItem = z.infer<typeof WebPick>;
export async function importWebPages(notebookId: string, items: WebItem[], signal: AbortSignal) {
  const failed: { url: string; error: string }[] = [];
  const names: string[] = []; // as added
  const sources = notebookSources(notebookId);
  const have = new Set(sources.flatMap((s) => (s.meta_json ? [normalUrl((JSON.parse(s.meta_json) as { url?: string }).url ?? '')] : [])));
  const todo = items.filter((it, i) => {
    const again = have.has(normalUrl(it.url)) || items.findIndex((x) => normalUrl(x.url) === normalUrl(it.url)) < i;
    if (again) failed.push({ url: it.url, error: 'already a source of this notebook' });
    return !again;
  });
  const contentSource = (it: (typeof items)[number]) => {
    let host = 'page';
    try {
      host = new URL(it.url).hostname;
    } catch {
      /* keep fallback */
    }
    const safe = it.title.replace(/[\\/:*?"<>|\s]+/g, ' ').trim().slice(0, 80).trim() || host;
    // said in the source itself: a search engine often gives only the parts of a page that match
    const text = `[The page itself could not be read: this is the text ${it.engine || 'the search engine'} gave of it, parts may be missing.]\n\n${it.content!}`;
    return { url: it.url, name: `${safe}.md`, mime: 'text/plain' as const, data: Buffer.from(text, 'utf8'), abstractOnly: false };
  };
  // read four at a time; added one by one (names are checked against those taken)
  const read = async (it: (typeof items)[number]) => {
    if (it.paper) return paperSource(it.paper, academicEmail(), signal);
    const given = it.content && !thin(it.content);
    let little: Awaited<ReturnType<typeof fetchSource>> | null = null;
    try {
      const got = await fetchSource(it.url, it.title, signal);
      if (got.mime === 'application/pdf' || !thin(got.data.toString('utf8'))) return { ...got, abstractOnly: false };
      little = got;
    } catch (err) {
      if (signal.aborted || (!given && !(err as { scripted?: boolean }).scripted)) throw err;
    }
    // nearly no text: what the search engine read of it, else the page once its scripts have run
    if (given) return contentSource(it);
    // a page with a few words may be only a menu: not worth asking the user to download the browser for
    if (little && chromiumState().status !== 'ready') return { ...little, abstractOnly: false };
    return { ...(await renderSource(it.url, it.title, signal)), abstractOnly: false };
  };
  const pages: PromiseSettledResult<Awaited<ReturnType<typeof read>>>[] = [];
  for (let i = 0; i < todo.length; i += 4) pages.push(...(await Promise.allSettled(todo.slice(i, i + 4).map(read))));
  // the notebook's files and pages, and those added now: a page with the text of one is not added again
  const texts = sources.flatMap((s) => (!s.note && s.text ? [{ name: s.name, runs: runs(s.text) }] : []));
  for (const [i, it] of todo.entries()) {
    try {
      const got = pages[i];
      if (got.status === 'rejected') throw got.reason;
      const page = got.value;
      // shortcut: a PDF's text is known only once ingested, so a PDF is not checked here; check after ingest if it matters.
      // A paper's abstract is short but no menu: only its sameness is checked
      if (page.mime !== 'application/pdf') {
        const text = page.data.toString('utf8');
        if (!it.paper && thin(text)) throw new Error('almost no text on this page: only its menu or a sign-in, or it is built by its scripts');
        const mine = runs(text);
        const twin = texts.find((s) => sameRuns(s.runs, mine));
        if (twin) throw new Error(`the same text as ${twin.name}`);
        texts.push({ name: page.name, runs: mine });
      }
      const id = randomUUID();
      writeFileSync(path.join(UPLOAD_DIR, id), page.data);
      // the AI cites sources by name: one taken gets a number before its extension
      const taken = new Set(notebookSources(notebookId).map((s) => s.name));
      const dot = page.name.lastIndexOf('.');
      let name = page.name;
      for (let k = 2; taken.has(name); k++) name = `${page.name.slice(0, dot)} (${k})${page.name.slice(dot)}`;
      await ingest(id, name, page.mime, page.data.length, true); // deletes the file when it cannot be read
      run('INSERT INTO notebook_sources (notebook_id, attachment_id, added_at, meta_json) VALUES (?, ?, ?, ?)', notebookId, id, Date.now(), JSON.stringify({ url: it.paper ? it.paper.url : page.url, title: it.paper ? it.paper.title : it.title, engine: it.engine, fetched_at: Date.now(), ...(it.paper && { doi: it.paper.doi, arxiv: it.paper.arxiv || undefined, authors: it.paper.authors, year: it.paper.year, venue: it.paper.venue, pdf_url: page.mime === 'application/pdf' ? page.url : undefined, abstract_only: page.abstractOnly || undefined }) }));
      names.push(name);
    } catch (err) {
      if (signal.aborted) throw err;
      failed.push({ url: it.url, error: (err as Error).message });
    }
  }
  if (names.length) startImages();
  return { added: names.length, names, failed };
}

// Selects all the sources for the chats, or leaves them all out.
notebooks.patch('/:id/sources', (req, res) => {
  const { selected } = z.object({ selected: z.boolean() }).parse(req.body);
  const n = getNotebook(req.params.id);
  run('UPDATE notebook_sources SET selected = ? WHERE notebook_id = ?', +selected, n.id);
  res.json(view(n.id));
});

// Selects a source for the chats, or leaves it out.
notebooks.patch('/:id/sources/:attachmentId', (req, res) => {
  const { selected } = z.object({ selected: z.boolean() }).parse(req.body);
  const n = getNotebook(req.params.id);
  if (!run('UPDATE notebook_sources SET selected = ? WHERE notebook_id = ? AND attachment_id = ?', +selected, n.id, req.params.attachmentId).changes) throw new HttpError(404, 'Source not found');
  res.json(view(n.id));
});

// A note the user writes (chat/notebooks.ts: addNote): a text source, ticked, that the chats read like any other.
const NoteBody = z.object({ title: Name.optional(), text: z.string().max(200_000).optional() });
const noteOf = (notebookId: string, id: string) => {
  const s = notebookSources(notebookId).find((x) => x.id === id && x.note);
  if (!s) throw new HttpError(404, 'Note not found');
  return s;
};

notebooks.post('/:id/notes', (req, res) => {
  const { title, text = '' } = NoteBody.parse(req.body);
  const n = getNotebook(req.params.id);
  const { id } = addNote(n.id, title ?? 'New note', text, true);
  res.json({ ...view(n.id), noteId: id });
});

notebooks.patch('/:id/notes/:attachmentId', (req, res) => {
  const { title, text } = NoteBody.parse(req.body);
  const n = getNotebook(req.params.id);
  const note = noteOf(n.id, req.params.attachmentId);
  saveNote(note.id, title ? uniqueName(n.id, title, note.id) : note.name, text ?? note.text ?? '');
  touch(n.id);
  res.json(view(n.id));
});

// A note's older texts (kept before the agent changed it, or before a restore), newest first.
notebooks.get('/:id/notes/:attachmentId/history', (req, res) => {
  res.json(noteVersions(noteOf(getNotebook(req.params.id).id, req.params.attachmentId).id));
});
// One of them back as the note's text; the text it replaces is kept, so a restore can be undone the same way.
notebooks.post('/:id/notes/:attachmentId/history/:version/restore', (req, res) => {
  const n = getNotebook(req.params.id);
  const note = noteOf(n.id, req.params.attachmentId);
  const old = VERSION_ID.test(req.params.version) && noteVersions(note.id).find((v) => v.id === req.params.version);
  if (!old) throw new HttpError(404, 'That version is gone');
  keepNoteVersion(note.id, note.text ?? '');
  saveNote(note.id, note.name, old.text);
  touch(n.id);
  res.json({ text: old.text });
});

// Removes a source; its file goes too unless a chat, a project or another notebook still uses it.
notebooks.delete('/:id/sources/:attachmentId', (req, res) => {
  const n = getNotebook(req.params.id);
  stopVisionOcr(req.params.attachmentId);
  run('DELETE FROM notebook_sources WHERE notebook_id = ? AND attachment_id = ?', n.id, req.params.attachmentId);
  dropUnusedAttachments([req.params.attachmentId]);
  touch(n.id);
  res.json(view(n.id));
});

// Re-reads low-confidence (or specified) pages of a scanned source using the Vision OCR role (or chat model).
notebooks.post('/:id/sources/:attachmentId/ocr-vision', async (req, res) => {
  const n = getNotebook(req.params.id);
  const s = notebookSources(n.id).find((x) => x.id === req.params.attachmentId);
  if (!s) throw new HttpError(404, 'Source not found');
  const { providerId, model, pages } = z
    .object({ providerId: z.string().optional(), model: z.string().min(1).optional(), pages: z.array(z.number().int().min(1)).max(50).optional() })
    .parse(req.body ?? {});
  const target = resolveOcrTarget({ providerId, model });
  await startVisionOcr(s.id, target.provider, target.model, { notebookId: n.id, pages });
  res.json(view(n.id));
});

// The text the AI reads from a source, for viewing it in the app.
notebooks.get('/:id/sources/:attachmentId/text', (req, res) => {
  const s = notebookSources(getNotebook(req.params.id).id).find((x) => x.id === req.params.attachmentId);
  if (!s) throw new HttpError(404, 'Source not found');
  res.json({ name: s.name, text: s.text });
});

// The pictures of a part of a source, shown with a citation.
notebooks.get('/:id/sources/:attachmentId/pictures', (req, res) => {
  const s = notebookSources(getNotebook(req.params.id).id).find((x) => x.id === req.params.attachmentId);
  if (!s) throw new HttpError(404, 'Source not found');
  res.json(picturesIn(s.id, Number(req.query.start) || 0, Number(req.query.length) || 0));
});

// A PDF source itself, shown by the browser (a citation opens it at its page with #page=N). Other files are not served:
// their text above is what the AI read.
notebooks.get('/:id/sources/:attachmentId/file', (req, res) => {
  const s = notebookSources(getNotebook(req.params.id).id).find((x) => x.id === req.params.attachmentId);
  if (s?.mime !== 'application/pdf') throw new HttpError(404, 'Source not found');
  res.set({ 'Content-Type': s.mime, 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff' });
  res.sendFile(path.join(UPLOAD_DIR, s.id));
});

// What summaries of the ticked sources that need them would cost.
const toSummarise = (notebookId: string) => readable(notebookId).filter((s) => !ocrBusy(s.id)); // a scan being read has no text yet
notebooks.get('/:id/summaries/estimate', async (req, res) => {
  res.json(await estimateSummaries(toSummarise(getNotebook(req.params.id).id)));
});

// Starts making them, in the background, with the model picked in the top bar (Auto cannot pick for this); the page shows
// the progress on each source. sources: the ids to do, none = the ticked ones that need it.
notebooks.post('/:id/summaries', async (req, res) => {
  const { providerId, model, sources } = z.object({ providerId: z.string(), model: z.string().min(1), sources: z.array(z.string().min(1)).max(MAX_SOURCES).optional() }).parse(req.body);
  const n = getNotebook(req.params.id);
  if (model === AUTO) throw new HttpError(400, 'Pick a model in the top bar: Auto cannot choose one for summaries.');
  const provider = getProvider(providerId);
  assertMayUse(provider);
  checkPaidRequest(provider, { kind: 'summary', isExplicit: true, peekBypass: true });
  const chosen = sources ? notebookSources(n.id).filter((s) => sources.includes(s.id)) : toSummarise(n.id);
  if (sources && chosen.length !== new Set(sources).size) throw new HttpError(400, 'Source not found');
  if (!(await queueSummaries(chosen, provider, model))) throw new HttpError(400, 'No source needs summaries: they are small enough to be read whole, or already summarised.');
  res.json(view(n.id));
});

// The summaries of a source that are ready, for viewing: the one of the whole source and those of its sections in order.
notebooks.get('/:id/sources/:attachmentId/summaries', (req, res) => {
  const s = notebookSources(getNotebook(req.params.id).id).find((x) => x.id === req.params.attachmentId);
  if (!s) throw new HttpError(404, 'Source not found');
  const rows = s.text === null ? null : freshSummaries(s.id, s.text.length);
  if (!rows) throw new HttpError(404, 'No summaries are ready for this source');
  const pick = ({ idx, start, end, page_from, page_to, text }: (typeof rows)[number]) => ({ idx, start, end, page_from, page_to, text });
  res.json({ name: s.name, document: pick(rows.at(-1)!), sections: rows.filter((r) => r.level === 0).map(pick) });
});

// Studio outputs, newest first; one being made shows status 'running' (the page polls until it is done).
notebooks.get('/:id/studio', (req, res) => {
  res.json(studioOutputs(getNotebook(req.params.id).id));
});

// Starts making one from the ticked sources with the model picked in the top bar (Auto cannot pick for this).
notebooks.post('/:id/studio', (req, res) => {
  const { kind, providerId, model, options, conversationId } = z
    .object({ kind: z.string(), providerId: z.string(), model: z.string().min(1), options: StudioOptions.optional(), conversationId: z.string().min(1).optional() })
    .parse(req.body);
  const n = getNotebook(req.params.id);
  if (!KINDS[kind]) throw new HttpError(400, `Unknown kind "${kind}"`);
  if (model === AUTO) throw new HttpError(400, 'Pick a model in the top bar: Auto cannot choose one for Studio.');
  const provider = getProvider(providerId);
  assertMayUse(provider);
  checkPaidRequest(provider, { kind: 'studio', conversationId, isExplicit: true, peekBypass: true });
  // the chat it is made in (its tokens are counted there); it must be one of this notebook's
  if (conversationId && !get('SELECT 1 FROM conversations WHERE id = ? AND notebook_id = ?', conversationId, n.id)) throw new HttpError(400, 'That chat is not in this notebook');
  startStudio(n.id, kind, provider, model, options, conversationId);
  res.json(studioOutputs(n.id));
});

// A compare table (chat/compare.ts): its own start, as it takes columns rather than the Studio dialog's choices.
const Who = z.object({ providerId: z.string(), model: z.string().min(1), conversationId: z.string().min(1).optional() });
function whoFor(notebookId: string, b: z.infer<typeof Who>) {
  if (b.model === AUTO) throw new HttpError(400, 'Pick a model in the top bar: Auto cannot choose one for Studio.');
  const provider = getProvider(b.providerId);
  assertMayUse(provider);
  checkPaidRequest(provider, { kind: 'studio', conversationId: b.conversationId, isExplicit: true, peekBypass: true });
  if (b.conversationId && !get('SELECT 1 FROM conversations WHERE id = ? AND notebook_id = ?', b.conversationId, notebookId)) throw new HttpError(400, 'That chat is not in this notebook');
  return provider;
}
notebooks.post('/:id/studio/compare', (req, res) => {
  const b = Who.and(CompareStart).parse(req.body);
  const n = getNotebook(req.params.id);
  startCompare(n.id, whoFor(n.id, b), b.model, b, b.conversationId);
  res.json(studioOutputs(n.id));
});

// Columns to start a compare table from, suggested by the model; answered once written.
notebooks.post('/:id/studio/columns', async (req, res) => {
  const b = Who.extend({ question: z.string().trim().max(2000).default(''), sources: z.array(z.string().min(1)).max(500).optional() }).parse(req.body);
  const n = getNotebook(req.params.id);
  const provider = whoFor(n.id, b);
  const ac = new AbortController();
  res.on('close', () => !res.writableEnded && ac.abort());
  res.json({ columns: await suggestColumns(n.id, provider, b.model, b.question, b.sources, ac.signal) });
});

// "Check citations" under an answer of this notebook's chat (chat/cite-check.ts): answered once checked, and kept.
notebooks.post('/:id/messages/:messageId/check-cites', async (req, res) => {
  const b = Who.parse(req.body);
  const n = getNotebook(req.params.id);
  const provider = whoFor(n.id, b);
  const ac = new AbortController();
  res.on('close', () => !res.writableEnded && ac.abort());
  res.json(await checkCitations(n.id, req.params.messageId, provider, b.model, ac.signal));
});

// Research questions for the research report dialog, suggested by the model from the picked sources.
notebooks.post('/:id/studio/questions', async (req, res) => {
  const b = Who.extend({ sources: z.array(z.string().min(1)).max(500).optional() }).parse(req.body);
  const n = getNotebook(req.params.id);
  const provider = whoFor(n.id, b);
  const ac = new AbortController();
  res.on('close', () => !res.writableEnded && ac.abort());
  res.json({ questions: await suggestQuestions(n.id, provider, b.model, b.sources, ac.signal) });
});

// A compare table's Run all, one row again, its columns changed, or sources added: read in the background.
notebooks.post('/:id/studio/:outputId/compare', (req, res) => {
  const b = CompareAction.parse(req.body);
  const n = getNotebook(req.params.id);
  if (!studioOutputs(n.id).some((x) => x.id === req.params.outputId)) throw new HttpError(404, 'Not found');
  compareAction(req.params.outputId, b);
  res.json(studioOutputs(n.id));
});

// One column's answers sorted into agree / differ / scope / single groups; answered once saved.
notebooks.post('/:id/studio/:outputId/reconcile', async (req, res) => {
  const { column } = z.object({ column: z.string().min(1).max(100) }).parse(req.body);
  const n = getNotebook(req.params.id);
  if (!studioOutputs(n.id).some((x) => x.id === req.params.outputId)) throw new HttpError(404, 'Not found');
  const ac = new AbortController();
  res.on('close', () => !res.writableEnded && ac.abort());
  await reconcileColumn(req.params.outputId, column, ac.signal);
  res.json(studioOutputs(n.id));
});

// A research report (chat/research.ts): an outline suggested from the question, then the report from the outline as edited.
notebooks.post('/:id/studio/outline', async (req, res) => {
  const b = Who.and(OutlineAsk).parse(req.body);
  const n = getNotebook(req.params.id);
  const provider = whoFor(n.id, b);
  const ac = new AbortController();
  res.on('close', () => !res.writableEnded && ac.abort());
  res.json({ sections: await suggestOutline(n.id, provider, b.model, b, ac.signal) });
});
notebooks.post('/:id/studio/research', (req, res) => {
  const b = Who.and(ResearchStart).parse(req.body);
  const n = getNotebook(req.params.id);
  startResearch(n.id, whoFor(n.id, b), b.model, b, b.conversationId);
  res.json(studioOutputs(n.id));
});

// A compare table saved as a note, not ticked.
notebooks.post('/:id/studio/:outputId/note', (req, res) => {
  const n = getNotebook(req.params.id);
  if (!studioOutputs(n.id).some((x) => x.id === req.params.outputId)) throw new HttpError(404, 'Not found');
  const { id } = compareNote(req.params.outputId);
  res.json({ ...view(n.id), noteId: id });
});

// A finished slide deck, for its downloads and previews. Its content cannot be edited, so what is served for an output id
// never changes (the previews are cached as such).
function deckOf(notebookId: string, outputId: string) {
  const o = studioOutputs(getNotebook(notebookId).id).find((x) => x.id === outputId);
  // a video's slides show once made, also while (or after failing) to read them aloud
  if (!((o?.kind === 'slides' && o.status === 'done') || o?.kind === 'video') || !o.content?.slides) throw new HttpError(404, 'Slides not found');
  const deck = o.content as unknown as Deck;
  // its drawn pictures, for the .pptx and the slide images
  const picture: Pictures = (i, k) => {
    const ext = k ? deck.slides[i]?.more?.[k - 1] : deck.slides[i]?.picture;
    const file = ext && /^(png|jpeg|webp)$/.test(ext) && path.join(picturesDir(o.id), `${pictureName(i, k)}.${ext}`);
    return file && existsSync(file) ? readFileSync(file) : null;
  };
  return { title: o.title, deck, picture };
}

notebooks.get('/:id/studio/:outputId/slides.pptx', async (req, res) => {
  const { title, deck, picture } = deckOf(req.params.id, req.params.outputId);
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'Content-Disposition': attachment(fileName(title, 'pptx')),
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(await deckPptx(deck, picture));
});

// Slide n as an image; 1 is the title slide.
notebooks.get('/:id/studio/:outputId/slides/:n.png', async (req, res) => {
  const { deck, picture } = deckOf(req.params.id, req.params.outputId);
  const slide = layoutDeck(deck, picture)[Number(req.params.n) - 1];
  if (!slide) throw new HttpError(404, 'Slide not found');
  res.set({ 'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-cache' });
  res.send(await slidePng(slide));
});

// Renames an output, records the Studio item made from a research report section's suggestion, saves the cards of a deck of flashcards as edited in the app (added, changed, deleted), or gives a
// slide deck or an infographic another style / aspect ratio (drawn anew in the app; a video's frames are already filmed, so not one).
notebooks.patch('/:id/studio/:outputId', (req, res) => {
  const b = z.object({ title: Name, cards: z.array(EditedCard).min(1).max(200), style: z.string(), aspect: z.enum(POSTER_ASPECTS), made: z.object({ section: z.string().min(1), item: z.string().min(1) }) }).partial().parse(req.body);
  const n = getNotebook(req.params.id);
  if (b.made) setMade(n.id, req.params.outputId, b.made.section, b.made.item);
  const o = studioOutputs(n.id).find((x) => x.id === req.params.outputId);
  if (!o) throw new HttpError(404, 'Not found');
  if (b.cards && !o.content?.cards) throw new HttpError(400, 'Only a deck of flashcards has cards');
  const styles: readonly string[] | undefined = o.kind === 'slides' ? LOOKS : o.kind === 'infographic' ? POSTER_STYLES : undefined;
  if ((b.style || b.aspect) && !o.content) throw new HttpError(400, 'Not made yet');
  if (b.style && !styles?.includes(b.style)) throw new HttpError(400, styles ? 'No such style' : 'Only a slide deck or an infographic changes style');
  if (b.aspect && o.kind !== 'infographic') throw new HttpError(400, 'Only an infographic changes aspect ratio');
  const now = Date.now();
  if (b.title) run('UPDATE studio_outputs SET title = ?, updated_at = ? WHERE id = ?', b.title, now, o.id);
  if (b.cards) run('UPDATE studio_outputs SET content = ?, updated_at = ? WHERE id = ?', JSON.stringify({ ...o.content, cards: b.cards }), now, o.id);
  if (b.style || b.aspect) {
    run(
      'UPDATE studio_outputs SET content = ?, updated_at = ? WHERE id = ?',
      JSON.stringify({ ...o.content, ...(b.style && { style: b.style }), ...(b.aspect && { aspect: b.aspect }) }),
      now,
      o.id,
    );
  }
  res.json(studioOutputs(n.id));
});

// A finished podcast, for its sound.
function podcastOf(notebookId: string, outputId: string) {
  const o = studioOutputs(getNotebook(notebookId).id).find((x) => x.id === outputId);
  const p = o?.content as unknown as Podcast | null;
  if (o?.kind !== 'podcast' || !p?.audio) throw new HttpError(404, 'Podcast sound not found');
  return { title: o.title, p, clip: (i: number) => path.join(audioDir(o.id), `${i}.${p.audio}`) };
}
const SOUND = { mp3: 'audio/mpeg', wav: 'audio/wav' } as const;

// One line's clip, which the player plays in turn.
notebooks.get('/:id/studio/:outputId/audio/:n', (req, res) => {
  const { p, clip } = podcastOf(req.params.id, req.params.outputId);
  const i = Number(req.params.n);
  if (!Number.isInteger(i) || !p.lines[i] || !existsSync(clip(i))) throw new HttpError(404, 'No such line');
  res.set({ 'Content-Type': SOUND[p.audio!], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-cache' });
  res.sendFile(clip(i));
});

// The whole podcast as one file to download.
notebooks.get('/:id/studio/:outputId/audio', (req, res) => {
  const { title, p, clip } = podcastOf(req.params.id, req.params.outputId);
  const parts = p.lines.map((_, i) => clip(i)).filter(existsSync).map((f) => readFileSync(f));
  if (!parts.length) throw new HttpError(404, 'Podcast sound not found');
  res.set({ 'Content-Type': SOUND[p.audio!], 'Content-Disposition': attachment(fileName(title, p.audio!)), 'X-Content-Type-Options': 'nosniff' });
  res.send(Buffer.from(joinSounds(parts, SOUND[p.audio!])));
});

// A video's narration of slide n (0 is the cover).
notebooks.get('/:id/studio/:outputId/narration/:n', (req, res) => {
  const o = studioOutputs(getNotebook(req.params.id).id).find((x) => x.id === req.params.outputId);
  const v = o?.content as unknown as Video | null;
  const i = Number(req.params.n);
  const file = o && v?.audio && path.join(audioDir(o.id), `${i}.${v.audio}`);
  if (o?.kind !== 'video' || !file || !Number.isInteger(i) || v?.narration?.[i] === undefined || !existsSync(file)) throw new HttpError(404, 'No such clip');
  res.set({ 'Content-Type': SOUND[v.audio!], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-cache' });
  res.sendFile(file);
});

// The picture drawn for slide n of a deck (0 is the first slide after the cover); n-k: item k's of a pictures slide.
notebooks.get('/:id/studio/:outputId/picture/:n', (req, res) => {
  const o = studioOutputs(getNotebook(req.params.id).id).find((x) => x.id === req.params.outputId);
  const [n, k] = (/^(\d+)(?:-([1-3]))?$/.exec(req.params.n) ?? []).slice(1).map(Number);
  const s = (o?.content as unknown as Deck | null)?.slides?.[n];
  const ext = k ? s?.more?.[k - 1] : s?.picture;
  const file = o && ext && /^(png|jpeg|webp)$/.test(ext) && path.join(picturesDir(o.id), `${pictureName(n, k)}.${ext}`);
  if (!file || !existsSync(file)) throw new HttpError(404, 'No such picture');
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' });
  res.sendFile(file);
});

// A video as one MP4, made once and kept with its narration (so reading it aloud again drops it): the browser sends a
// JPEG of each slide (it alone draws them as shown), ffmpeg adds the narration.
const frames = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 200 } });
const videoOutputOf = (notebookId: string, outputId: string) => {
  if (!isSafeId(outputId)) throw new HttpError(400, 'Invalid output id');
  const o = studioOutputs(getNotebook(notebookId).id).find((x) => x.id === outputId);
  const v = o?.content as unknown as Video | null;
  if (o?.kind !== 'video' || !v?.audio || !v.narration?.length) throw new HttpError(404, 'No video read aloud here');
  return { o, v };
};
notebooks.post(
  '/:id/studio/:outputId/video.mp4',
  (req, _res, next) => {
    videoOutputOf(String(req.params.id), String(req.params.outputId));
    next();
  },
  frames.array('frames'),
  async (req, res) => {
    const { o, v } = videoOutputOf(String(req.params.id), String(req.params.outputId));
    const pics = ((req.files ?? []) as Express.Multer.File[]).map((f) => f.buffer);
    if (pics.length !== v.narration!.length) throw new HttpError(400, `Send one picture for each of the ${v.narration!.length} slides`);
    if (pics.some((b) => b[0] !== 0xff || b[1] !== 0xd8)) throw new HttpError(400, 'The slides must be JPEG pictures');
    await saveVideo(o.id, v, pics);
    res.status(204).end();
  },
);

// The video's MP4 once made (404 before): played in place (sendFile answers range requests, so it seeks), or ?download.
notebooks.get('/:id/studio/:outputId/video.mp4', (req, res) => {
  const o = studioOutputs(getNotebook(req.params.id).id).find((x) => x.id === req.params.outputId);
  const file = o?.kind === 'video' && path.join(audioDir(o.id), 'video.mp4');
  if (!o || !file || !existsSync(file)) throw new HttpError(404, 'The video is not made yet');
  res.set({ 'Content-Type': 'video/mp4', 'X-Content-Type-Options': 'nosniff', ...('download' in req.query && { 'Content-Disposition': attachment(fileName(o.title, 'mp4')) }) });
  res.sendFile(file);
});

// Makes a failed output again, in its place, with the same model and choices.
// Slides or a video waiting for review, made from the Markdown as the person left it (chat/studio.ts continueStudio).
notebooks.post('/:id/studio/:outputId/continue', (req, res) => {
  const n = getNotebook(req.params.id);
  if (!studioOutputs(n.id).some((x) => x.id === req.params.outputId)) throw new HttpError(404, 'Not found');
  continueStudio(req.params.outputId, z.object({ title: z.string(), markdown: z.string() }).parse(req.body));
  res.json(studioOutputs(n.id));
});

notebooks.post('/:id/studio/:outputId/retry', (req, res) => {
  const n = getNotebook(req.params.id);
  if (!studioOutputs(n.id).some((x) => x.id === req.params.outputId)) throw new HttpError(404, 'Not found');
  if (get("SELECT 1 FROM studio_outputs WHERE id = ? AND kind = 'research'", req.params.outputId)) retryResearch(req.params.outputId);
  else retryStudio(req.params.outputId);
  res.json(studioOutputs(n.id));
});

// Writes one slide of a finished deck/video or an infographic again as asked (index: 0 is the first slide after the cover),
// or puts back what the last revise replaced (undo); answered once it is saved.
notebooks.post('/:id/studio/:outputId/revise', async (req, res) => {
  const b = z
    .union([
      z.object({ undo: z.literal(true) }),
      z.object({ slide: z.number().int().min(0), instruction: z.string().trim().min(1).max(1000) }),
      z.object({ instruction: z.string().trim().min(1).max(1000) }),
    ])
    .parse(req.body);
  const n = getNotebook(req.params.id);
  if (!studioOutputs(n.id).some((x) => x.id === req.params.outputId)) throw new HttpError(404, 'Not found');
  if ('undo' in b) undoRevise(req.params.outputId);
  else {
    const ac = new AbortController();
    res.on('close', () => !res.writableEnded && ac.abort()); // the app closed or went away: the model stops
    if ('slide' in b) await reviseSlide(req.params.outputId, b.slide, b.instruction, ac.signal);
    else await reviseInfographic(req.params.outputId, b.instruction, ac.signal);
  }
  res.json(studioOutputs(n.id));
});

// Reads a podcast's script aloud again (after a failure, or with other voices).
notebooks.post('/:id/studio/:outputId/record', (req, res) => {
  const { voices } = z.object({ voices: z.array(z.string().trim().max(100)).max(4).optional() }).parse(req.body ?? {});
  const n = getNotebook(req.params.id);
  if (!studioOutputs(n.id).some((x) => x.id === req.params.outputId)) throw new HttpError(404, 'Not found');
  recordAgain(req.params.outputId, voices);
  res.json(studioOutputs(n.id));
});

// Deletes an output; one still being made is stopped.
notebooks.delete('/:id/studio/:outputId', (req, res) => {
  const n = getNotebook(req.params.id);
  if (!isSafeId(req.params.outputId)) throw new HttpError(400, 'Invalid output id');
  const existing = get<{ id: string }>('SELECT id FROM studio_outputs WHERE id = ? AND notebook_id = ?', req.params.outputId, n.id);
  if (existing) {
    stopStudio(existing.id);
    run('DELETE FROM studio_outputs WHERE id = ? AND notebook_id = ?', existing.id, n.id);
    dropAudio(existing.id);
    dropPictures(existing.id);
  }
  res.json(studioOutputs(n.id));
});

// Deletes the notebook and every chat in it (the UI asks first). Files still used elsewhere stay.
notebooks.delete('/:id', (req, res) => {
  const n = getNotebook(req.params.id);
  dropWebResearch(n.id);
  for (const s of notebookSources(n.id)) stopVisionOcr(s.id);
  for (const o of studioOutputs(n.id)) stopStudio(o.id), dropAudio(o.id), dropPictures(o.id);
  for (const { id } of all<{ id: string }>('SELECT id FROM conversations WHERE notebook_id = ?', n.id)) activeJob(id)?.ac.abort();
  const msgs = all<{ attachments_json: string; steps_json: string | null; content: string }>('SELECT m.attachments_json, m.steps_json, m.content FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.notebook_id = ?', n.id);
  const files = [
    ...notebookSources(n.id).map((s) => s.id),
    ...attachmentIdsOf(msgs),
    ...shotIdsOf(msgs),
    ...contentUploadIdsOf(msgs),
  ];
  tx(() => {
    run('DELETE FROM conversations WHERE notebook_id = ? AND agent_dir IS NULL', n.id);
    run('UPDATE conversations SET notebook_id = NULL WHERE notebook_id = ?', n.id); // an agent run that read it stays, without it
    run('DELETE FROM notebooks WHERE id = ?', n.id);
  });
  dropUnusedAttachments(files);
  flushDeleted();
  res.json({ ok: true });
});
