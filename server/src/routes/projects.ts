import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import path from 'node:path';
import { all, db, get, run, UPLOAD_DIR, type AttachmentRow, type ProjectRow, type ProviderRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { activeJob } from '../core/jobs.ts';
import { estTokens } from '../chat/context.ts';
import { markdownDeck } from '../chat/office.ts';
import { layoutDeck, slidePng } from '../chat/slides.ts';
import { OFFICE_MIME } from '../core/documents.ts';
import { Helpers, projectHelpers } from '../chat/helpers.ts';
import { MAX_BYTES, MAX_FILES, getProject, projectFiles, projectFolders } from '../chat/projects.ts';
import { attachmentIdsOf, dropUnusedAttachments, flushDeleted } from '../chat/store.ts';

export const projects = Router();

// The project page: its settings, files and how much of the prompt they take.
function view(id: string) {
  const project = getProject(id);
  const files = projectFiles(id).map((f) => ({ id: f.id, name: f.name, path: f.path, mime: f.mime, size: f.size, ai: !!f.ai, tokens: Math.round(estTokens(f.text ?? '')) }));
  // what may be sent whole: the files the AI created are only listed
  const tokens = Math.round(estTokens(project.description) + estTokens(project.instructions)) + files.reduce((n, f) => n + (f.ai ? 0 : f.tokens), 0);
  return { project, files, folders: projectFolders(id), helpers: projectHelpers(project), tokens };
}

// active_at: the latest change to the project or any of its chats ("Recent activity").
projects.get('/', (_req, res) => {
  res.json(
    all<ProjectRow & { chats: number; active_at: number }>(
      `SELECT p.*, (SELECT count(*) FROM conversations c WHERE c.project_id = p.id) AS chats,
         max(p.updated_at, coalesce((SELECT max(c.updated_at) FROM conversations c WHERE c.project_id = p.id), 0)) AS active_at
       FROM projects p ORDER BY active_at DESC`,
    ),
  );
});

projects.post('/', (req, res) => {
  const { name, description } = z.object({ name: z.string().trim().min(1).max(100), description: z.string().trim().max(2000).default('') }).parse(req.body);
  const id = randomUUID();
  const now = Date.now();
  run('INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', id, name, description, now, now);
  res.json(view(id));
});

projects.get('/:id', (req, res) => {
  res.json(view(req.params.id));
});

projects.patch('/:id', (req, res) => {
  const b = z
    .object({ name: z.string().trim().min(1).max(100), icon: z.string().trim().max(16), description: z.string().trim().max(2000), instructions: z.string().max(20_000), localOnly: z.boolean(), helpers: Helpers })
    .partial()
    .parse(req.body);
  const p = getProject(req.params.id);
  const localOnly = b.localOnly ?? !!p.local_only;
  // Helpers a chat could not use anyway are refused here; one that turns unusable later (provider deleted, Local only
  // switched on) is just left out of the chats until it works again.
  for (const h of b.helpers ?? []) {
    const provider = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', h.providerId);
    if (!provider) throw new HttpError(400, `Helper "${h.name}": its provider no longer exists`);
    if (localOnly && provider.location === 'cloud') throw new HttpError(400, `Helper "${h.name}": this project is local only and ${provider.name} is a cloud provider`);
  }
  run(
    'UPDATE projects SET name = ?, icon = ?, description = ?, instructions = ?, local_only = ?, helpers_json = ?, updated_at = ? WHERE id = ?',
    b.name ?? p.name, b.icon ?? p.icon, b.description ?? p.description, b.instructions ?? p.instructions, +localOnly, b.helpers ? JSON.stringify(b.helpers) : p.helpers_json, Date.now(), p.id,
  );
  res.json(view(p.id));
});

// "src\\a.ts", "/src/a.ts" -> "src/a.ts"; '' for a loose file (it goes by its name).
const FilePath = z
  .string()
  .max(500)
  .default('')
  .transform((s) => s.replaceAll('\\', '/').replace(/^\/+/, ''))
  .refine((s) => !s.split('/').some((part) => part === '..' || part === '.'), 'Invalid file path');

// Adds already-uploaded files (POST /api/uploads), loose or from a folder (with their path in it). A file at a path
// the project already has replaces the old one, so uploading a folder again updates it.
projects.post('/:id/files', (req, res) => {
  const { files } = z.object({ files: z.array(z.object({ id: z.string(), path: FilePath })).min(1).max(MAX_FILES) }).parse(req.body);
  const p = getProject(req.params.id);
  const have = projectFiles(p.id);
  const rows = files.map(({ id, path }) => {
    const a = get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', id);
    if (!a) throw new HttpError(400, 'File not found');
    return { a, path: path === a.name ? '' : path };
  });
  const incoming = new Set(rows.map((r) => r.path || r.a.name));
  const replaced = have.filter((f) => incoming.has(f.path) && !rows.some((r) => r.a.id === f.id));
  const kept = have.filter((f) => !replaced.includes(f));
  const count = kept.length + rows.filter((r) => !kept.some((f) => f.id === r.a.id)).length;
  const bytes = kept.reduce((n, f) => n + f.size, 0) + rows.reduce((n, r) => n + (kept.some((f) => f.id === r.a.id) ? 0 : r.a.size), 0);
  if (count > MAX_FILES) throw new HttpError(400, `A project holds up to ${MAX_FILES} files`);
  if (bytes > MAX_BYTES) throw new HttpError(400, `A project holds up to ${MAX_BYTES / 1024 / 1024} MB of files`);
  const now = Date.now();
  db.exec('BEGIN');
  try {
    for (const f of replaced) run('DELETE FROM project_files WHERE project_id = ? AND attachment_id = ?', p.id, f.id);
    for (const r of rows) run('INSERT OR REPLACE INTO project_files (project_id, attachment_id, added_at, path) VALUES (?, ?, ?, ?)', p.id, r.a.id, now, r.path);
    run('UPDATE projects SET updated_at = ? WHERE id = ?', now, p.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  dropUnusedAttachments(replaced.map((f) => f.id));
  res.json(view(p.id));
});

projects.delete('/:id/files/:attachmentId', (req, res) => {
  const p = getProject(req.params.id);
  run('DELETE FROM project_files WHERE project_id = ? AND attachment_id = ?', p.id, req.params.attachmentId);
  dropUnusedAttachments([req.params.attachmentId]);
  res.json(view(p.id));
});

const projectFile = (projectId: string, attachmentId: string) => {
  const f = projectFiles(getProject(projectId).id).find((x) => x.id === attachmentId);
  if (!f) throw new HttpError(404, 'File not found');
  return f;
};

// The deck of a .pptx the AI created. An uploaded .pptx's text is extracted text, not our Markdown, so it has none.
const deckOf = (f: ReturnType<typeof projectFile>) => (f.ai && f.text && f.mime === OFFICE_MIME.pptx ? markdownDeck(f.text) : undefined);

// The text of a file, for viewing it in the app (PDF and Office files: the text the AI reads; deck: the slides of an AI .pptx).
projects.get('/:id/files/:attachmentId/text', (req, res) => {
  const f = projectFile(req.params.id, req.params.attachmentId);
  res.json({ path: f.path, text: f.text, deck: deckOf(f) });
});

// Slide n of an AI .pptx as an image; 1 is the title slide. A file never changes in place (edits are copies), so the image is cached for good.
projects.get('/:id/files/:attachmentId/slides/:n.png', (req, res) => {
  const deck = deckOf(projectFile(req.params.id, req.params.attachmentId));
  const slide = deck && layoutDeck(deck)[Number(req.params.n) - 1];
  if (!slide) throw new HttpError(404, 'Slide not found');
  res.set({ 'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable' });
  res.send(slidePng(slide));
});

// Always a download, never shown by the browser: a created .html file must not run inside this app.
projects.get('/:id/files/:attachmentId/download', (req, res) => {
  const f = projectFile(req.params.id, req.params.attachmentId);
  res.attachment(f.path.slice(f.path.lastIndexOf('/') + 1)); // its name in the project (it may have been renamed)
  res.set({ 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
  res.sendFile(path.join(UPLOAD_DIR, f.id));
});

// A file the AI created becomes one of the project's sources (sent whole like the others).
projects.post('/:id/files/:attachmentId/to-source', (req, res) => {
  const f = projectFile(req.params.id, req.params.attachmentId);
  run('UPDATE project_files SET ai = 0 WHERE project_id = ? AND attachment_id = ?', req.params.id, f.id);
  res.json(view(req.params.id));
});

// A path the user typed for a file or folder: "docs/" -> "docs"; no empty, "." or ".." parts.
const UserPath = FilePath.transform((s) => s.replace(/\/+$/, '').trim()).refine((s) => s !== '' && !s.split('/').some((part) => !part.trim()), 'Enter a name');

const inFolder = (folder: string) => (p: string) => p === folder || p.startsWith(`${folder}/`);

// Whether a file or folder already uses `p` (Windows ignores case, so neither does this).
function taken(projectId: string, p: string) {
  const low = p.toLowerCase();
  const under = inFolder(low);
  return projectFiles(projectId).some((f) => under(f.path.toLowerCase())) || projectFolders(projectId).some((d) => d.toLowerCase() === low);
}

const touch = (projectId: string) => run('UPDATE projects SET updated_at = ? WHERE id = ?', Date.now(), projectId);

// Renames or moves a file (a path with folders moves it there). Its contents never change.
projects.patch('/:id/files/:attachmentId', (req, res) => {
  const { path: to } = z.object({ path: UserPath }).parse(req.body);
  const f = projectFile(req.params.id, req.params.attachmentId);
  if (to.toLowerCase() !== f.path.toLowerCase() && taken(req.params.id, to)) throw new HttpError(400, `${to} already exists`);
  run('UPDATE project_files SET path = ? WHERE project_id = ? AND attachment_id = ?', to, req.params.id, f.id);
  touch(req.params.id);
  res.json(view(req.params.id));
});

projects.post('/:id/folders', (req, res) => {
  const { path: folder } = z.object({ path: UserPath }).parse(req.body);
  const p = getProject(req.params.id);
  if (taken(p.id, folder)) throw new HttpError(400, `${folder} already exists`);
  run('INSERT INTO project_folders (project_id, path) VALUES (?, ?)', p.id, folder);
  touch(p.id);
  res.json(view(p.id));
});

// Renames or moves a folder with everything in it.
projects.post('/:id/folders/rename', (req, res) => {
  const { from, to } = z.object({ from: UserPath, to: UserPath }).parse(req.body);
  const p = getProject(req.params.id);
  if (to.toLowerCase().startsWith(`${from.toLowerCase()}/`)) throw new HttpError(400, 'A folder cannot go inside itself');
  if (to.toLowerCase() !== from.toLowerCase() && taken(p.id, to)) throw new HttpError(400, `${to} already exists`);
  const under = inFolder(from);
  const swap = (s: string) => to + s.slice(from.length);
  db.exec('BEGIN');
  try {
    for (const f of projectFiles(p.id).filter((f) => under(f.path)))
      run('UPDATE project_files SET path = ? WHERE project_id = ? AND attachment_id = ?', swap(f.path), p.id, f.id);
    for (const d of projectFolders(p.id).filter(under)) run('UPDATE project_folders SET path = ? WHERE project_id = ? AND path = ?', swap(d), p.id, d);
    touch(p.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.json(view(p.id));
});

// Removes a whole folder: every file in it and the folders below.
projects.post('/:id/files/remove-folder', (req, res) => {
  const { folder } = z.object({ folder: UserPath }).parse(req.body);
  const p = getProject(req.params.id);
  const under = inFolder(folder);
  const ids = projectFiles(p.id).filter((f) => under(f.path)).map((f) => f.id);
  for (const id of ids) run('DELETE FROM project_files WHERE project_id = ? AND attachment_id = ?', p.id, id);
  for (const d of projectFolders(p.id).filter(under)) run('DELETE FROM project_folders WHERE project_id = ? AND path = ?', p.id, d);
  dropUnusedAttachments(ids);
  res.json(view(p.id));
});

// Deletes the project and every chat in it (the UI asks first, naming how many chats go).
projects.delete('/:id', (req, res) => {
  const p = getProject(req.params.id);
  for (const { id } of all<{ id: string }>('SELECT id FROM conversations WHERE project_id = ?', p.id)) activeJob(id)?.ac.abort();
  const files = [
    ...projectFiles(p.id).map((f) => f.id),
    ...attachmentIdsOf(all('SELECT m.attachments_json FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.project_id = ?', p.id)),
  ];
  db.exec('BEGIN');
  try {
    run('DELETE FROM conversations WHERE project_id = ?', p.id);
    run('DELETE FROM projects WHERE id = ?', p.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  dropUnusedAttachments(files);
  flushDeleted();
  res.json({ ok: true });
});
