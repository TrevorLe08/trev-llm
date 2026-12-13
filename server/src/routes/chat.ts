import { Router } from 'express';
import { z } from 'zod';
import { get, type ConversationRow, type ProviderRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { activeJob, addInbox, getJob, watch } from '../core/jobs.ts';
import { getProvider } from '../models/providers.ts';
import { settingsFor } from '../models/model-settings.ts';
import { generate } from '../chat/generate.ts';
import { estTokens } from '../chat/context.ts';
import { readable } from '../chat/notebooks.ts';
import { projectFiles } from '../chat/projects.ts';
import { SendBody, Settings } from '../chat/schema.ts';
import { allMessages, attachmentsOf, getConversation, getMessage, insertUser, loadAttachments } from '../chat/store.ts';
import { afterSummary, pathTo } from '../chat/tree.ts';
import { assertMayUse } from '../chat/privacy.ts';
import { checkPaidRequest } from '../chat/paid-guard.ts';
import { AUTO } from '../models/auto.ts';
import { stopHelper } from '../agent/sub.ts';

export const chat = Router();

function estimateChatPromptTokens(
  conv: ConversationRow,
  parentId: string | null,
  content: string,
  attachmentIds: string[],
  opts: { overview?: boolean; searchFirst?: boolean; systemPrompt?: string; providerId?: string; model?: string; tools?: boolean } = {},
): number {
  let total = estTokens(content);
  const sys = opts.systemPrompt ?? (opts.providerId && opts.model ? settingsFor(opts.providerId, opts.model).systemPrompt : '');
  if (sys) total += estTokens(sys);
  total += conv.agent_dir !== null ? 2500 : opts.tools !== false ? 500 : 0;
  if (parentId) {
    const history = pathTo(allMessages(conv.id), parentId);
    const { summary, rest } = afterSummary(history);
    if (summary) total += estTokens(summary);
    for (const m of rest) {
      total += estTokens(m.content) + estTokens(m.steps_json ?? '');
      if (m.role === 'user') {
        for (const f of loadAttachments(attachmentsOf(m).map((a) => a.id))) {
          total += f.mime.startsWith('image/') ? 1000 : estTokens(f.text ?? '');
        }
      }
    }
  }
  if (attachmentIds.length) {
    for (const f of loadAttachments(attachmentIds)) {
      total += f.mime.startsWith('image/') ? 1000 : estTokens(f.text ?? '');
    }
  }
  if (conv.project_id && conv.agent_dir === null) {
    for (const f of projectFiles(conv.project_id)) {
      if (f.ai) continue;
      total += f.mime.startsWith('image/') ? 1000 : estTokens(f.text ?? '');
    }
  }
  if (conv.notebook_id && conv.agent_dir === null && !opts.searchFirst) {
    const docs = readable(conv.notebook_id);
    const sum = docs.reduce((n, d) => n + estTokens(d.text ?? ''), 0);
    total += Math.min(sum, opts.overview ? 12_000 : 8_000);
  }
  return Math.round(total);
}

const isLocalProvider = (p: Pick<ProviderRow, 'location' | 'kind'>) => p.location === 'local' || p.kind === 'llamacpp';

// A conversation may switch freely between providers of the same privacy class (cloud <-> cloud, local <-> local).
// Switching across privacy classes (cloud <-> local) is blocked to preserve local-only guarantees; if the old
// provider was deleted, any allowed provider may continue. Local-only rules and Paid API guardrails apply on top.
function checkProvider(
  conv: ConversationRow,
  providerId: string,
  model?: string,
  paidOpts?: { kind?: 'chat' | 'compact'; estimatedTokens?: number; confirmLargePrompt?: boolean },
) {
  const provider = getProvider(providerId);
  assertMayUse(provider, conv);
  if (!conv.provider_id || conv.provider_id === providerId) {
    checkPaidRequest(provider, {
      kind: paidOpts?.kind ?? 'chat',
      conversationId: conv.id,
      isAuto: model === AUTO,
      isExplicit: true,
      estimatedTokens: paidOpts?.estimatedTokens,
      confirmLargePrompt: paidOpts?.confirmLargePrompt,
      peekBypass: true,
    });
    return;
  }
  const old = get<ProviderRow>('SELECT * FROM providers WHERE id = ?', conv.provider_id);
  if (old && isLocalProvider(old) !== isLocalProvider(provider)) {
    throw new HttpError(
      400,
      `This chat uses ${isLocalProvider(old) ? 'local' : 'cloud'} providers ("${old.name}") and cannot switch to a ${isLocalProvider(provider) ? 'local' : 'cloud'} provider ("${provider.name}"). Start a new chat instead.`,
    );
  }
  checkPaidRequest(provider, {
    kind: paidOpts?.kind ?? 'chat',
    conversationId: conv.id,
    isAuto: model === AUTO,
    isExplicit: true,
    estimatedTokens: paidOpts?.estimatedTokens,
    confirmLargePrompt: paidOpts?.confirmLargePrompt,
    peekBypass: true,
  });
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
  checkProvider(conv, b.providerId, b.model, {
    kind: 'chat',
    estimatedTokens: estimateChatPromptTokens(conv, conv.leaf_id, b.content, b.attachmentIds, b),
    confirmLargePrompt: b.confirmLargePrompt,
  });
  checkAttachments(conv, b.attachmentIds);
  const userId = insertUser(conv, conv.leaf_id, b.content, b.attachmentIds);
  await generate(res, conv, userId, b);
});

// /compact: the model summarizes the chat up to its current end; later replies send the summary instead.
chat.post('/conversations/:id/compact', async (req, res) => {
  const b = Settings.extend({ instructions: z.string().max(10_000).default('') }).parse(req.body);
  const conv = getConversation(req.params.id);
  idle(conv);
  checkProvider(conv, b.providerId, b.model, {
    kind: 'compact',
    estimatedTokens: estimateChatPromptTokens(conv, conv.leaf_id, b.instructions, [], b),
    confirmLargePrompt: b.confirmLargePrompt,
  });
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
  const parentId = m.role === 'user' ? m.id : m.parent_id!;
  checkProvider(conv, s.providerId, s.model, {
    kind: m.role === 'summary' ? 'compact' : 'chat',
    estimatedTokens: estimateChatPromptTokens(conv, parentId, '', [], s),
    confirmLargePrompt: s.confirmLargePrompt,
  });
  if (m.role === 'summary' && !m.parent_id) throw new HttpError(400, 'The messages this summary replaced were deleted, so it cannot be written again');
  // an auto-summary sits between turns: writing it again as /compact would delete later turns
  if (m.role === 'summary' && m.stats_json && JSON.parse(m.stats_json).auto) throw new HttpError(400, 'This summary was made automatically between turns, so it cannot be written again');
  await generate(res, conv, parentId, s, m.role === 'summary' ? { instructions: '' } : undefined);
});

// Editing a user message adds a sibling branch and answers it; the original stays reachable.
chat.post('/messages/:id/edit', async (req, res) => {
  const b = SendBody.parse(req.body);
  const m = getMessage(req.params.id);
  if (m.role !== 'user') throw new HttpError(400, 'Only your own messages can be edited and resent');
  const conv = getConversation(m.conversation_id);
  idle(conv);
  checkProvider(conv, b.providerId, b.model, {
    kind: 'chat',
    estimatedTokens: estimateChatPromptTokens(conv, m.parent_id, b.content, b.attachmentIds, b),
    confirmLargePrompt: b.confirmLargePrompt,
  });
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

// The user's Stop for one subagent of a run (its id, from the Helpers tab): it ends with what it has, the run goes on.
chat.post('/helpers/:id/stop', (req, res) => {
  if (!stopHelper(req.params.id)) throw new HttpError(409, 'That subagent is not working any more');
  res.json({ ok: true });
});

// A message to an agent run while it works (reply `id`): it reads it before its next step, without being stopped.
chat.post('/messages/:id/say', (req, res) => {
  const { content } = z.object({ content: z.string().trim().min(1).max(20_000) }).parse(req.body);
  const job = getJob(req.params.id);
  if (!job) throw new HttpError(409, 'The run has ended: send it as a new message');
  if (getConversation(job.conversationId).agent_dir === null) throw new HttpError(400, 'Only an agent run takes messages while it works');
  addInbox(job, content);
  res.json({ ok: true });
});
