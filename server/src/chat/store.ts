import { randomUUID } from 'node:crypto';
import { parseWorktrees, withWorktrees } from '../agent/worktree.ts';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { UPLOAD_DIR, all, db, get, run, type AgentProjectRow, type AttachmentRow, type ConversationRow, type MessageRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { activeJob } from '../core/jobs.ts';
import { waitOf } from '../agent/waits.ts';
import { children, pathTo } from './tree.ts';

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

const toConversation = (c: ConversationRow) => {
  const proj = c.agent_project_id ? get<Pick<AgentProjectRow, 'name' | 'dirs_json'>>('SELECT name, dirs_json FROM agent_projects WHERE id = ?', c.agent_project_id) : undefined;
  let dirs: string[] = [];
  if (proj) {
    try {
      const parsed = JSON.parse(proj.dirs_json);
      if (Array.isArray(parsed)) dirs = parsed.filter((d): d is string => typeof d === 'string' && !!d.trim());
    } catch {
      dirs = [];
    }
  }
  if (!dirs.length && c.agent_dir) dirs = [c.agent_dir];
  // the folders as the run works in them: its worktrees, when it has them
  return { ...c, params: JSON.parse(c.params_json), params_json: undefined, agent_dirs: withWorktrees(dirs, c.agent_worktrees), agent_worktrees: parseWorktrees(c.agent_worktrees), agent_project_name: proj?.name ?? null };
};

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
    waiting: waitOf(id), // a run parked on a background command (command_wait): it goes on by itself
  };
}

export const setLeaf = (conversationId: string, leafId: string | null) =>
  run('UPDATE conversations SET leaf_id = ?, updated_at = ? WHERE id = ?', leafId, Date.now(), conversationId);

export const attachmentsOf = (m: Pick<MessageRow, 'attachments_json'>): { id: string }[] => JSON.parse(m.attachments_json);

// Ids of the files attached anywhere in these messages.
export const attachmentIdsOf = (rows: Pick<MessageRow, 'attachments_json'>[]) => [...new Set(rows.flatMap((r) => attachmentsOf(r).map((a) => a.id)))];

// Ids of the pictures agent steps kept of the page (a call's `shot`): uploads too, deleted with their messages.
export const shotIdsOf = (rows: Pick<MessageRow, 'steps_json'>[]) => rows.flatMap((r) => [...(r.steps_json ?? '').matchAll(/"shot":"([\w-]+)"/g)].map((x) => x[1]));

// Ids of uploads embedded directly inside message Markdown (e.g. ![diagram](/api/uploads/<id>)).
export const contentUploadIdsOf = (rows: Pick<MessageRow, 'content'>[]) => [
  ...new Set(rows.flatMap((r) => [...(r.content ?? '').matchAll(/\/api\/uploads\/([\w-]+)/g)].map((x) => x[1]))),
];

// Deletes uploads that no message or project uses any more: the row (with the text read from the file) and the file.
export const attachmentUsed = (id: string) =>
  !!(
    get('SELECT 1 FROM messages WHERE attachments_json LIKE ?', `%"${id}"%`) ||
    get('SELECT 1 FROM messages WHERE steps_json LIKE ?', `%"shot":"${id}"%`) ||
    get('SELECT 1 FROM messages WHERE content LIKE ?', `%/api/uploads/${id}%`) ||
    get('SELECT 1 FROM project_files WHERE attachment_id = ?', id) ||
    get('SELECT 1 FROM file_versions WHERE attachment_id = ?', id) ||
    get('SELECT 1 FROM notebook_sources WHERE attachment_id = ?', id) ||
    get('SELECT 1 FROM source_images WHERE image_id = ?', id) ||
    get('SELECT 1 FROM board_items WHERE attachment_id = ?', id)
  );
export function dropUnusedAttachments(ids: string[]) {
  for (const id of ids) {
    if (attachmentUsed(id)) continue;
    const pictures = all<{ image_id: string }>('SELECT image_id FROM source_images WHERE attachment_id = ?', id).map((p) => p.image_id); // go with their document
    for (const gone of [id, ...pictures]) {
      run('DELETE FROM attachments WHERE id = ?', gone);
      rmSync(path.join(UPLOAD_DIR, gone), { force: true });
    }
  }
}

// After /compact: the summary stands in for the whole chat, so every other message (every branch) is deleted and the
// summary becomes the first one. Files the AI made in those replies move onto the summary, so they stay downloadable.
export function keepOnlySummary(conversationId: string, summaryId: string) {
  const others = allMessages(conversationId).filter((m) => m.id !== summaryId);
  const made = new Map(others.filter((m) => m.role === 'assistant' || m.role === 'summary').flatMap((m) => attachmentsOf(m).map((a) => [a.id, a])));
  run('DELETE FROM messages WHERE conversation_id = ? AND id != ?', conversationId, summaryId);
  run('UPDATE messages SET parent_id = NULL, attachments_json = ? WHERE id = ?', JSON.stringify([...made.values()]), summaryId);
  dropUnusedAttachments([...attachmentIdsOf(others), ...shotIdsOf(others), ...contentUploadIdsOf(others)]);
  flushDeleted();
}

// After a delete: write the overwritten pages back (secure_delete) and empty the write-ahead log, so deleted chats
// don't linger in it.
export const flushDeleted = () => db.exec('PRAGMA wal_checkpoint(TRUNCATE)');

// Uploads picked in the chat box but never sent are dropped after a day.
export const unsentUploads = () => all<{ id: string }>('SELECT id FROM attachments WHERE created_at < ?', Date.now() - 24 * 3600_000).map((a) => a.id);
export const sweepUnsentUploads = () => dropUnusedAttachments(unsentUploads());

export function loadAttachments(ids: string[]) {
  ids = [...new Set(ids)]; // the same file twice is one file, not a missing one
  if (!ids.length) return [];
  const rows = all<AttachmentRow>(`SELECT * FROM attachments WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  if (rows.length !== ids.length) throw new HttpError(400, 'Attachment not found');
  return rows;
}

// The title a chat gets from its first message; one still equal to it was not renamed by hand (chat/titles.ts).
export const defaultTitle = (content: string, files: { name: string }[]) => (content.trim().split('\n')[0] || files[0]?.name || '').slice(0, 50);

export function insertUser(conv: ConversationRow, parentId: string | null, content: string, attachmentIds: string[]) {
  const files = loadAttachments(attachmentIds).map(({ id, name, mime }) => ({ id, name, mime }));
  if (!content.trim() && !files.length) throw new HttpError(400, 'Empty message');
  const id = randomUUID();
  run(
    'INSERT INTO messages (id, conversation_id, parent_id, role, content, attachments_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, conv.id, parentId, 'user', content, JSON.stringify(files), Date.now(),
  );
  if (!parentId) run('UPDATE conversations SET title = ? WHERE id = ?', defaultTitle(content, files), conv.id);
  return id;
}

export interface StoredCallLike {
  id?: string;
  name?: string;
  args?: string;
  status?: string;
  result?: string;
  sub?: { id?: string; steps?: StoredCallLike[] };
}

export function updateAgentHidden(conversationId: string, kind: 'hiddenCommands' | 'hiddenHelpers', addIds: string[]): string[] {
  const row = get<Pick<ConversationRow, 'id' | 'agent_json'>>('SELECT id, agent_json FROM conversations WHERE id = ?', conversationId);
  if (!row) return [];
  let obj: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.agent_json || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed as Record<string, unknown>;
  } catch {
    obj = {};
  }
  const prev = Array.isArray(obj[kind]) ? obj[kind].map(String) : [];
  const next = [...new Set([...prev, ...addIds.map((x) => x.trim()).filter(Boolean)])];
  obj[kind] = next;
  run('UPDATE conversations SET agent_json = ? WHERE id = ?', JSON.stringify(obj), conversationId);
  return next;
}

function conversationCalls(conversationId: string, opts?: { excludeReplyId?: string; extraCalls?: StoredCallLike[] }): StoredCallLike[] {
  const byId = new Map<string, StoredCallLike>();
  for (const m of allMessages(conversationId)) {
    if (m.id === opts?.excludeReplyId || m.role !== 'assistant' || !m.steps_json) continue;
    try {
      const rounds = JSON.parse(m.steps_json) as { calls?: StoredCallLike[] }[];
      for (const r of rounds) {
        if (!Array.isArray(r.calls)) continue;
        for (const c of r.calls) if (c?.id) byId.set(c.id, c);
      }
    } catch {
      // ignore malformed steps_json
    }
  }
  if (opts?.extraCalls) {
    for (const c of opts.extraCalls) if (c?.id) byId.set(c.id, c);
  }
  return [...byId.values()];
}

export function collectConversationCommands(
  conversationId: string,
  opts?: { bgJobs?: { id: string; code: number | string | null }[]; excludeReplyId?: string; extraCalls?: StoredCallLike[] },
): { id: string; job?: string; running: boolean; failed: boolean }[] {
  const calls = conversationCalls(conversationId, opts);
  const bgMap = new Map((opts?.bgJobs ?? []).map((j) => [j.id, j]));
  const seenBg = new Set<string>();
  const out: { id: string; job?: string; running: boolean; failed: boolean }[] = [];
  const pushCmd = (c: StoredCallLike) => {
    if (!c.id) return;
    const job = /background as (bg\d+)/.exec(c.result ?? '')?.[1];
    if (job) seenBg.add(job);
    const bg = job ? bgMap.get(job) : undefined;
    const code = /^exit code: (\S+)/.exec(c.result ?? '')?.[1];
    const running = bg ? bg.code === null : c.status === 'running' || c.status === 'pending';
    const failed = bg ? bg.code !== null && bg.code !== 0 : c.status === 'error' || c.status === 'denied' || (code !== undefined && code !== '0');
    out.push({ id: c.id, ...(job ? { job } : {}), running, failed });
  };
  for (const c of calls) {
    if (c.name === 'run_command') pushCmd(c);
    if (Array.isArray(c.sub?.steps)) {
      for (const s of c.sub.steps) if (s.name === 'run_command') pushCmd(s);
    }
  }
  for (const j of opts?.bgJobs ?? []) {
    if (seenBg.has(j.id)) continue;
    out.push({ id: j.id, job: j.id, running: j.code === null, failed: j.code !== null && j.code !== 0 });
  }
  return out;
}

export function collectConversationHelpers(
  conversationId: string,
  opts?: { excludeReplyId?: string; extraCalls?: StoredCallLike[] },
): { key: string; running: boolean; failed: boolean }[] {
  const byKey = new Map<string, StoredCallLike>();
  for (const c of conversationCalls(conversationId, opts)) {
    if (c.name !== 'sub_agent' || !c.id) continue;
    byKey.set(c.sub?.id ?? c.id, c);
  }
  return [...byKey].map(([key, c]) => ({
    key,
    running: c.status === 'running' || c.status === 'pending',
    failed: c.status === 'error',
  }));
}
