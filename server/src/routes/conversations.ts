import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { all, get, run, type ConversationRow, type MessageRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { activeJob } from '../core/jobs.ts';
import { allMessages, attachmentIdsOf, dropUnusedAttachments, flushDeleted, getConversation, getMessage, setLeaf, view } from '../chat/store.ts';
import { getNotebook } from '../chat/notebooks.ts';
import { getProject } from '../chat/projects.ts';
import { children, descend } from '../chat/tree.ts';
import { AgentOptions, agentFolder } from '../agent/tools.ts';
import { awaitsDecision } from '../tools/index.ts';
import { dropSnapshots, hasGit, undo } from '../agent/snapshot.ts';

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
  if (b.agent && !b.agentDir && !b.agent.notebooks) throw new HttpError(400, 'Give the agent a folder to work in, or let it work on your notebooks');
  if (projectId) getProject(projectId);
  if (notebookId) getNotebook(notebookId);
  // an agent run has a folder, or '' when it works on the notebooks only; null is an ordinary chat
  const agentDir = b.agentDir ? agentFolder(b.agentDir) : b.agent ? '' : null;
  const id = randomUUID();
  const now = Date.now();
  run(
    'INSERT INTO conversations (id, title, project_id, notebook_id, agent_dir, agent_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, agentDir !== null ? 'New task' : 'New chat', projectId ?? null, notebookId ?? null, agentDir, agentDir !== null && b.agent ? JSON.stringify(b.agent) : null, now, now,
  );
  res.json(view(id));
});

// What the Agent page needs to know before a task: whether runs can be undone (git is there).
conversations.get('/agent-setup', async (_req, res) => void res.json({ git: await hasGit() }));

conversations.get('/:id', (req, res) => {
  res.json(view(req.params.id));
});

// Rename, or move into / out of a project (projectId null).
conversations.patch('/:id', (req, res) => {
  const b = z.object({ title: z.string().trim().min(1).max(200), projectId: z.string().min(1) }).partial().parse(req.body);
  const c = getConversation(req.params.id);
  // A project chat belongs to its project for good; only a plain chat can join one.
  if (b.projectId !== undefined && c.project_id && b.projectId !== c.project_id) throw new HttpError(400, 'A chat in a Trev stays in that Trev');
  if (b.projectId && c.notebook_id) throw new HttpError(400, 'A chat in a notebook stays in that notebook');
  if (b.projectId !== undefined && c.agent_dir !== null) throw new HttpError(400, 'An agent run stays on the Agent tab');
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
  const files = attachmentIdsOf(allMessages(req.params.id));
  run('DELETE FROM conversations WHERE id = ?', req.params.id);
  dropSnapshots(req.params.id); // an agent run's undo history; its folder stays as it is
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

// Deletes the message and everything below it.
messages.delete('/:id', (req, res) => {
  const m = getMessage(req.params.id);
  const below = `WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT messages.id FROM messages JOIN sub ON messages.parent_id = sub.id)`;
  const files = attachmentIdsOf(all<MessageRow>(`${below} SELECT attachments_json FROM messages WHERE id IN (SELECT id FROM sub)`, m.id));
  run(`${below} DELETE FROM messages WHERE id IN (SELECT id FROM sub)`, m.id);
  dropUnusedAttachments(files);
  flushDeleted();
  const msgs = allMessages(m.conversation_id);
  const sibling = children(msgs, m.parent_id).at(-1);
  setLeaf(m.conversation_id, sibling ? descend(msgs, sibling.id) : m.parent_id);
  res.json(view(m.conversation_id));
});
