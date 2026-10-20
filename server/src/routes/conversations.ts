import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { all, get, run, type ConversationRow, type MessageRow } from '../db.ts';
import { HttpError } from '../http.ts';
import { activeJob } from '../jobs.ts';
import { children, descend, pathTo } from '../tree.ts';

export const conversations = Router();
export const messages = Router();

export const getConversation = (id: string) => {
  const c = get<ConversationRow>('SELECT * FROM conversations WHERE id = ?', id);
  if (!c) throw new HttpError(404, 'Chat not found');
  return c;
};

export const getMessage = (id: string) => {
  const m = get<MessageRow>('SELECT * FROM messages WHERE id = ?', id);
  if (!m) throw new HttpError(404, 'Message not found');
  return m;
};

export const allMessages = (conversationId: string) =>
  all<MessageRow>('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid', conversationId);

const toConversation = (c: ConversationRow) => ({ ...c, params: JSON.parse(c.params_json), params_json: undefined });

// The visible branch, each message carrying its sibling ids for the "< 2/3 >" switcher.
export function view(id: string) {
  const c = getConversation(id);
  const msgs = allMessages(id);
  return {
    conversation: toConversation(c),
    messages: pathTo(msgs, c.leaf_id).map(({ attachments_json, stats_json, steps_json, ...m }) => ({
      ...m,
      attachments: JSON.parse(attachments_json),
      stats: stats_json ? JSON.parse(stats_json) : null,
      steps: steps_json ? JSON.parse(steps_json) : null,
      siblings: children(msgs, m.parent_id).map((s) => s.id),
    })),
    active: activeJob(id)?.id ?? null, // assistant message still being generated; the client re-attaches to it
  };
}

export const setLeaf = (conversationId: string, leafId: string | null) =>
  run('UPDATE conversations SET leaf_id = ?, updated_at = ? WHERE id = ?', leafId, Date.now(), conversationId);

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
  res.json(rows.map(({ id, title, model, updated_at }) => ({ id, title, model, updated_at, active: !!activeJob(id) })));
});

conversations.post('/', (_req, res) => {
  const id = randomUUID();
  const now = Date.now();
  run('INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)', id, 'New chat', now, now);
  res.json(view(id));
});

conversations.get('/:id', (req, res) => {
  res.json(view(req.params.id));
});

conversations.patch('/:id', (req, res) => {
  const { title } = z.object({ title: z.string().trim().min(1).max(200) }).parse(req.body);
  run('UPDATE conversations SET title = ? WHERE id = ?', title, getConversation(req.params.id).id);
  res.json(view(req.params.id));
});

conversations.delete('/:id', (req, res) => {
  // shortcut: uploaded files stay in data/uploads after their chat is deleted; add cleanup if disk use matters.
  activeJob(req.params.id)?.ac.abort();
  run('DELETE FROM conversations WHERE id = ?', req.params.id);
  res.json({ ok: true });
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
  run(
    `WITH RECURSIVE sub(id) AS (SELECT ? UNION ALL SELECT messages.id FROM messages JOIN sub ON messages.parent_id = sub.id)
     DELETE FROM messages WHERE id IN (SELECT id FROM sub)`,
    m.id,
  );
  const msgs = allMessages(m.conversation_id);
  const sibling = children(msgs, m.parent_id).at(-1);
  setLeaf(m.conversation_id, sibling ? descend(msgs, sibling.id) : m.parent_id);
  res.json(view(m.conversation_id));
});
