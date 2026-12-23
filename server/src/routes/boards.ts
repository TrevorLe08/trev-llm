import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { MAX_NOTES, boardFolders, boardItems, dropItems, freeFolder, freeName, make, makers, MAX_REFS, moveItem, newFolder, openFolder, startedAt, type BoardFolder, type BoardItem } from '../chat/boards.ts';
import { ALL_ASPECTS, PICTURE_SIZES } from '../chat/images.ts';
import { attachmentIdsOf, contentUploadIdsOf, dropUnusedAttachments, flushDeleted, shotIdsOf } from '../chat/store.ts';
import { MAX_SECONDS, RESOLUTIONS, VIDEO_ASPECTS } from '../chat/videos.ts';
import { all, get, run, type AttachmentRow, type MessageRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { activeJob } from '../core/jobs.ts';

// The Generation page's boards (chat/boards.ts).
export const boards = Router();

type BoardRow = { id: string; name: string; notes: string; created_at: number; updated_at: number };
const board = (id: string) => {
  const b = get<BoardRow>('SELECT * FROM boards WHERE id = ?', id);
  if (!b) throw new HttpError(404, 'Generation not found');
  return b;
};
const itemOf = (id: string) => {
  const i = get<BoardItem>('SELECT * FROM board_items WHERE id = ?', id);
  if (!i) throw new HttpError(404, 'It is no longer in this generation');
  return i;
};
const folderOf = (id: string, boardId?: string) => {
  const f = get<BoardFolder>('SELECT * FROM board_folders WHERE id = ?', id);
  if (!f || (boardId && f.board_id !== boardId)) throw new HttpError(404, 'The folder is no longer in this generation');
  return f;
};
const dto = (i: BoardItem) => ({ ...i, options: JSON.parse(i.options), refs: JSON.parse(i.refs), started_at: startedAt(i.id) });
const Name = z.string().trim().min(1).max(100);
const FolderName = z.string().trim().min(1).max(60);
const CharacterName = z.string().trim().min(1).max(40).regex(/^[^@\n]+$/, 'A character name has no @');

boards.get('/', (_req, res) => {
  res.json(
    all(
      `SELECT b.id, b.name, b.updated_at, (SELECT count(*) FROM board_items i WHERE i.board_id = b.id AND i.status = 'done') AS items,
        (SELECT i.attachment_id FROM board_items i WHERE i.board_id = b.id AND i.status = 'done' AND i.kind = 'image' ORDER BY i.created_at DESC, i.rowid DESC LIMIT 1) AS cover
       FROM boards b ORDER BY b.updated_at DESC`,
    ),
  );
});
boards.get('/makers', (_req, res) => void res.json(makers()));

boards.post('/', (req, res) => {
  const { name } = z.object({ name: Name }).parse(req.body);
  const id = randomUUID();
  run('INSERT INTO boards (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', id, name, Date.now(), Date.now());
  res.json(board(id));
});
// its agent's chats, latest first: they show beside the board only, not among the user's other chats
const chatsOf = (id: string) => all<{ id: string; title: string; updated_at: number }>('SELECT id, title, updated_at FROM conversations WHERE board_id = ? ORDER BY updated_at DESC', id);
boards.get('/:id', (req, res) => void res.json({ board: board(req.params.id), items: boardItems(req.params.id).map(dto), folders: boardFolders(req.params.id), chats: chatsOf(req.params.id) }));
boards.patch('/:id', (req, res) => {
  board(req.params.id);
  const b = z.object({ name: Name.optional(), openFolder: z.string().nullable().optional(), notes: z.string().max(MAX_NOTES).optional() }).parse(req.body);
  if (b.name) run('UPDATE boards SET name = ? WHERE id = ?', b.name, req.params.id);
  if (b.notes !== undefined) run('UPDATE boards SET notes = ? WHERE id = ?', b.notes, req.params.id);
  if (b.openFolder !== undefined) run('UPDATE boards SET open_folder = ? WHERE id = ?', b.openFolder && folderOf(b.openFolder, req.params.id).id, req.params.id);
  res.json(board(req.params.id));
});
boards.delete('/:id', (req, res) => {
  const { id } = board(req.params.id);
  for (const c of chatsOf(id)) activeJob(c.id)?.ac.abort();
  const said = all<Pick<MessageRow, 'attachments_json' | 'steps_json' | 'content'>>('SELECT m.attachments_json, m.steps_json, m.content FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.board_id = ?', id);
  run('DELETE FROM conversations WHERE board_id = ?', id);
  dropItems(boardItems(id));
  run('DELETE FROM boards WHERE id = ?', id);
  dropUnusedAttachments([...attachmentIdsOf(said), ...shotIdsOf(said), ...contentUploadIdsOf(said)]);
  flushDeleted();
  res.json({ ok: true });
});

const Shared = { prompt: z.string().trim().min(1).max(4000), count: z.number().int().min(1).max(4), refs: z.array(z.string()).max(MAX_REFS).default([]) };
const MakeBody = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('image'), ...Shared, options: z.object({ aspect: z.enum(ALL_ASPECTS), size: z.enum(PICTURE_SIZES) }), edit: z.string().optional(), character: CharacterName.optional() }),
  z.object({ kind: z.literal('video'), ...Shared, options: z.object({ aspect: z.enum(VIDEO_ASPECTS), resolution: z.enum(RESOLUTIONS), seconds: z.number().int().min(1).max(MAX_SECONDS) }) }),
]);
boards.post('/:id/make', (req, res) => {
  board(req.params.id);
  const b = MakeBody.parse(req.body);
  if (b.kind === 'image' && b.character) freeName(req.params.id, b.character);
  res.json(make(req.params.id, b).map(dto));
});

// Pictures of the user's own, uploaded first (/uploads), put on the board to start from.
boards.post('/:id/pictures', (req, res) => {
  board(req.params.id);
  const { ids } = z.object({ ids: z.array(z.string()).min(1).max(10) }).parse(req.body);
  const files = ids.map((id) => get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', id));
  if (files.some((f) => !f?.mime.startsWith('image/'))) throw new HttpError(400, 'Only pictures can be added');
  const made = files.map((f) => {
    const id = randomUUID();
    run("INSERT INTO board_items (id, board_id, root_id, kind, prompt, options, refs, status, attachment_id, model, created_at, folder_id) VALUES (?, ?, ?, 'image', ?, '{}', '[]', 'done', ?, '', ?, ?)", id, req.params.id, id, f!.name, f!.id, Date.now(), openFolder(req.params.id));
    return dto(itemOf(id));
  });
  run('UPDATE boards SET updated_at = ? WHERE id = ?', Date.now(), req.params.id);
  res.json(made);
});

boards.post('/:id/folders', (req, res) => void res.json(newFolder(board(req.params.id).id, z.object({ name: FolderName }).parse(req.body).name)));
boards.patch('/folders/:id', (req, res) => {
  const f = folderOf(req.params.id);
  const { name } = z.object({ name: FolderName }).parse(req.body);
  freeFolder(f.board_id, name, f.id);
  run('UPDATE board_folders SET name = ? WHERE id = ?', name, f.id);
  res.json({ ...f, name });
});
// What is in it stays, straight on the board.
boards.delete('/folders/:id', (req, res) => {
  const f = folderOf(req.params.id);
  run('UPDATE board_items SET folder_id = NULL WHERE folder_id = ?', f.id);
  run('UPDATE boards SET open_folder = NULL WHERE open_folder = ?', f.id);
  run('DELETE FROM board_folders WHERE id = ?', f.id);
  res.json({ ok: true });
});

// Puts a picture or clip in a folder (null: out of it); or keeps a picture as a character (null: an ordinary one again).
// Both are for every version of it.
boards.patch('/items/:id', (req, res) => {
  const i = itemOf(req.params.id);
  const { character, folder } = z.object({ character: CharacterName.nullable().optional(), folder: z.string().nullable().optional() }).parse(req.body);
  if (folder !== undefined) moveItem(i, folder && folderOf(folder, i.board_id).id);
  if (character === undefined) return void res.json(dto(itemOf(i.id)));
  if (i.kind !== 'image') throw new HttpError(400, 'Only a picture can be a character');
  if (character) freeName(i.board_id, character, i.root_id);
  run('UPDATE board_items SET character = ? WHERE board_id = ? AND root_id = ?', character, i.board_id, i.root_id);
  res.json(dto(itemOf(i.id)));
});
boards.delete('/items/:id', (req, res) => {
  dropItems([itemOf(req.params.id)]);
  flushDeleted();
  res.json({ ok: true });
});
