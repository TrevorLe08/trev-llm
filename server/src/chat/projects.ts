import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChatCompletionMessageParam, ChatCompletionUserMessageParam } from 'openai/resources/chat/completions';
import { all, get, run, UPLOAD_DIR, type AttachmentRow, type ProjectRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import type { ModelInfo } from '../models/providers.ts';
import { ensureIndexed, listPassages, searchChunks } from '../rag/chunks.ts';
import type { Entry } from '../tools/index.ts';
import { estTokens } from './context.ts';
import { imagePart } from './history.ts';
import { buildFile, FORMATS } from './office.ts';

export const MAX_FILES = 1000;
export const MAX_BYTES = 200 * 1024 * 1024;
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
export function projectContext(projectId: string | null, budget: number, vision: boolean): ProjectPlan {
  const p = projectId ? get<ProjectRow>('SELECT * FROM projects WHERE id = ?', projectId) : undefined;
  if (!p) return { text: '', images: [] };
  const files = projectFiles(p.id);
  const instructions = p.instructions.trim();
  const head = `This conversation is part of the user's project "${p.name}".${p.description ? ` What the project is for: ${p.description}` : ''}${instructions ? `\nProject instructions:\n${instructions}` : ''}`;
  const create =
    'When the user asks for a file (a script, code, a report, notes, data), save it with project_create_file so they can open and download it. It creates new files (text, code, Word, Excel, PowerPoint, PDF): it never changes or deletes existing ones. ' +
    "When the user asks to change a file, write the whole changed version with project_create_file at that file's path: it is saved as a copy beside the original (e.g. app (2).py). Then tell them the copy's name and what you changed.";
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

// Saves a new file the AI wrote (text, or Word/Excel/PowerPoint/PDF built from its Markdown). Never overwrites: a taken path gets " (2)", " (3)"… before its extension.
// Returns the new file's id and the path it was saved under.
// A path in a project, as given by the AI: relative, without "." or ".." parts.
export function projectPath(rawPath: string) {
  const want = rawPath.replaceAll('\\', '/').replace(/^\/+/, '').trim();
  if (!want || want.split('/').some((s) => !s || s === '.' || s === '..')) throw new Error(`Invalid path "${rawPath}": use a relative path like src/app.py`);
  return want;
}

export async function createProjectFile(projectId: string, rawPath: string, content: string) {
  const want = projectPath(rawPath);
  const { bytes, mime } = await buildFile(want, content); // built first: a bad input leaves nothing behind
  return addProjectFile(projectId, want, bytes, mime, content);
}

// Adds a file the AI made to the project, under a new name when the path is taken. `text`: what the file reads as, if anything.
export function addProjectFile(projectId: string, want: string, bytes: Uint8Array, mime: string, text: string | null) {
  const files = projectFiles(projectId);
  const size = bytes.length;
  if (files.length >= MAX_FILES) throw new Error(`The project is full (${MAX_FILES} files)`);
  if (files.reduce((n, f) => n + f.size, 0) + size > MAX_BYTES) throw new Error(`The project is full (${MAX_BYTES / 1024 / 1024} MB)`);
  const taken = new Set(files.map((f) => f.path.toLowerCase())); // Windows paths ignore case
  let path = want;
  for (let n = 2; taken.has(path.toLowerCase()); n++) path = want.replace(/(\.[^./]+)?$/, ` (${n})$1`);
  const id = randomUUID();
  const now = Date.now();
  writeFileSync(join(UPLOAD_DIR, id), bytes);
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, path.slice(path.lastIndexOf('/') + 1), mime, size, text, now);
  run('INSERT INTO project_files (project_id, attachment_id, added_at, path, ai) VALUES (?, ?, ?, ?, 1)', projectId, id, now, path);
  run('UPDATE projects SET updated_at = ? WHERE id = ?', now, projectId);
  return { id, path };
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
export function projectTools(projectId: string, vision: () => boolean): [string, Entry][] {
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
          `Create a NEW file in the project for the user: text or code (a script, a Markdown report, CSV data…), Word, Excel, PowerPoint or PDF. ${FORMATS} It never changes existing files: if the path is taken the file gets a new name, given in the result. To change a file, create its edited version at the same path: it becomes a copy beside the original. Write the complete content.`,
          { path: { type: 'string', description: 'Relative path with extension, e.g. scripts/clean.py or notes/summary.md' }, content: { type: 'string', description: 'The whole file' } },
          ['path', 'content'],
        ),
        approvalKey: () => null, // only adds files, cannot touch existing ones
        run: async (a) => {
          const file = await createProjectFile(projectId, String(a.path ?? ''), String(a.content ?? ''));
          const text = file.path === a.path ? `Created ${file.path}` : `${String(a.path)} already existed, so the file was saved as ${file.path}`;
          return { ok: true, text, file };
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
