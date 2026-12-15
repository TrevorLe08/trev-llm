import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { all, get, run, tx, type AgentProjectRow, type ConversationRow } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { activeJob } from '../core/jobs.ts';
import { allMessages, attachmentIdsOf, contentUploadIdsOf, dropUnusedAttachments, flushDeleted, shotIdsOf } from '../chat/store.ts';
import { closeBrowser } from '../agent/browser.ts';
import { dropSnapshots } from '../agent/snapshot.ts';
import { agentFolders } from '../agent/tools.ts';
import { dropWorktrees, parseWorktrees, repoOf, withWorktrees } from '../agent/worktree.ts';
import { cancelWait } from '../agent/waits.ts';

export interface AgentProject {
  id: string;
  name: string;
  dirs: string[];
  created_at: number;
  updated_at: number;
}

export function parseAgentProject(row: AgentProjectRow): AgentProject {
  let dirs: string[] = [];
  try {
    const parsed = JSON.parse(row.dirs_json);
    if (Array.isArray(parsed)) dirs = parsed.filter((d): d is string => typeof d === 'string' && !!d.trim());
  } catch {
    dirs = [];
  }
  return { id: row.id, name: row.name, dirs, created_at: row.created_at, updated_at: row.updated_at };
}

export function getAgentProject(id: string): AgentProject {
  const row = get<AgentProjectRow>('SELECT * FROM agent_projects WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'Agent project not found');
  return parseAgentProject(row);
}

export function defaultAgentProjectName(dirs: string[]) {
  const base = (d: string) => path.basename(d) || d;
  if (dirs.length <= 1) return dirs[0] ? base(dirs[0]) : 'Project';
  if (dirs.length === 2) return `${base(dirs[0])} + ${base(dirs[1])}`;
  return `${base(dirs[0])} +${dirs.length - 1}`;
}

// The folders a run works in: its project's (each in the run's worktree when it has one).
export function conversationDirs(conv: Pick<ConversationRow, 'agent_dir' | 'agent_project_id' | 'agent_worktrees'>): string[] {
  return withWorktrees(projectDirs(conv), conv.agent_worktrees);
}

// The project's folders themselves.
export function projectDirs(conv: Pick<ConversationRow, 'agent_dir' | 'agent_project_id'>): string[] {
  if (conv.agent_project_id) {
    const row = get<AgentProjectRow>('SELECT * FROM agent_projects WHERE id = ?', conv.agent_project_id);
    if (row) {
      const dirs = parseAgentProject(row).dirs;
      if (dirs.length) return dirs;
    }
  }
  return conv.agent_dir ? [conv.agent_dir] : [];
}

export const agentProjects = Router();

agentProjects.get('/', (_req, res) => {
  const rows = all<AgentProjectRow>('SELECT * FROM agent_projects ORDER BY updated_at DESC');
  res.json(rows.map(parseAgentProject));
});

agentProjects.post('/', (req, res) => {
  const b = z
    .object({
      name: z.string().trim().max(120).optional(),
      dirs: z.array(z.string().trim().min(1).max(1000)).min(1).max(20),
    })
    .parse(req.body ?? {});
  const dirs = agentFolders(b.dirs);
  const name = b.name?.trim() || defaultAgentProjectName(dirs);
  const id = randomUUID();
  const now = Date.now();
  run('INSERT INTO agent_projects (id, name, dirs_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', id, name, JSON.stringify(dirs), now, now);
  res.json({ id, name, dirs, created_at: now, updated_at: now } satisfies AgentProject);
});

agentProjects.patch('/:id', (req, res) => {
  const b = z
    .object({
      name: z.string().trim().min(1).max(120).optional(),
      dirs: z.array(z.string().trim().min(1).max(1000)).min(1).max(20).optional(),
    })
    .parse(req.body ?? {});
  const p = getAgentProject(req.params.id);
  const dirs = b.dirs ? agentFolders(b.dirs) : p.dirs;
  const name = b.name ?? p.name;
  const now = Date.now();
  tx(() => {
    run('UPDATE agent_projects SET name = ?, dirs_json = ?, updated_at = ? WHERE id = ?', name, JSON.stringify(dirs), now, p.id);
    if (b.dirs) run('UPDATE conversations SET agent_dir = ? WHERE agent_project_id = ?', dirs[0], p.id);
  });
  res.json({ id: p.id, name, dirs, created_at: p.created_at, updated_at: now } satisfies AgentProject);
});

// Its folders in a git repository, for Run settings → Worktree: the branch checked out and the ones a worktree can start from.
agentProjects.get('/:id/git', async (req, res) => {
  const p = getAgentProject(req.params.id);
  const found = await Promise.all(p.dirs.map(async (dir) => ({ dir, repo: await repoOf(dir).catch(() => null) })));
  res.json(found.flatMap(({ dir, repo }) => (repo ? [{ dir, branch: repo.branch, branches: repo.branches, remote: repo.remote }] : [])));
});

agentProjects.delete('/:id', (req, res) => {
  const p = getAgentProject(req.params.id);
  const convs = all<{ id: string; title: string; agent_worktrees: string | null }>('SELECT id, title, agent_worktrees FROM conversations WHERE agent_project_id = ?', p.id);
  for (const { id } of convs) {
    cancelWait(id);
    activeJob(id)?.ac.abort();
  }
  const files = convs.flatMap(({ id }) => {
    const msgs = allMessages(id);
    return [...attachmentIdsOf(msgs), ...shotIdsOf(msgs), ...contentUploadIdsOf(msgs)];
  });
  tx(() => {
    run('DELETE FROM conversations WHERE agent_project_id = ?', p.id);
    run('DELETE FROM agent_projects WHERE id = ?', p.id);
  });
  for (const { id, title, agent_worktrees } of convs) {
    dropSnapshots(id);
    void dropWorktrees(parseWorktrees(agent_worktrees), title).catch(() => undefined);
    void closeBrowser(id).catch(() => undefined);
  }
  dropUnusedAttachments(files);
  flushDeleted();
  res.json({ ok: true });
});
