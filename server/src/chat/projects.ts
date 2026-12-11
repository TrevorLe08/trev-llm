import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChatCompletionMessageParam, ChatCompletionUserMessageParam } from 'openai/resources/chat/completions';
import { editText } from '../agent/tools.ts';
import { all, get, run, tx, UPLOAD_DIR, type AttachmentRow, type ProjectRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import type { ModelInfo } from '../models/providers.ts';
import { ensureIndexed, listPassages, searchChunks } from '../rag/chunks.ts';
import type { Entry } from '../tools/index.ts';
import { estTokens } from './context.ts';
import { imagePart } from './history.ts';
import { buildFile, FORMATS } from './office.ts';
import { dropUnusedAttachments } from './store.ts';

export const MAX_FILES = 1000;
export const MAX_BYTES = 200 * 1024 * 1024;
export const MAX_VERSIONS = 50; // per file the AI wrote; the oldest go first
export const MAX_INLINE_IMAGES = 10; // more than this and the model opens the ones it needs (project_view_image)
const DEFAULT_BUDGET = 32_000; // tokens of file text sent whole when the model's context size is unknown
const MAX_BUDGET = 100_000; // even for huge contexts: every message pays for it
const MAX_LISTED = 300; // files named in the prompt; project_list shows all
const READ_CHUNK = 40_000; // characters per project_read call (tool results are cut at 50k)
const MAX_HITS = 100;
const RANKED = 8; // best matching passages project_search returns

export const getProject = (id: string) => {
  const p = get<ProjectRow>('SELECT * FROM projects WHERE id = ?', id);
  if (!p) throw new HttpError(404, 'Trev not found');
  return p;
};

export type ProjectFile = AttachmentRow & { path: string; ai: number }; // ai 1 = created by the AI

export const projectFiles = (projectId: string) =>
  all<ProjectFile>(
    "SELECT a.*, CASE f.path WHEN '' THEN a.name ELSE f.path END AS path, f.ai FROM project_files f JOIN attachments a ON a.id = f.attachment_id WHERE f.project_id = ? ORDER BY path COLLATE NOCASE",
    projectId,
  );

// Folders the user created; they may still be empty.
export const projectFolders = (projectId: string) =>
  all<{ path: string }>('SELECT path FROM project_folders WHERE project_id = ? ORDER BY path COLLATE NOCASE', projectId).map((r) => r.path);

const isImage = (f: AttachmentRow) => f.mime.startsWith('image/');

// Half the model's context may go to files sent whole; the rest is left for the chat and the answer.
export function fileBudget(info?: ModelInfo) {
  const ctx = info?.loaded[0]?.contextLength ?? info?.maxContext;
  return Math.min(MAX_BUDGET, ctx ? Math.floor(ctx / 2) : DEFAULT_BUDGET);
}

export interface ProjectPlan {
  text: string; // the project's part of the system prompt; '' outside a project
  images: ProjectFile[]; // attached to the first user message
}

// Model-facing. Files that fit `budget` (in path order) are sent whole; the others are only listed, for the model to
// open with the project tools. Images go along when the model can see and there are few of them.
export function projectContext(projectId: string | null, budget: number, vision: boolean, richSlides = false): ProjectPlan {
  const p = projectId ? get<ProjectRow>('SELECT * FROM projects WHERE id = ?', projectId) : undefined;
  if (!p) return { text: '', images: [] };
  const files = projectFiles(p.id);
  const instructions = p.instructions.trim();
  const head = `This conversation is part of the user's project "${p.name}".${p.description ? ` What the project is for: ${p.description}` : ''}${instructions ? `\nProject instructions:\n${instructions}` : ''}`;
  const create =
    'When the user asks for a file (a script, code, a report, notes, data, slides), save it with project_create_file so they can open and download it (text, code, Word, Excel, PowerPoint, PDF). ' +
    'To change a file you created, write it again at its path with project_create_file, change one section (a slide, a sheet, a part of a document under its heading) with project_edit_file, or make a small change anywhere (a line of HTML or code, a word) with project_replace: each saves a new version, and the user can go back to an earlier one. ' +
    'The app shows each file you save under your answer, where the user opens it: do not write links to it. ' +
    "A file the user added is never changed: written at its path, the new content is saved as a copy beside it (e.g. app (2).py); tell them the copy's name. Then say what you changed. " +
    'An .html file, or a React component in a .jsx file (export default; Tailwind classes work), opens in the app as a page in a sandbox with no network: no CDN links, no fetch. ' +
    'An .html page loads libraries from the app (the only scripts it may load): <script src="/api/page-libs/chart.js"></script>, d3.js, tailwind.js, react.js (React as window.React). A .jsx component imports react, chart.js or d3. ' +
    'In both, window.trev.complete(prompt) asks the AI and resolves to its answer (the user allows it first; each call costs a model call), and window.trev.storage.get(key), .set(key, text), .delete(key), .list(prefix) keep its data between visits. ' +
    "window.trev.tool(server, tool, args) calls a tool of an MCP server the user set up (the server and tool of your mcp__<server>__<tool> tools) and resolves to { text, data }: a dashboard reads its data this way each time it opens, and shows under each chart where the data came from and when it was read." +
    (richSlides
      ? ' For visually rich, custom-designed presentations, you may create a .deck.html file: one self-contained HTML document with a shared <style> design system and each slide as <section class="slide" data-title="..."> sized 1280x720 (optional <aside class="notes"> for speaker notes; inline SVG or /api/page-libs/chart.js allowed; no external CDN, fonts or fetch; omit any nav bar, slide counter, or slide-switching <script> since the app handles navigation, Grid, Notes and Present; keep text as real HTML elements so the user can double-click to edit it). Use .pptx (Markdown) instead when the user asks for an editable native PowerPoint file or a quick simple deck.'
      : '');
  const empty = projectFolders(p.id).filter((d) => !files.some((f) => f.path.startsWith(`${d}/`)));
  const folders = empty.length ? `Empty folders: ${empty.join(', ')}` : '';
  if (!files.length) return { text: [head, folders, create].filter(Boolean).join('\n\n'), images: [] };

  // Files the AI created are only listed: they are its own output, not the user's sources.
  let used = 0;
  const whole = files.filter((f) => {
    if (isImage(f) || f.ai) return false;
    const t = estTokens(f.text ?? '');
    if (used + t > budget) return false;
    used += t;
    return true;
  });
  const docs = files.filter((f) => !isImage(f) && !f.ai);
  const pics = files.filter((f) => isImage(f) && !f.ai); // pictures image_create drew are only listed, like its other files
  const inline = vision && pics.length <= MAX_INLINE_IMAGES ? pics : [];

  const notes = [
    docs.length === whole.length
      ? docs.length && 'The full text of every document is below.'
      : `The full text of ${whole.length} of the ${docs.length} documents is below. For the others, call project_search to find where something is and project_read to open a file before answering about it; never guess what a file says.`,
    pics.length && (inline.length ? "The images are attached to the user's first message." : vision ? 'To look at an image, call project_view_image.' : 'You cannot see images, only their names.'),
  ].filter(Boolean);
  const list = [
    `Project files (${files.length}, paths relative to the project):`,
    ...files.slice(0, MAX_LISTED).map(line),
    files.length > MAX_LISTED ? `…and ${files.length - MAX_LISTED} more: call project_list to see them.` : '',
    folders,
    ...notes,
    create,
  ].filter(Boolean);
  return {
    text: [head, list.join('\n'), ...whole.map((f) => `--- File: ${f.path} ---\n${f.text ?? ''}`)].join('\n\n'),
    images: inline,
  };
}

const line = (f: ProjectFile) => `- ${f.path} (${isImage(f) ? 'image' : `~${Math.round(estTokens(f.text ?? ''))} tokens`}${f.ai ? ', created by you earlier' : ''})`;

// A path in a project, as given by the AI: relative, without "." or ".." parts.
export function projectPath(rawPath: string) {
  const want = rawPath.replaceAll('\\', '/').replace(/^\/+/, '').trim();
  if (!want || want.split('/').some((s) => !s || s === '.' || s === '..')) throw new Error(`Invalid path "${rawPath}": use a relative path like src/app.py`);
  return want;
}

// A path the AI created before gets a new version; one the user added is never changed (the content goes to a copy).
export async function createProjectFile(projectId: string, rawPath: string, content: string, messageId: string | null = null) {
  const want = projectPath(rawPath);
  const { bytes, mime } = await buildFile(want, content); // built first: a bad input leaves nothing behind
  const mine = projectFiles(projectId).find((f) => f.ai && f.path.toLowerCase() === want.toLowerCase());
  if (mine) return replaceProjectFile(projectId, mine, bytes, mime, content, messageId);
  return { ...addProjectFile(projectId, want, bytes, mime, content), version: 0 };
}

// Adds a file the AI made to the project, under a new name when the path is taken (" (2)", " (3)"… before its extension). `text`: what the file reads as, if anything.
export function addProjectFile(projectId: string, want: string, bytes: Uint8Array, mime: string, text: string | null) {
  const files = projectFiles(projectId);
  const size = bytes.length;
  if (files.length >= MAX_FILES) throw new Error(`The project is full (${MAX_FILES} files)`);
  if (files.reduce((n, f) => n + f.size, 0) + size > MAX_BYTES) throw new Error(`The project is full (${MAX_BYTES / 1024 / 1024} MB)`);
  const folders = projectFolders(projectId).map((d) => d.toLowerCase());
  const clash = (p: string) => {
    const low = p.toLowerCase();
    return (
      files.some((f) => {
        const fp = f.path.toLowerCase();
        return fp === low || fp.startsWith(`${low}/`) || low.startsWith(`${fp}/`);
      }) || folders.some((d) => d === low || d.startsWith(`${low}/`))
    );
  };
  let path = want;
  for (let n = 2; clash(path); n++) path = want.replace(/(\.[^./]+)?$/, ` (${n})$1`);
  const id = randomUUID();
  const now = Date.now();
  writeFileSync(join(UPLOAD_DIR, id), bytes);
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, path.slice(path.lastIndexOf('/') + 1), mime, size, text, now);
  run('INSERT INTO project_files (project_id, attachment_id, added_at, path, ai) VALUES (?, ?, ?, ?, 1)', projectId, id, now, path);
  run('UPDATE projects SET updated_at = ? WHERE id = ?', now, projectId);
  return { id, path };
}

export interface FileVersion {
  n: number;
  attachment_id: string;
  message_id: string | null; // the reply that wrote it; null = the user's edit or a restore
  created_at: number;
  size: number;
}

// The versions of the file at `path`, oldest first; none until it has been changed once.
export const fileVersions = (projectId: string, path: string) =>
  all<FileVersion>(
    'SELECT v.n, v.attachment_id, v.message_id, v.created_at, a.size FROM file_versions v JOIN attachments a ON a.id = v.attachment_id WHERE v.project_id = ? AND v.path = ? ORDER BY v.n',
    projectId,
    path,
  );

// Makes attachment `id` the content of project file `f`: the content it had stays as a version (the first change also
// records the original as version 1), and versions past MAX_VERSIONS are dropped. Returns the new version's number.
// The same reply changing the file again replaces its own version: one reply is one step back (Undo), not its drafts
// (GPT-6 Luna saved a slide, then saved it again shorter, and Undo went back only to the longer draft).
export function newVersion(projectId: string, f: Pick<ProjectFile, 'id' | 'path' | 'created_at'>, id: string, messageId: string | null) {
  const now = Date.now();
  let n = 0;
  let old: string[] = [];
  tx(() => {
    const top = get<{ n: number; attachment_id: string; message_id: string | null }>('SELECT n, attachment_id, message_id FROM file_versions WHERE project_id = ? AND path = ? ORDER BY n DESC LIMIT 1', projectId, f.path);
    if (messageId && top?.message_id === messageId) {
      n = top.n;
      run('UPDATE file_versions SET attachment_id = ?, created_at = ? WHERE project_id = ? AND path = ? AND n = ?', id, now, projectId, f.path, n);
      run('UPDATE project_files SET attachment_id = ?, added_at = ? WHERE project_id = ? AND attachment_id = ?', id, now, projectId, f.id);
      run('UPDATE projects SET updated_at = ? WHERE id = ?', now, projectId);
      old = [top.attachment_id];
      return;
    }
    const last = top?.n;
    if (last == null) run('INSERT INTO file_versions (project_id, path, n, attachment_id, message_id, created_at) VALUES (?, ?, 1, ?, NULL, ?)', projectId, f.path, f.id, f.created_at);
    n = (last ?? 1) + 1;
    run('INSERT INTO file_versions (project_id, path, n, attachment_id, message_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', projectId, f.path, n, id, messageId, now);
    run('UPDATE project_files SET attachment_id = ?, added_at = ? WHERE project_id = ? AND attachment_id = ?', id, now, projectId, f.id);
    run('UPDATE projects SET updated_at = ? WHERE id = ?', now, projectId);
    old = all<{ attachment_id: string }>('SELECT attachment_id FROM file_versions WHERE project_id = ? AND path = ? AND n <= ?', projectId, f.path, n - MAX_VERSIONS).map((r) => r.attachment_id);
    run('DELETE FROM file_versions WHERE project_id = ? AND path = ? AND n <= ?', projectId, f.path, n - MAX_VERSIONS);
  });
  dropUnusedAttachments(old); // one a later version restored is still used, and stays
  return n;
}

// Forgets the versions and the page data of the files at `paths` (deleted, or replaced by an upload); returns the
// versions' attachments, for dropUnusedAttachments.
export function forgetFiles(projectId: string, paths: string[]) {
  const ids: string[] = [];
  for (const p of paths) {
    ids.push(...all<{ attachment_id: string }>('SELECT attachment_id FROM file_versions WHERE project_id = ? AND path = ?', projectId, p).map((r) => r.attachment_id));
    run('DELETE FROM file_versions WHERE project_id = ? AND path = ?', projectId, p);
    run('DELETE FROM page_data WHERE project_id = ? AND path = ?', projectId, p);
  }
  return ids;
}

// A file moved or renamed: its versions and page data go with it.
export function moveFileHistory(projectId: string, from: string, to: string) {
  run('UPDATE file_versions SET path = ? WHERE project_id = ? AND path = ?', to, projectId, from);
  run('UPDATE page_data SET path = ? WHERE project_id = ? AND path = ?', to, projectId, from);
}

// A new version of file `f` the AI created, from what it should now hold.
export function replaceProjectFile(projectId: string, f: ProjectFile, bytes: Uint8Array, mime: string, text: string | null, messageId: string | null) {
  if (projectFiles(projectId).reduce((n, x) => n + x.size, 0) - f.size + bytes.length > MAX_BYTES) throw new Error(`The project is full (${MAX_BYTES / 1024 / 1024} MB)`);
  const id = randomUUID();
  writeFileSync(join(UPLOAD_DIR, id), bytes);
  let version = 0;
  tx(() => {
    run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, f.path.slice(f.path.lastIndexOf('/') + 1), mime, bytes.length, text, Date.now());
    version = newVersion(projectId, f, id, messageId);
  });
  return { id, path: f.path, version };
}

// Where the "## " to "###### " headings of a Markdown text start (line numbers), skipping those inside fenced code.
function sections(lines: string[]) {
  const out: { title: string; level: number; start: number }[] = [];
  let fence = '';
  lines.forEach((l, i) => {
    const f = /^\s*(`{3,}|~{3,})/.exec(l)?.[1];
    const h = /^(#{2,6}) (.*)/.exec(l);
    if (f) fence = !fence ? f : f[0] === fence[0] && f.length >= fence.length ? '' : fence;
    else if (!fence && h) out.push({ title: h[2].trim(), level: h[1].length, start: i });
  });
  return out;
}

// `text` with one section replaced by `content`: the lines under the heading, or a whole section starting with its own
// heading of the same level. Found by its heading: a "## " one first, else a deeper one ("### 4. Safety" in a document
// whose "## " is a subtitle above all its parts), which ends at the next heading of its level or higher; or by its
// number counting the "## " headings from 1. Empty content removes the section.
export function replaceSection(text: string, section: string, content: string) {
  const lines = text.split('\n');
  const all = sections(lines);
  const top = all.filter((s) => s.level === 2);
  const want = section.replace(/^#+\s*/, '').trim().toLowerCase();
  const named = (s: (typeof all)[number]) => s.title.toLowerCase() === want;
  const s = top.find(named) ?? all.find(named) ?? (/^\d+$/.test(want) ? top[Number(want) - 1] : undefined);
  if (!s) {
    const deeper = all.filter((x) => x.level > 2).map((x) => `${'#'.repeat(x.level)} ${x.title}`);
    throw new Error(
      `No "${section}" section. ${
        all.length
          ? `The sections are: ${top.map((x, n) => `${n + 1}. ${x.title}`).join('; ') || 'none at "## "'}${deeper.length ? `; under them: ${deeper.join('; ')}` : ''}`
          : 'The file has no "## " headings: write it again whole with project_create_file.'
      }`,
    );
  }
  const end = all.find((x) => x.start > s.start && x.level <= s.level)?.start ?? lines.length;
  const body = content.trim();
  const part = !body ? [] : body.startsWith(`${'#'.repeat(s.level)} `) ? [body, ''] : [lines[s.start], '', body, ''];
  const out = [...lines.slice(0, s.start), ...part, ...lines.slice(end)];
  return out.join('\n').replace(/\n+$/, '\n');
}

// Adds the project's images to the first user message (a system message can't carry images).
export function withProjectImages(messages: ChatCompletionMessageParam[], images: ProjectFile[]): ChatCompletionMessageParam[] {
  const i = messages.findIndex((m) => m.role === 'user');
  if (!images.length || i < 0) return messages;
  const { content } = messages[i] as ChatCompletionUserMessageParam;
  const parts = typeof content === 'string' ? [{ type: 'text' as const, text: content }] : content;
  const label = { type: 'text' as const, text: `Project images: ${images.map((f) => f.path).join(', ')}` };
  return messages.with(i, { role: 'user', content: [...parts, label, ...images.map(imagePart)] });
}

export const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[]) =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } }) as const;

// Tools over the project's files: reading them (so a project bigger than the model's context still works) and creating
// new ones. Files are looked up on each call, so a file created earlier in the reply can be read back.
// `vision` is asked at call time: with Auto the model is picked after the tools are built.
// `messageId`: the reply the calls are made in, kept with the versions they write.
// An artifact (document, web page, rich slide deck, spreadsheet, code…) that a Trev file tool is writing or editing,
// read from the arguments streamed so far, which are JSON cut anywhere: the panel opens and shows it growing.
// The target string is read up to where it is cut; an escape cut in half is left out until the rest comes.
export interface ArtifactDraft {
  path: string;
  text: string;
  op: 'create' | 'edit' | 'replace';
  section?: string;
}

const ARTIFACT_OPS = {
  project_create_file: 'create',
  project_edit_file: 'edit',
  project_replace: 'replace',
} as const;

function completeJsonString(args: string, key: string): string | null {
  const m = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(args);
  if (!m) return null;
  try {
    return JSON.parse(`"${m[1]}"`) as string;
  } catch {
    return null;
  }
}

function partialJsonString(args: string, key: string): string | null {
  const at = new RegExp(`"${key}"\\s*:\\s*"`).exec(args);
  if (!at) return null;
  const s = args.slice(at.index + at[0].length);
  let end = s.length;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '"') {
      end = i;
      break;
    }
    if (s[i] === '\\') i++;
  }
  let body = s.slice(0, end);
  // an odd run of backslashes at the end (with a \u cut short) is an escape cut in half; an even one is "\\" whole
  const tail = /(\\+)(u[0-9a-fA-F]{0,3})?$/.exec(body);
  if (tail && tail[1].length % 2) body = body.slice(0, tail.index + tail[1].length - 1);
  try {
    return JSON.parse(`"${body}"`) as string;
  } catch {
    return null;
  }
}

export function draftOf(name: string, args: string): ArtifactDraft | null {
  const op = ARTIFACT_OPS[name as keyof typeof ARTIFACT_OPS];
  if (!op) return null;
  const path = completeJsonString(args, 'path');
  if (!path) return null;
  if (op === 'create') return { path, text: partialJsonString(args, 'content') ?? '', op };
  if (op === 'edit') {
    const section = completeJsonString(args, 'section');
    return { path, text: partialJsonString(args, 'content') ?? '', op, ...(section ? { section } : {}) };
  }
  return { path, text: partialJsonString(args, 'new_str') ?? '', op };
}

export function projectTools(projectId: string, vision: () => boolean, messageId: string | null = null): [string, Entry][] {
  const files = projectFiles(projectId);
  const now = () => projectFiles(projectId);
  const find = (p: unknown) => {
    const want = String(p).replaceAll('\\', '/').replace(/^\.?\/+/, '').toLowerCase(); // "/src/App.ts" finds src/app.ts: paths ignore case, as on upload
    const f = now().find((x) => x.path.toLowerCase() === want);
    if (!f) throw new Error(`No file "${String(p)}" in the project. Call project_list to see the paths.`);
    return f;
  };
  const ok = (text: string) => ({ ok: true, text });
  const tools: [string, Entry][] = [
    [
      'project_create_file',
      {
        def: fn(
          'project_create_file',
          `Create a file in the project for the user: text or code (a script, a Markdown report, CSV data…), Word, Excel, PowerPoint or PDF. ${FORMATS} At the path of a file you created earlier it saves a new version (the user can go back). A file the user added is never changed: at its path the file gets a new name, given in the result. Write the complete content.`,
          { path: { type: 'string', description: 'Relative path with extension, e.g. scripts/clean.py or notes/summary.md' }, content: { type: 'string', description: 'The whole file' } },
          ['path', 'content'],
        ),
        approvalKey: () => null, // only adds files, cannot touch existing ones
        run: async (a) => {
          const { version, ...file } = await createProjectFile(projectId, String(a.path ?? ''), String(a.content ?? ''), messageId);
          const text = version ? `Saved ${file.path} as version ${version}` : file.path === a.path ? `Created ${file.path}` : `${String(a.path)} already existed, so the file was saved as ${file.path}`;
          return { ok: true, text, file };
        },
      },
    ],
    [
      'project_edit_file',
      {
        def: fn(
          'project_edit_file',
          'Change one section of a file you created, without writing the rest again: a slide of a .pptx, a sheet of an .xlsx, a part of a .md, .docx or .pdf under its "## " heading, or under a "### " (or deeper) one, which ends at the next heading of its level or higher. It saves a new version. Empty content removes the section.',
          {
            path: { type: 'string', description: 'Path as listed, e.g. deck.pptx' },
            section: { type: 'string', description: 'The text of its heading, or its number counting the "## " headings from 1' },
            content: { type: 'string', description: 'The lines under the heading; start with a heading of the same level ("## New heading") to rename it too' },
          },
          ['path', 'section', 'content'],
        ),
        approvalKey: () => null, // the earlier version stays, for the user to go back to
        run: async (a) => {
          const f = find(a.path);
          if (!f.ai || f.text === null) throw new Error(`${f.path} was added by the user and is never changed; create a new file with project_create_file instead.`);
          const text = replaceSection(f.text, String(a.section ?? ''), String(a.content ?? ''));
          const { bytes, mime } = await buildFile(f.path, text);
          const { version, ...file } = replaceProjectFile(projectId, f, bytes, mime, text, messageId);
          return { ok: true, text: `Saved ${file.path} as version ${version}`, file };
        },
      },
    ],
    [
      'project_replace',
      {
        def: fn(
          'project_replace',
          'Replace one exact piece of a file you created with new text, without writing the rest again: for a small change anywhere, above all in a file without "## " headings (HTML, code, data). old_str must appear exactly once in the file: copy it from project_read. new_str replaces old_str whole. To change every place old_str appears, set replace_all. It saves a new version.',
          {
            path: { type: 'string', description: 'Path as listed, e.g. pages/quiz.html' },
            old_str: { type: 'string', description: 'The exact text to replace' },
            new_str: { type: 'string', description: 'What goes in its place' },
            replace_all: { type: 'boolean', description: 'Replace every place old_str appears (default: it must appear once)' },
          },
          ['path', 'old_str', 'new_str'],
        ),
        approvalKey: () => null, // the earlier version stays, for the user to go back to
        run: async (a) => {
          const f = find(a.path);
          if (!f.ai || f.text === null) throw new Error(`${f.path} was added by the user and is never changed; create a new file with project_create_file instead.`);
          let text = f.text;
          const done = editText(f.text, String(a.old_str ?? ''), String(a.new_str ?? ''), (t) => (text = t), a.replace_all === true || a.replace_all === 'true', 'project_read');
          const { bytes, mime } = await buildFile(f.path, text);
          const { version, ...file } = replaceProjectFile(projectId, f, bytes, mime, text, messageId);
          return { ok: true, text: `Saved ${file.path} as version ${version}: ${done}`, file };
        },
      },
    ],
    [
      'project_list',
      {
        def: fn('project_list', 'List the project files, or those under one folder, with their size in tokens.', { folder: { type: 'string', description: 'Folder path, e.g. src/utils; omit for all files' } }, []),
        approvalKey: () => null,
        parallel: true,
        run: async (a) => {
          const pre = a.folder ? `${String(a.folder).replace(/^\/+|\/+$/g, '')}/` : '';
          return ok(now().filter((f) => f.path.startsWith(pre)).map(line).join('\n') || `No files under ${pre}`);
        },
      },
    ],
    [
      'project_read',
      {
        def: fn(
          'project_read',
          `Read a project file (its extracted text for PDF and Office files). Returns up to ${READ_CHUNK / 1000}k characters from offset.`,
          { path: { type: 'string', description: 'Path as listed, e.g. src/app.ts' }, offset: { type: 'number', description: 'Character to start from (default 0)' } },
          ['path'],
        ),
        approvalKey: () => null,
        parallel: true,
        run: async (a) => {
          const f = find(a.path);
          if (f.text === null) return ok(`${f.path} is an image: call project_view_image to look at it.`);
          const from = Math.max(0, Math.floor(Number(a.offset) || 0));
          const end = from + READ_CHUNK;
          const more = f.text.length - end;
          return ok(f.text.slice(from, end) + (more > 0 ? `\n…[${more} more characters: call project_read with offset ${end}]` : ''));
        },
      },
    ],
    [
      'project_search',
      {
        def: fn(
          'project_search',
          'Search the project files. Returns the passages that match best (ranked; any of the words may match; case and accents ignored) with file, page and the offset to read from, then the lines that contain the query exactly.',
          { query: { type: 'string' } },
          ['query'],
        ),
        approvalKey: () => null,
        parallel: true,
        run: async (a) => {
          const q = String(a.query ?? '').toLowerCase();
          if (!q.trim()) return { ok: false, text: 'Empty query' };
          const all = now();
          const docs = all.filter((f) => f.text !== null);
          await ensureIndexed(docs.map((f) => f.id));
          const ranked = listPassages(searchChunks(q, docs.map((f) => f.id), RANKED), new Map(docs.map((f) => [f.id, f.path])), 'project_read');
          const hits = all.filter((f) => f.path.toLowerCase().includes(q)).map((f) => `${f.path} (name matches)`);
          for (const f of all) {
            if (hits.length >= MAX_HITS) break;
            f.text?.split('\n').forEach((l, i) => hits.length < MAX_HITS && l.toLowerCase().includes(q) && hits.push(`${f.path}:${i + 1}: ${l.trim().slice(0, 200)}`));
          }
          if (!ranked.length && !hits.length) return ok('No matches.');
          const exact = hits.length ? hits.join('\n') + (hits.length >= MAX_HITS ? `\n…[stopped at ${MAX_HITS} matches: search for something more specific]` : '') : 'none';
          return ok(`${ranked.length ? `Best matching passages:\n${ranked.join('\n\n')}\n\n` : ''}Exact matches:\n${exact}`);
        },
      },
    ],
  ];
  if (files.some(isImage))
    tools.push([
      'project_view_image',
      {
        def: fn('project_view_image', 'Look at an image from the project.', { path: { type: 'string', description: 'Path as listed, e.g. photos/plan.png' } }, ['path']),
        approvalKey: () => null,
        run: async (a) => {
          const f = find(a.path);
          if (!isImage(f)) return ok(`${f.path} is not an image: call project_read.`);
          if (!vision()) return { ok: false, text: 'This model cannot see images.' };
          return { ok: true, text: `${f.path} is shown in the next message.`, image: imagePart(f) };
        },
      },
    ]);
  return tools;
}
