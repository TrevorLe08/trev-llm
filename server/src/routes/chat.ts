import { Router } from 'express';
import { z } from 'zod';
import { get, type ConversationRow, type ProviderRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { activeJob, getJob, watch } from '../core/jobs.ts';
import { getProvider } from '../models/providers.ts';
import { generate } from '../chat/generate.ts';
import { SendBody, Settings } from '../chat/schema.ts';
import { allMessages, attachmentsOf, getConversation, getMessage, insertUser } from '../chat/store.ts';
import { afterSummary, pathTo } from '../chat/tree.ts';
import { assertMayUse } from '../chat/privacy.ts';

export const chat = Router();

// A conversation stays on the provider it started with (mixing them re-sends the whole history to another backend).
// Only if that provider was deleted may the chat move on. Local-only rules apply on top (see privacy.ts).
function checkProvider(conv: ConversationRow, providerId: string) {
  assertMayUse(getProvider(providerId), conv);
  if (!conv.provider_id || conv.provider_id === providerId) return;
  const old = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', conv.provider_id);
  if (old) throw new HttpError(400, `This chat uses provider "${old.name}". Start a new chat to use another provider.`);
}

// Chats in a project or notebook take no attachments: files belong to it. An edit may keep those its original had.
// One reply at a time in a chat: a second one would branch from the same place and both would set its end.
function idle(conv: ConversationRow) {
  if (activeJob(conv.id)) throw new HttpError(409, 'A reply is still being written in this chat: wait for it or stop it first');
}

function checkAttachments(conv: ConversationRow, ids: string[], kept: string[] = []) {
  if (!ids.some((id) => !kept.includes(id))) return;
  if (conv.project_id) throw new HttpError(400, 'Chats in a Trev take no attachments: add the file to the Trev instead');
  if (conv.notebook_id) throw new HttpError(400, 'Chats in a notebook take no attachments: add the file as a source instead');
}

chat.post('/conversations/:id/messages', async (req, res) => {
  const b = SendBody.parse(req.body);
  const conv = getConversation(req.params.id);
  idle(conv);
  checkProvider(conv, b.providerId);
  checkAttachments(conv, b.attachmentIds);
  const userId = insertUser(conv, conv.leaf_id, b.content, b.attachmentIds);
  await generate(res, conv, userId, b);
});

// /compact: the model summarizes the chat up to its current end; later replies send the summary instead.
chat.post('/conversations/:id/compact', async (req, res) => {
  const b = Settings.extend({ instructions: z.string().max(10_000).default('') }).parse(req.body);
  const conv = getConversation(req.params.id);
  idle(conv);
  checkProvider(conv, b.providerId);
  const { rest } = afterSummary(pathTo(allMessages(conv.id), conv.leaf_id));
  if (!rest.length) throw new HttpError(400, 'Nothing new to compact yet');
  await generate(res, conv, conv.leaf_id!, b, { instructions: b.instructions.trim() });
});

// On an assistant message: new sibling answer. On a user message (e.g. after a failed reply): answer it.
// On a summary: write it again.
chat.post('/messages/:id/regenerate', async (req, res) => {
  const s = Settings.parse(req.body);
  const m = getMessage(req.params.id);
  const conv = getConversation(m.conversation_id);
  idle(conv);
  checkProvider(conv, s.providerId);
  if (m.role === 'summary' && !m.parent_id) throw new HttpError(400, 'The messages this summary replaced were deleted, so it cannot be written again');
  // an agent's own summary sits between runs: writing it again as /compact would delete the runs after it
  if (m.role === 'summary' && m.stats_json && JSON.parse(m.stats_json).auto) throw new HttpError(400, 'This summary was made by the agent between runs, so it cannot be written again');
  await generate(res, conv, m.role === 'user' ? m.id : m.parent_id!, s, m.role === 'summary' ? { instructions: '' } : undefined);
});

// Editing a user message adds a sibling branch and answers it; the original stays reachable.
chat.post('/messages/:id/edit', async (req, res) => {
  const b = SendBody.parse(req.body);
  const m = getMessage(req.params.id);
  if (m.role !== 'user') throw new HttpError(400, 'Only your own messages can be edited and resent');
  const conv = getConversation(m.conversation_id);
  idle(conv);
  checkProvider(conv, b.providerId);
  checkAttachments(conv, b.attachmentIds, attachmentsOf(m).map((a) => a.id));
  const userId = insertUser(conv, m.parent_id, b.content, b.attachmentIds);
  await generate(res, conv, userId, b);
});

// Follow a reply that is still being generated (after a reload or coming back to the chat): replays it, then goes live.
chat.get('/messages/:id/stream', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) throw new HttpError(404, 'This reply has already finished');
  watch(job, res);
});

chat.post('/messages/:id/stop', (req, res) => {
  getJob(req.params.id)?.ac.abort();
  res.json({ ok: true });
});

// A message to an agent run while it works (reply `id`): it reads it before its next step, without being stopped.
chat.post('/messages/:id/say', (req, res) => {
  const { content } = z.object({ content: z.string().trim().min(1).max(20_000) }).parse(req.body);
  const job = getJob(req.params.id);
  if (!job) throw new HttpError(409, 'The run has ended: send it as a new message');
  if (getConversation(job.conversationId).agent_dir === null) throw new HttpError(400, 'Only an agent run takes messages while it works');
  job.inbox.push(content);
  res.json({ ok: true });
});
