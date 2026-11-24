import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { all, get, run, type ConversationRow, type MessageRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { activeJob } from '../core/jobs.ts';
import { allMessages, attachmentIdsOf, dropUnusedAttachments, flushDeleted, getConversation, getMessage, setLeaf, shotIdsOf, view } from '../chat/store.ts';
import { closeBrowser } from '../agent/browser.ts';
import { getNotebook } from '../chat/notebooks.ts';
import { getProject } from '../chat/projects.ts';
import { children, descend } from '../chat/tree.ts';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { AgentOptions, agentFolder, agentOptions, inDir, readText, walk } from '../agent/tools.ts';
import { awaitsDecision } from '../tools/index.ts';
import { dropSnapshots, hasGit, review, undo } from '../agent/snapshot.ts';
import { jobsIn, stopBackground } from '../agent/background.ts';
import { nativeEvents, pageState, setNative, still, UserInput, userInput, watchPage } from '../agent/browser.ts';

export const conversations = Router();
export const messages = Router();

conversations.get('/', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const rows = q
    ? all<ConversationRow>(
        `SELECT * FROM conversations c WHERE title LIKE ?1
         OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.content LIKE ?1)
         ORDER BY updated_at DESC`,
        `%${q}%`,
      )
    : all<ConversationRow>('SELECT * FROM conversations ORDER BY updated_at DESC');
  res.json(rows.map(({ id, title, model, project_id, notebook_id, agent_dir, leaf_id, updated_at }) => ({ id, title, model, project_id, notebook_id, agent_dir, updated_at, active: !!activeJob(id), waiting: agent_dir !== null ? waiting(id, leaf_id) : undefined })));
});

// An agent run that needs the user: a call waiting for Allow / Deny, or a question it asked with ask_user.
function waiting(id: string, leafId: string | null): 'approval' | 'reply' | undefined {
  const job = activeJob(id);
  if (job) return awaitsDecision(job.id) ? 'approval' : undefined;
  const stats = leafId ? get<{ stats_json: string | null }>('SELECT stats_json FROM messages WHERE id = ?', leafId)?.stats_json : null;
  return stats && JSON.parse(stats).finishReason === 'ask' ? 'reply' : undefined;
}

conversations.post('/', (req, res) => {
  const b = z
    .object({ projectId: z.string().min(1).optional(), notebookId: z.string().min(1).optional(), agentDir: z.string().trim().min(1).max(1000).optional(), agent: AgentOptions.optional() })
    .parse(req.body ?? {});
  const { projectId, notebookId } = b;
  // an agent run may read one notebook or one Trev besides its folder
  if (projectId && notebookId) throw new HttpError(400, 'A chat is in a Trev or a notebook, not both');
  if (projectId) getProject(projectId);
  if (notebookId) getNotebook(notebookId);
  // an agent run has a folder, or '' when it has none (it works in the app: its notebooks, Trevs, Help); null is an ordinary chat
  const agentDir = b.agentDir ? agentFolder(b.agentDir) : b.agent ? '' : null;
  const id = randomUUID();
  const now = Date.now();
  run(
    'INSERT INTO conversations (id, title, project_id, notebook_id, agent_dir, agent_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, agentDir !== null ? 'New task' : 'New chat', projectId ?? null, notebookId ?? null, agentDir, agentDir !== null && b.agent ? JSON.stringify(b.agent) : null, now, now,
  );
  res.json(view(id));
});

// The desktop app's browser (desktop/src-tauri: a webview over the browser view): its DevTools port on this computer,
// which the chats' browsers then open in instead of a headless one.
conversations.post('/native-browser', (req, res) => {
  setNative(z.object({ port: z.number().int().min(1024).max(65535) }).parse(req.body).port);
  res.json({ ok: true });
});

// What the desktop app's page is to do for the agent's browser (make or close a tab's webview, a shortcut pressed in a
// tab), as it comes: the page asks again as soon as it has an answer.
conversations.get('/native-browser-events', async (req, res) => {
  const ac = new AbortController();
  req.on('close', () => ac.abort());
  const events = await nativeEvents();
  if (!res.writableEnded && !ac.signal.aborted) res.json(events);
});

// What the Agent page needs to know before a task: whether runs can be undone (git is there).
conversations.get('/agent-setup', async (_req, res) => void res.json({ git: await hasGit() }));

conversations.get('/:id', (req, res) => {
  res.json(view(req.params.id));
});

// Rename, move into / out of a project (projectId null), or update an agent run's approval mode.
conversations.patch('/:id', (req, res) => {
  const b = z
    .object({ title: z.string().trim().min(1).max(200), projectId: z.string().min(1), approval: AgentOptions.shape.approval })
    .partial()
    .parse(req.body);
  const c = getConversation(req.params.id);
  // A project chat belongs to its project for good; only a plain chat can join one.
  if (b.projectId !== undefined && c.project_id && b.projectId !== c.project_id) throw new HttpError(400, 'A chat in a Trev stays in that Trev');
  if (b.projectId && c.notebook_id) throw new HttpError(400, 'A chat in a notebook stays in that notebook');
  if (b.projectId !== undefined && c.agent_dir !== null) throw new HttpError(400, 'An agent run stays on the Agent tab');
  if (b.approval !== undefined) {
    if (c.agent_dir === null) throw new HttpError(400, 'Only an agent run has an approval mode');
    run('UPDATE conversations SET agent_json = ? WHERE id = ?', JSON.stringify({ ...agentOptions(c.agent_json), approval: b.approval }), c.id);
  }
  if (b.title !== undefined) run('UPDATE conversations SET title = ? WHERE id = ?', b.title, c.id);
  if (b.projectId) {
    // a chat already answered by a cloud model can't join a local-only project: its history has left the computer
    const p = getProject(b.projectId);
    const cloud = c.provider_id && get('SELECT 1 FROM providers WHERE id = ? AND location = ?', c.provider_id, 'cloud');
    if (p.local_only && cloud) throw new HttpError(400, `"${p.name}" is local only, and this chat already uses a cloud provider`);
  }
  if (b.projectId !== undefined) run('UPDATE conversations SET project_id = ? WHERE id = ?', b.projectId, c.id);
  res.json(view(req.params.id));
});

// Deletes the chat with its files (unless another chat or a project still uses them).
conversations.delete('/:id', (req, res) => {
  activeJob(req.params.id)?.ac.abort();
  const msgs = allMessages(req.params.id);
  const files = [...attachmentIdsOf(msgs), ...shotIdsOf(msgs)];
  run('DELETE FROM conversations WHERE id = ?', req.params.id);
  dropSnapshots(req.params.id); // an agent run's undo history; its folder stays as it is
  void closeBrowser(req.params.id).catch(() => undefined); // its page (the desktop app's hidden webview has no idle timeout)
  dropUnusedAttachments(files);
  flushDeleted();
  res.json({ ok: true });
});

// An agent run: undoes what reply `messageId` and every later one did to the folder (`paths`: just those files).
conversations.post('/:id/undo', async (req, res) => {
  const { messageId, paths } = z.object({ messageId: z.string(), paths: z.array(z.string().min(1)).min(1).max(1000).optional() }).parse(req.body);
  const c = getConversation(req.params.id);
  if (!c.agent_dir) throw new HttpError(400, 'Only an agent run with a folder can be undone');
  if (activeJob(c.id)) throw new HttpError(409, 'Stop the run first');
  if (!allMessages(c.id).some((m) => m.id === messageId && m.role === 'assistant')) throw new HttpError(404, 'Reply not found');
  res.json(await undo(c.id, c.agent_dir, messageId, paths));
});

// The page the run's agent works on, live (agent/browser.ts): pictures one after another, which an <img> shows as they
// come (multipart/x-mixed-replace); it ends when the page closes. 404 when none is open.
conversations.get('/:id/browser', (req, res) => {
  const c = getConversation(req.params.id);
  const stop = watchPage(c.id, (frame) => {
    if (res.writableEnded) return;
    if (!frame) return void res.end();
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=frame', 'Cache-Control': 'no-store' });
    if (res.writableNeedDrain) return; // a slow view skips pictures rather than piling them up
    res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`);
    res.write(frame);
    res.write('\r\n');
  });
  if (!stop) throw new HttpError(404, 'No page is open');
  req.on('close', stop);
});

// The page as a picture, for the desktop view to show while the app draws over the webview's place.
conversations.get('/:id/browser/still', async (req, res) => {
  const picture = await still(getConversation(req.params.id).id);
  if (!picture) throw new HttpError(404, 'No page is open');
  res.type('jpeg').set('Cache-Control', 'no-store').send(picture);
});

// Where that page is now, for the view's address bar.
conversations.get('/:id/browser/page', async (req, res) => void res.json(await pageState(getConversation(req.params.id).id)));

// The user clicks, types, scrolls or opens an address in the browser view: done on the same page the agent uses.
conversations.post('/:id/browser/input', async (req, res) => {
  const c = getConversation(req.params.id);
  if (c.agent_dir === null) throw new HttpError(400, 'Only an agent run has a browser');
  const input = UserInput.parse(req.body);
  // one pair of hands at a time: while a run goes on the page is the agent's (the view's size still follows the view)
  if (!['size', 'hold', 'release', 'thinking'].includes(input.kind) && activeJob(c.id)) throw new HttpError(409, 'The agent is using the page: wait for it, or press Stop');
  try {
    await userInput(c.id, c.agent_dir || null, input);
    res.json({});
  } catch (err) {
    throw new HttpError(400, (err as Error).message);
  }
});

// An agent run's folder, or a 400: the routes below are only for a run that has one.
function folderOf(id: string) {
  const c = getConversation(id);
  if (!c.agent_dir) throw new HttpError(400, 'Only an agent run with a folder has files');
  return { c, dir: c.agent_dir };
}
const MAX_TREE = 5000; // entries of the folder's tree sent to the page
const PICTURE: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.ico': 'image/x-icon' };

// Review: what differs in the folder now from before reply `from` (default: the first one with a snapshot), which is
// what Undo of that reply takes back; with `path`, that file's diff too.
conversations.get('/:id/changes', async (req, res) => {
  const { c, dir } = folderOf(req.params.id);
  const q = z.object({ from: z.string().min(1).optional(), path: z.string().min(1).max(1000).optional() }).parse(req.query);
  const replies = view(c.id).messages.filter((m) => m.role === 'assistant').map((m) => m.id);
  res.json(await review(c.id, dir, replies, q.from, q.path));
});

// The folder's files and folders (folders end with /), without what is inside dependency and build folders.
conversations.get('/:id/files', (req, res) => {
  const { dir } = folderOf(req.params.id);
  if (!existsSync(dir)) throw new HttpError(404, `The folder ${dir} is no longer there`);
  const files = walk(dir, dir, MAX_TREE);
  res.json({ files, more: files.length >= MAX_TREE });
});

// The commands the agent left running in the folder (run_command with background), and Stop for one.
conversations.get('/:id/background', (req, res) => {
  res.json(jobsIn(folderOf(req.params.id).dir));
});
conversations.post('/:id/background/:job/stop', async (req, res) => {
  const { dir } = folderOf(req.params.id);
  try {
    await stopBackground(dir, req.params.job);
  } catch (err) {
    throw new HttpError(404, (err as Error).message);
  }
  res.json({ ok: true });
});

// One file of the folder: its text, or with `raw` the picture itself (only pictures: a page or an SVG served from here
// would run its scripts as the app).
conversations.get('/:id/file', (req, res) => {
  const { dir } = folderOf(req.params.id);
  const q = z.object({ path: z.string().min(1).max(1000), raw: z.string().optional() }).parse(req.query);
  try {
    const file = inDir(dir, q.path);
    if (q.raw === undefined) return void res.json({ text: readText(file) });
    const type = PICTURE[path.extname(file).toLowerCase()];
    if (!type || !existsSync(file)) throw new Error('Not a picture of the folder');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(type).sendFile(file, { dotfiles: 'allow' });
  } catch (err) {
    throw new HttpError(400, (err as Error).message.replace(/: call ws_list$/, '')); // readText's hint to the model
  }
});

// Switch branch: show `messageId` and follow its newest descendants.
conversations.put('/:id/leaf', (req, res) => {
  const { messageId } = z.object({ messageId: z.string() }).parse(req.body);
  const c = getConversation(req.params.id);
  const msgs = allMessages(c.id);
  if (!msgs.some((m) => m.id === messageId)) throw new HttpError(404, 'Message not found');
  setLeaf(c.id, descend(msgs, messageId));
  res.json(view(c.id));
});

// In-place edit (used for assistant replies; user edits create a branch via /edit).
messages.patch('/:id', (req, res) => {
  const { content } = z.object({ content: z.string().max(1_000_000) }).parse(req.body);
  const m = getMessage(req.params.id);
  run('UPDATE messages SET content = ?, steps_json = NULL WHERE id = ?', content, m.id); // an edited tool reply becomes plain text
  res.json(view(m.conversation_id));
});

// Deletes the message and everything below it. In an agent run with a folder the folder goes back too, to how it was
// before the first reply deleted (files=keep: the folder is left as it is). `undone` says what happened to the files.
messages.delete('/:id', async (req, res) => {
  const m = getMessage(req.params.id);
  const below = `WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT messages.id FROM messages JOIN sub ON messages.parent_id = sub.id)`;
  const c = getConversation(m.conversation_id);
  let undone: { restored: string[]; removed: string[]; kept: string[] } | { skipped: string } | undefined;
  if (c.agent_dir && req.query.files !== 'keep') {
    if (activeJob(c.id)) throw new HttpError(409, 'Stop the run first');
    const gone = all<Pick<MessageRow, 'id' | 'role' | 'created_at'>>(`${below} SELECT id, role, created_at FROM messages WHERE id IN (SELECT id FROM sub)`, m.id);
    const first = gone.filter((x) => x.role === 'assistant').sort((a, b) => a.created_at - b.created_at)[0]; // its snapshot is the folder before all of them
    // a reply kept in another branch that ran later: going back would take its work away too
    const later = first && allMessages(c.id).some((x) => x.role === 'assistant' && x.created_at > first.created_at && !gone.some((g) => g.id === x.id));
    if (later) undone = { skipped: 'a later run in another branch of this chat is kept, so the folder was left as it is (the Files tab can still undo)' };
    else if (first) undone = await undo(c.id, c.agent_dir, first.id).catch((err: Error) => ({ skipped: err.message }));
  }
  const rows = all<MessageRow>(`${below} SELECT attachments_json, steps_json FROM messages WHERE id IN (SELECT id FROM sub)`, m.id);
  const files = [...attachmentIdsOf(rows), ...shotIdsOf(rows)];
  run(`${below} DELETE FROM messages WHERE id IN (SELECT id FROM sub)`, m.id);
  dropUnusedAttachments(files);
  flushDeleted();
  const msgs = allMessages(m.conversation_id);
  const sibling = children(msgs, m.parent_id).at(-1);
  setLeaf(m.conversation_id, sibling ? descend(msgs, sibling.id) : m.parent_id);
  res.json({ ...view(m.conversation_id), undone });
});
