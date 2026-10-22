import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { all, db, get, run, UPLOAD_DIR, type AttachmentRow, type NotebookRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { activeJob } from '../core/jobs.ts';
import { estTokens } from '../chat/context.ts';
import { MAX_SOURCES, getNotebook, notebookSources } from '../chat/notebooks.ts';
import { assertMayUse } from '../chat/privacy.ts';
import { KINDS, startStudio, stopStudio, studioOutputs } from '../chat/studio.ts';
import { AUTO } from '../models/auto.ts';
import { getProvider } from '../models/providers.ts';
import { attachmentIdsOf, dropUnusedAttachments, flushDeleted } from '../chat/store.ts';

export const notebooks = Router();

// The notebook page: the notebook and its sources.
function view(id: string) {
  const notebook = getNotebook(id);
  const sources = notebookSources(id).map((s) => ({ id: s.id, name: s.name, mime: s.mime, size: s.size, selected: !!s.selected, tokens: Math.round(estTokens(s.text ?? '')) }));
  return { notebook, sources };
}
const touch = (id: string) => run('UPDATE notebooks SET updated_at = ? WHERE id = ?', Date.now(), id);
const Name = z.string().trim().min(1).max(100);

// active_at: the latest change to the notebook or any of its chats.
notebooks.get('/', (_req, res) => {
  res.json(
    all<NotebookRow & { sources: number; chats: number; active_at: number }>(
      `SELECT n.*, (SELECT count(*) FROM notebook_sources s WHERE s.notebook_id = n.id) AS sources,
         (SELECT count(*) FROM conversations c WHERE c.notebook_id = n.id) AS chats,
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

notebooks.patch('/:id', (req, res) => {
  const { name } = z.object({ name: Name }).parse(req.body);
  run('UPDATE notebooks SET name = ?, updated_at = ? WHERE id = ?', name, Date.now(), getNotebook(req.params.id).id);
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
  touch(n.id);
  res.json(view(n.id));
});

// Selects a source for the chats, or leaves it out.
notebooks.patch('/:id/sources/:attachmentId', (req, res) => {
  const { selected } = z.object({ selected: z.boolean() }).parse(req.body);
  const n = getNotebook(req.params.id);
  if (!run('UPDATE notebook_sources SET selected = ? WHERE notebook_id = ? AND attachment_id = ?', +selected, n.id, req.params.attachmentId).changes) throw new HttpError(404, 'Source not found');
  res.json(view(n.id));
});

// Removes a source; its file goes too unless a chat, a project or another notebook still uses it.
notebooks.delete('/:id/sources/:attachmentId', (req, res) => {
  const n = getNotebook(req.params.id);
  run('DELETE FROM notebook_sources WHERE notebook_id = ? AND attachment_id = ?', n.id, req.params.attachmentId);
  dropUnusedAttachments([req.params.attachmentId]);
  touch(n.id);
  res.json(view(n.id));
});

// The text the AI reads from a source, for viewing it in the app.
notebooks.get('/:id/sources/:attachmentId/text', (req, res) => {
  const s = notebookSources(getNotebook(req.params.id).id).find((x) => x.id === req.params.attachmentId);
  if (!s) throw new HttpError(404, 'Source not found');
  res.json({ name: s.name, text: s.text });
});

// A PDF source itself, shown by the browser (a citation opens it at its page with #page=N). Other files are not served:
// their text above is what the AI read.
notebooks.get('/:id/sources/:attachmentId/file', (req, res) => {
  const s = notebookSources(getNotebook(req.params.id).id).find((x) => x.id === req.params.attachmentId);
  if (s?.mime !== 'application/pdf') throw new HttpError(404, 'Source not found');
  res.set({ 'Content-Type': s.mime, 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff' });
  res.sendFile(path.join(UPLOAD_DIR, s.id));
});

// Studio outputs, newest first; one being made shows status 'running' (the page polls until it is done).
notebooks.get('/:id/studio', (req, res) => {
  res.json(studioOutputs(getNotebook(req.params.id).id));
});

// Starts making one from the ticked sources with the model picked in the top bar (Auto cannot pick for this).
notebooks.post('/:id/studio', (req, res) => {
  const { kind, providerId, model } = z.object({ kind: z.string(), providerId: z.string(), model: z.string().min(1) }).parse(req.body);
  const n = getNotebook(req.params.id);
  if (!KINDS[kind]) throw new HttpError(400, `Unknown kind "${kind}"`);
  if (model === AUTO) throw new HttpError(400, 'Pick a model in the top bar: Auto cannot choose one for Studio.');
  const provider = getProvider(providerId);
  assertMayUse(provider);
  startStudio(n.id, kind, provider, model);
  res.json(studioOutputs(n.id));
});

// Deletes an output; one still being made is stopped.
notebooks.delete('/:id/studio/:outputId', (req, res) => {
  const n = getNotebook(req.params.id);
  stopStudio(req.params.outputId);
  run('DELETE FROM studio_outputs WHERE id = ? AND notebook_id = ?', req.params.outputId, n.id);
  res.json(studioOutputs(n.id));
});

// Deletes the notebook and every chat in it (the UI asks first). Files still used elsewhere stay.
notebooks.delete('/:id', (req, res) => {
  const n = getNotebook(req.params.id);
  for (const o of studioOutputs(n.id)) stopStudio(o.id);
  for (const { id } of all<{ id: string }>('SELECT id FROM conversations WHERE notebook_id = ?', n.id)) activeJob(id)?.ac.abort();
  const files = [
    ...notebookSources(n.id).map((s) => s.id),
    ...attachmentIdsOf(all('SELECT m.attachments_json FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.notebook_id = ?', n.id)),
  ];
  db.exec('BEGIN');
  try {
    run('DELETE FROM conversations WHERE notebook_id = ?', n.id);
    run('DELETE FROM notebooks WHERE id = ?', n.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  dropUnusedAttachments(files);
  flushDeleted();
  res.json({ ok: true });
});
