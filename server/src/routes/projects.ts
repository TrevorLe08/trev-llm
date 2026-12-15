import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import path from 'node:path';
import { all, get, run, tx, UPLOAD_DIR, type AttachmentRow, type ProjectRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { activeJob } from '../core/jobs.ts';
import { estTokens } from '../chat/context.ts';
import { buildFile, markdownDeck, renderFile, renderHtmlDeckExport } from '../chat/office.ts';
import { layoutDeck, slidePng } from '../chat/slides.ts';
import { OFFICE_MIME } from '../core/documents.ts';
import { MAX_BYTES, MAX_FILES, addProjectFile, forgetFiles, fileVersions, getProject, moveFileHistory, newVersion, projectFiles, projectFolders, replaceProjectFile, type ProjectFile } from '../chat/projects.ts';
import { TEMPLATES, type TemplateKind } from '../chat/templates.ts';
import { COMPLETE, RUNS_AS_PAGE, STORE, TOOL_CALLS, compilePage, pageComplete, pageStorage, pageTool } from '../chat/pages.ts';
import { getProvider } from '../models/providers.ts';
import { AUTO } from '../models/auto.ts';
import { assertMayUse } from '../chat/privacy.ts';
import { checkPaidRequest } from '../chat/paid-guard.ts';
import { attachmentIdsOf, contentUploadIdsOf, dropUnusedAttachments, flushDeleted, shotIdsOf } from '../chat/store.ts';
import { stopVisionOcr } from '../rag/ocr-vision.ts';
import { ocrStatusMap } from './uploads.ts';

export const projects = Router();

// The project page: its settings, files and how much of the prompt they take.
function view(id: string) {
  const project = getProject(id);
  const raw = projectFiles(id);
  const jobs = ocrStatusMap(raw.map((f) => f.id));
  const files = raw.map((f) => ({ id: f.id, name: f.name, path: f.path, mime: f.mime, size: f.size, ai: !!f.ai, tokens: Math.round(estTokens(f.text ?? '')), exports: f.ai ? exportsOf(f.path) : [], ...(jobs.get(f.id) && { ocr: jobs.get(f.id) }) }));
  // what may be sent whole: the files the AI created are only listed
  const tokens = Math.round(estTokens(project.description) + estTokens(project.instructions)) + files.reduce((n, f) => n + (f.ai ? 0 : f.tokens), 0);
  return { project, files, folders: projectFolders(id), tokens };
}

// active_at: the latest change to the project or any of its chats ("Recent activity").
projects.get('/', (_req, res) => {
  res.json(
    all<ProjectRow & { chats: number; active_at: number }>(
      `SELECT p.*, (SELECT count(*) FROM conversations c WHERE c.project_id = p.id AND c.agent_dir IS NULL) AS chats,
         max(p.updated_at, coalesce((SELECT max(c.updated_at) FROM conversations c WHERE c.project_id = p.id), 0)) AS active_at
       FROM projects p ORDER BY active_at DESC`,
    ),
  );
});

// A deck being edited (DeckEditor.tsx), read as the .pptx will be: its slides, and where each "## " part's first slide is
// (a long list goes on to more slides). 400 with what is wrong while it does not read.
projects.post('/deck-preview', (req, res) => {
  const { head, parts } = z.object({ head: z.string().max(20_000), parts: z.array(z.string().max(50_000)).max(200) }).parse(req.body);
  try {
    const deck = markdownDeck(head + parts.join(''));
    const counts = parts.map((p) => markdownDeck(`## x\n\n${p}`).slides.length - 1); // after a slide of its own: a part alone may read as none
    res.json({ deck, first: counts.map((_, i) => counts.slice(0, i).reduce((a, b) => a + b, 0)) });
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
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
    .object({ name: z.string().trim().min(1).max(100), icon: z.string().trim().max(16), description: z.string().trim().max(2000), instructions: z.string().max(20_000), localOnly: z.boolean() })
    .partial()
    .parse(req.body);
  const p = getProject(req.params.id);
  const localOnly = b.localOnly ?? !!p.local_only;
  run(
    'UPDATE projects SET name = ?, icon = ?, description = ?, instructions = ?, local_only = ?, updated_at = ? WHERE id = ?',
    b.name ?? p.name, b.icon ?? p.icon, b.description ?? p.description, b.instructions ?? p.instructions, +localOnly, Date.now(), p.id,
  );
  res.json(view(p.id));
});

// "src\\a.ts", "/src/a.ts/" -> "src/a.ts"; '' for a loose file (it goes by its name).
const FilePath = z
  .string()
  .max(500)
  .default('')
  .transform((s) => s.replaceAll('\\', '/').replace(/^\/+|\/+$/g, ''))
  .refine((s) => !s.split('/').some((part) => part === '..' || part === '.' || (s !== '' && !part.trim())), 'Invalid file path');

// Adds already-uploaded files (POST /api/uploads), loose or from a folder (with their path in it). A file at a path
// the project already has replaces the old one, so uploading a folder again updates it.
projects.post('/:id/files', (req, res) => {
  const { files } = z.object({ files: z.array(z.object({ id: z.string(), path: FilePath })).min(1).max(MAX_FILES) }).parse(req.body);
  const p = getProject(req.params.id);
  const have = projectFiles(p.id);
  const rawRows = files.map(({ id, path }) => {
    const a = get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', id);
    if (!a) throw new HttpError(400, 'File not found');
    return { a, path: path === a.name ? '' : path };
  });
  const byPath = new Map<string, (typeof rawRows)[number]>();
  const superseded: string[] = [];
  for (const r of rawRows) {
    const key = (r.path || r.a.name).toLowerCase();
    const prev = byPath.get(key);
    if (prev && prev.a.id !== r.a.id) superseded.push(prev.a.id);
    byPath.set(key, r);
  }
  const rows = [...byPath.values()];
  const incoming = new Set(rows.map((r) => (r.path || r.a.name).toLowerCase())); // Readme.md replaces readme.md, as taken() sees it
  const replaced = have.filter((f) => incoming.has(f.path.toLowerCase()) && !rows.some((r) => r.a.id === f.id));
  const kept = have.filter((f) => !replaced.includes(f));
  const folders = projectFolders(p.id).map((d) => d.toLowerCase());
  const incomingList = [...incoming];
  for (const low of incomingList) {
    const clash =
      kept.find((f) => conflicts(f.path.toLowerCase(), low) && f.path.toLowerCase() !== low)?.path ??
      folders.find((d) => d === low || d.startsWith(`${low}/`)) ??
      incomingList.find((other) => other !== low && conflicts(other, low));
    if (clash) throw new HttpError(400, `${low} conflicts with ${clash}`);
  }
  const count = kept.length + rows.filter((r) => !kept.some((f) => f.id === r.a.id)).length;
  const bytes = kept.reduce((n, f) => n + f.size, 0) + rows.reduce((n, r) => n + (kept.some((f) => f.id === r.a.id) ? 0 : r.a.size), 0);
  if (count > MAX_FILES) throw new HttpError(400, `A Trev holds up to ${MAX_FILES} files`);
  if (bytes > MAX_BYTES) throw new HttpError(400, `A Trev holds up to ${MAX_BYTES / 1024 / 1024} MB of files`);
  const now = Date.now();
  let old: string[] = [];
  tx(() => {
    for (const f of replaced) run('DELETE FROM project_files WHERE project_id = ? AND attachment_id = ?', p.id, f.id);
    old = forgetFiles(p.id, replaced.map((f) => f.path)); // the upload is the user's file now, with no versions
    for (const r of rows) run('INSERT OR REPLACE INTO project_files (project_id, attachment_id, added_at, path) VALUES (?, ?, ?, ?)', p.id, r.a.id, now, r.path);
    run('UPDATE projects SET updated_at = ? WHERE id = ?', now, p.id);
  });
  dropUnusedAttachments([...replaced.map((f) => f.id), ...superseded, ...old]);
  res.json(view(p.id));
});

projects.delete('/:id/files/:attachmentId', (req, res) => {
  const p = getProject(req.params.id);
  stopVisionOcr(req.params.attachmentId);
  const f = projectFiles(p.id).find((x) => x.id === req.params.attachmentId);
  let old: string[] = [];
  tx(() => {
    run('DELETE FROM project_files WHERE project_id = ? AND attachment_id = ?', p.id, req.params.attachmentId);
    if (f) old = forgetFiles(p.id, [f.path]);
  });
  dropUnusedAttachments([req.params.attachmentId, ...old]);
  res.json(view(p.id));
});

// A file of the project as it is now, or one of its earlier versions (shown, downloaded, restored).
const projectFile = (projectId: string, attachmentId: string): ProjectFile => {
  const files = projectFiles(getProject(projectId).id);
  const f = files.find((x) => x.id === attachmentId);
  if (f) return f;
  const v = get<{ path: string }>('SELECT path FROM file_versions WHERE project_id = ? AND attachment_id = ?', projectId, attachmentId);
  const live = v && files.find((x) => x.path.toLowerCase() === v.path.toLowerCase());
  const a = live && get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', attachmentId);
  if (!a) throw new HttpError(404, 'File not found');
  return { ...a, path: live.path, ai: live.ai };
};

// The file at a live file's path, as it is now (it may be an earlier version's id).
const liveFile = (projectId: string, attachmentId: string) => {
  const f = projectFile(projectId, attachmentId);
  return projectFiles(projectId).find((x) => x.path === f.path)!;
};

// Every version of a file the AI created, oldest first; `current` is the one the project holds.
projects.get('/:id/files/:attachmentId/versions', (req, res) => {
  const f = liveFile(req.params.id, req.params.attachmentId);
  const versions = fileVersions(req.params.id, f.path);
  res.json({ current: f.id, versions: versions.length ? versions : [{ n: 1, attachment_id: f.id, message_id: null, created_at: f.created_at, size: f.size }] });
});

// Makes version n the file's content again, as a new version: the versions after it stay.
projects.post('/:id/files/:attachmentId/versions/:n/restore', (req, res) => {
  const f = liveFile(req.params.id, req.params.attachmentId);
  const v = fileVersions(req.params.id, f.path).find((x) => x.n === Number(req.params.n));
  if (!v) throw new HttpError(404, 'Version not found');
  if (v.attachment_id === f.id) throw new HttpError(400, 'That is the current version');
  newVersion(req.params.id, f, v.attachment_id, null);
  res.json(view(req.params.id));
});

// The user's own edit of a file the AI created (its text, or the Markdown its Office file is built from): a new version.
projects.put('/:id/files/:attachmentId/content', async (req, res) => {
  const { text } = z.object({ text: z.string().max(500_000) }).parse(req.body);
  const f = liveFile(req.params.id, req.params.attachmentId);
  if (!f.ai || f.text === null) throw new HttpError(400, 'Only files the AI created can be edited here');
  if (text === f.text) return void res.json(view(req.params.id));
  const { bytes, mime } = await buildFile(f.path, text).catch((err: Error) => {
    throw new HttpError(400, err.message);
  });
  replaceProjectFile(req.params.id, f, bytes, mime, text, null);
  res.json(view(req.params.id));
});

// The deck of a .pptx the AI created. An uploaded .pptx's text is extracted text, not our Markdown, so it has none.
const deckOf = (f: ReturnType<typeof projectFile>) => (f.ai && f.text && f.mime === OFFICE_MIME.pptx ? markdownDeck(f.text) : undefined);

// The text of a file, for viewing it in the app (PDF and Office files: the text the AI reads; deck: the slides of an AI .pptx).
projects.get('/:id/files/:attachmentId/text', (req, res) => {
  const f = projectFile(req.params.id, req.params.attachmentId);
  res.json({ path: f.path, text: f.text, deck: deckOf(f) });
});

// Slide n of an AI .pptx as an image; 1 is the title slide. A file never changes in place (an edit is a new id), so the image is cached for good.
projects.get('/:id/files/:attachmentId/slides/:n.png', async (req, res) => {
  const deck = deckOf(projectFile(req.params.id, req.params.attachmentId));
  const slide = deck && layoutDeck(deck)[Number(req.params.n) - 1];
  if (!slide) throw new HttpError(404, 'Slide not found');
  res.set({ 'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable' });
  res.send(await slidePng(slide));
});

// Always a download, never shown by the browser: a created .html file must not run inside this app.
projects.get('/:id/files/:attachmentId/download', (req, res) => {
  const f = projectFile(req.params.id, req.params.attachmentId);
  res.attachment(f.path.slice(f.path.lastIndexOf('/') + 1)); // its name in the project (it may have been renamed)
  res.set({ 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
  res.sendFile(path.join(UPLOAD_DIR, f.id));
});

// What a file the AI wrote can be exported as, built from the Markdown it holds: a document (.md, .docx, .pdf) as Word,
// PDF or Markdown; a deck or a spreadsheet as its Markdown (a deck's PDF is drawn in the browser, as shown).
const EXPORTS: Record<string, string[]> = { md: ['docx', 'pdf'], markdown: ['docx', 'pdf'], docx: ['pdf', 'md'], pdf: ['docx', 'md'], pptx: ['md'], xlsx: ['md'] }; // its own format is Download
export const exportsOf = (path: string) => (/\.deck\.html$/i.test(path) ? ['pdf', 'pptx'] : EXPORTS[/\.([^./]+)$/.exec(path)?.[1].toLowerCase() ?? ''] ?? []);

projects.get('/:id/files/:attachmentId/export/:format', async (req, res) => {
  const f = projectFile(req.params.id, req.params.attachmentId);
  const to = req.params.format;
  if (!f.ai || f.text === null || !exportsOf(f.path).includes(to)) throw new HttpError(400, `${f.path} cannot be exported as .${to}`);
  let bytes: Buffer;
  if (/\.deck\.html$/i.test(f.path)) {
    const ac = new AbortController();
    res.on('close', () => !res.writableEnded && ac.abort());
    bytes = await renderHtmlDeckExport(to as 'pdf' | 'pptx', f.text, ac.signal);
  } else {
    bytes = to === 'md' ? Buffer.from(f.text) : await renderFile(to as 'docx' | 'pdf', f.text);
  }
  const base = f.path.slice(f.path.lastIndexOf('/') + 1);
  const name = /\.deck\.html$/i.test(base) ? base.replace(/\.deck\.html$/i, `.${to}`) : base.replace(/(\.[^.]+)?$/, `.${to}`);
  res.attachment(name);
  res.set({ 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
  res.send(bytes);
});

// A page the AI wrote (.html, .jsx, .tsx), as it is now, for running in the app's sandboxed frame.
const pageFile = (projectId: string, attachmentId: string) => {
  const f = liveFile(projectId, attachmentId);
  if (!f.ai || f.text === null || !RUNS_AS_PAGE.test(f.path)) throw new HttpError(400, `${f.path} is not a page the AI wrote`);
  return f;
};

// A .jsx/.tsx component of any version, compiled to run in the frame: { libs, script }, or 400 with what is wrong.
projects.get('/:id/files/:attachmentId/page', (req, res) => {
  const f = projectFile(req.params.id, req.params.attachmentId);
  if (!f.ai || f.text === null || !/\.(jsx|tsx)$/i.test(f.path)) throw new HttpError(400, `${f.path} is not a component the AI wrote`);
  res.json(compilePage(f.path, f.text));
});

// window.trev.storage of a page: get, set, delete and list its own keys.
const StoreKey = z.string().min(1).max(STORE.key);
const StoreOp = z.discriminatedUnion('op', [
  z.object({ op: z.literal('get'), key: StoreKey }),
  z.object({ op: z.literal('set'), key: StoreKey, value: z.string().max(STORE.value) }),
  z.object({ op: z.literal('delete'), key: StoreKey }),
  z.object({ op: z.literal('list'), prefix: z.string().max(STORE.key).default('') }),
]);
projects.post('/:id/files/:attachmentId/storage', (req, res) => {
  const o = StoreOp.parse(req.body);
  const f = pageFile(req.params.id, req.params.attachmentId);
  res.json({ value: pageStorage(req.params.id, f.path, o) });
});

// window.trev.complete of a page: one call to the model the user picked (the app asks the user before the first one).
projects.post('/:id/files/:attachmentId/complete', async (req, res) => {
  const b = z.object({ providerId: z.string(), model: z.string().min(1), prompt: z.string().min(1).max(COMPLETE.prompt) }).parse(req.body);
  const f = pageFile(req.params.id, req.params.attachmentId);
  if (b.model === AUTO) throw new HttpError(400, 'Pick a model in the chat box: Auto cannot choose one for a page.');
  const provider = getProvider(b.providerId);
  assertMayUse(provider, { project_id: req.params.id });
  checkPaidRequest(provider, { kind: 'chat', isExplicit: true, peekBypass: true });
  const ac = new AbortController();
  res.on('close', () => !res.writableEnded && ac.abort());
  res.json({ text: await pageComplete(req.params.id, f.path, provider, b.model, b.prompt, ac.signal) });
});

// A file to start from (the Files list's New menu), added under a free name: it never replaces a file.
projects.post('/:id/files/new', async (req, res) => {
  const { kind } = z.object({ kind: z.enum(Object.keys(TEMPLATES) as [TemplateKind, ...TemplateKind[]]) }).parse(req.body);
  const p = getProject(req.params.id);
  const t = TEMPLATES[kind];
  const { bytes, mime } = await buildFile(t.path, t.text);
  const made = (() => {
    try {
      return addProjectFile(p.id, t.path, bytes, mime, t.text);
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
  })();
  res.json({ ...view(p.id), made });
});

// window.trev.tool of a page: one call to a tool of an MCP server (the app asks the user before the first one).
projects.post('/:id/files/:attachmentId/tool', async (req, res) => {
  const b = z.object({ server: z.string().min(1).max(200), tool: z.string().min(1).max(200), args: z.record(z.string(), z.unknown()).default({}) }).parse(req.body);
  if (JSON.stringify(b.args).length > TOOL_CALLS.args) throw new HttpError(400, 'The tool arguments are too long');
  const f = pageFile(req.params.id, req.params.attachmentId);
  const ac = new AbortController();
  res.on('close', () => !res.writableEnded && ac.abort());
  res.json(await pageTool(req.params.id, f.path, b.server, b.tool, b.args, ac.signal));
});

// A file the AI created becomes one of the project's sources (sent whole like the others).
projects.post('/:id/files/:attachmentId/to-source', (req, res) => {
  const f = liveFile(req.params.id, req.params.attachmentId);
  let old: string[] = [];
  tx(() => {
    run('UPDATE project_files SET ai = 0 WHERE project_id = ? AND attachment_id = ?', req.params.id, f.id);
    old = forgetFiles(req.params.id, [f.path]);
  });
  dropUnusedAttachments(old);
  res.json(view(req.params.id));
});

// A path the user typed for a file or folder: "docs/" -> "docs"; no empty, "." or ".." parts.
const UserPath = FilePath.transform((s) => s.replace(/\/+$/, '').trim()).refine((s) => s !== '' && !s.split('/').some((part) => !part.trim()), 'Enter a name');

const inFolder = (folder: string) => (p: string) => p === folder || p.startsWith(`${folder}/`);
const conflicts = (a: string, b: string) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

// Whether a file or folder already uses `p` (Windows ignores case, so neither does this).
function taken(projectId: string, p: string, ignoreFileId?: string) {
  const low = p.toLowerCase();
  const under = inFolder(low);
  return (
    projectFiles(projectId).some((f) => f.id !== ignoreFileId && conflicts(f.path.toLowerCase(), low)) ||
    projectFolders(projectId).some((d) => under(d.toLowerCase()))
  );
}

const touch = (projectId: string) => run('UPDATE projects SET updated_at = ? WHERE id = ?', Date.now(), projectId);

// Renames or moves a file (a path with folders moves it there). Its contents never change.
projects.patch('/:id/files/:attachmentId', (req, res) => {
  const { path: to } = z.object({ path: UserPath }).parse(req.body);
  const f = liveFile(req.params.id, req.params.attachmentId);
  if (to.toLowerCase() !== f.path.toLowerCase() && taken(req.params.id, to, f.id)) throw new HttpError(400, `${to} already exists`);
  tx(() => {
    run('UPDATE project_files SET path = ? WHERE project_id = ? AND attachment_id = ?', to, req.params.id, f.id);
    moveFileHistory(req.params.id, f.path, to);
    touch(req.params.id);
  });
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
  const lowFrom = from.toLowerCase();
  const under = (s: string) => inFolder(lowFrom)(s.toLowerCase());
  const swap = (s: string) => to + s.slice(from.length);
  tx(() => {
    for (const f of projectFiles(p.id).filter((f) => under(f.path))) {
      run('UPDATE project_files SET path = ? WHERE project_id = ? AND attachment_id = ?', swap(f.path), p.id, f.id);
      moveFileHistory(p.id, f.path, swap(f.path));
    }
    for (const d of projectFolders(p.id).filter(under)) run('UPDATE project_folders SET path = ? WHERE project_id = ? AND path = ?', swap(d), p.id, d);
    touch(p.id);
  });
  res.json(view(p.id));
});

// Removes a whole folder: every file in it and the folders below.
projects.post('/:id/files/remove-folder', (req, res) => {
  const { folder } = z.object({ folder: UserPath }).parse(req.body);
  const p = getProject(req.params.id);
  const lowFolder = folder.toLowerCase();
  const under = (s: string) => inFolder(lowFolder)(s.toLowerCase());
  const gone = projectFiles(p.id).filter((f) => under(f.path));
  let old: string[] = [];
  tx(() => {
    for (const f of gone) run('DELETE FROM project_files WHERE project_id = ? AND attachment_id = ?', p.id, f.id);
    for (const d of projectFolders(p.id).filter(under)) run('DELETE FROM project_folders WHERE project_id = ? AND path = ?', p.id, d);
    old = forgetFiles(p.id, gone.map((f) => f.path));
  });
  dropUnusedAttachments([...gone.map((f) => f.id), ...old]);
  res.json(view(p.id));
});

// Deletes the project and every chat in it (the UI asks first, naming how many chats go).
projects.delete('/:id', (req, res) => {
  const p = getProject(req.params.id);
  for (const f of projectFiles(p.id)) stopVisionOcr(f.id);
  for (const { id } of all<{ id: string }>('SELECT id FROM conversations WHERE project_id = ?', p.id)) activeJob(id)?.ac.abort();
  const msgs = all<{ attachments_json: string; steps_json: string | null; content: string }>('SELECT m.attachments_json, m.steps_json, m.content FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.project_id = ?', p.id);
  const files = [
    ...projectFiles(p.id).map((f) => f.id),
    ...all<{ attachment_id: string }>('SELECT attachment_id FROM file_versions WHERE project_id = ?', p.id).map((v) => v.attachment_id), // rows go with the project
    ...attachmentIdsOf(msgs),
    ...shotIdsOf(msgs),
    ...contentUploadIdsOf(msgs),
  ];
  tx(() => {
    run('DELETE FROM conversations WHERE project_id = ? AND agent_dir IS NULL', p.id);
    run('UPDATE conversations SET project_id = NULL WHERE project_id = ?', p.id); // an agent run that read it stays, without it
    run('DELETE FROM projects WHERE id = ?', p.id);
  });
  dropUnusedAttachments(files);
  flushDeleted();
  res.json({ ok: true });
});
