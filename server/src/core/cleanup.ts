import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gitDir } from '../agent/snapshot.ts';
import { PLANS_DIR } from '../agent/plans.ts';
import { attachmentUsed, dropUnusedAttachments, unsentUploads } from '../chat/store.ts';
import { readConfig, writeConfig } from './config.ts';
import { DATA_DIR, LLAMA_DIR, UPLOAD_DIR, db, get } from './db.ts';

// Settings → Storage → Clean up: what the app keeps that nothing uses any more. Each kind is found again when it is
// deleted, so a list the page shows cannot point at anything else.
export interface Junk {
  key: string;
  label: string;
  detail: string;
  bytes: number;
  count: number;
}

const DAY = 24 * 3600_000;
const size = (p: string): number => {
  try {
    const s = statSync(p);
    return s.isDirectory() ? readdirSync(p).reduce((n, f) => n + size(path.join(p, f)), 0) : s.size;
  } catch {
    return 0;
  }
};
const dirs = (p: string) => (existsSync(p) ? readdirSync(p) : []);
// How long ago p last changed; 0 for a file gone meanwhile or not readable, so it is never counted as old junk.
const age = (p: string) => {
  try {
    return Date.now() - statSync(p).mtimeMs;
  } catch {
    return 0;
  }
};
const inside = (a: string, b: string) => {
  const r = path.relative(b, a);
  return !r.startsWith('..') && !path.isAbsolute(r);
};

// Folders a move copied from (core/config.ts), still there and still what they were; never one in use, or holding it.
function leftBehind(): string[] {
  return (readConfig().leftBehind ?? []).filter(
    (d) =>
      existsSync(d) &&
      (existsSync(path.join(d, 'app.db')) || existsSync(path.join(d, 'bin'))) &&
      ![DATA_DIR, LLAMA_DIR].some((u) => inside(u, d) || inside(d, u)),
  );
}

const kinds: Record<string, { label: string; detail: string; find: () => string[]; drop?: () => void }> = {
  uploads: {
    label: 'Unused uploads',
    detail: 'Files no chat, project or notebook uses: picked in the chat box but never sent, or left by a crash.',
    find: () => {
      const rows = new Set((db.prepare('SELECT id FROM attachments').all() as { id: string }[]).map((r) => r.id));
      const stray = dirs(UPLOAD_DIR).filter((f) => !rows.has(f) && age(path.join(UPLOAD_DIR, f)) > 3600_000);
      return [...stray, ...unsentUploads().filter((id) => !attachmentUsed(id))].map((f) => path.join(UPLOAD_DIR, f));
    },
    drop: () => dropUnusedAttachments(unsentUploads()),
  },
  'agent-git': {
    label: 'Agent undo history of deleted chats',
    detail: 'Snapshots an agent run kept so its changes could be undone, for chats that are gone.',
    find: () =>
      dirs(path.join(DATA_DIR, 'agent-git'))
        .filter((c) => !get('SELECT 1 FROM conversations WHERE id = ?', c))
        .map(gitDir),
  },
  'note-history': {
    label: 'Old note text of deleted notes',
    detail: 'The text of notes before the agent changed them, for notes that are gone.',
    find: () =>
      dirs(path.join(DATA_DIR, 'note-history'))
        .filter((s) => !get('SELECT 1 FROM attachments WHERE id = ?', s))
        .map((s) => path.join(DATA_DIR, 'note-history', s)),
  },
  plans: {
    label: 'Saved plans',
    detail: 'The plans agents showed you for an OK, kept as Markdown files. The chats stay; their plans no longer open.',
    find: () => dirs(PLANS_DIR).map((c) => path.join(PLANS_DIR, c)),
  },
  temp: {
    label: 'Temporary files',
    detail: 'Left in the system temp folder by video making or the page renderer when they were stopped half-way.',
    find: () =>
      dirs(tmpdir())
        .filter((f) => /^(trev-video-|puppeteer_dev_(chrome|edge)_profile-)/.test(f))
        .map((f) => path.join(tmpdir(), f))
        .filter((p) => age(p) > DAY),
  },
  'left-behind': {
    label: 'Old folders left by a move',
    detail: 'Where the data or llama.cpp was before Settings → Storage moved it. The copy in use is not touched.',
    find: leftBehind,
    drop: () => {
      const c = readConfig();
      writeConfig({ ...c, leftBehind: (c.leftBehind ?? []).filter((d) => existsSync(d)) });
    },
  },
};

const freePages = () => {
  const n = (db.prepare('PRAGMA freelist_count').get() as { freelist_count: number }).freelist_count;
  return n * (db.prepare('PRAGMA page_size').get() as { page_size: number }).page_size;
};

export function findJunk(): Junk[] {
  const found: Junk[] = Object.entries(kinds).map(([key, k]) => {
    const paths = k.find();
    return { key, label: k.label, detail: key === 'left-behind' && paths.length ? `${k.detail} ${paths.join(', ')}` : k.detail, bytes: paths.reduce((n, p) => n + size(p), 0), count: paths.length };
  });
  found.push({ key: 'database', label: 'Free space in the database', detail: 'Room deleted chats and sources left inside the database file, given back to the disk.', bytes: freePages(), count: freePages() ? 1 : 0 });
  return found;
}

// Deletes what the kinds asked for hold now; returns what was freed and what could not be deleted (a file in use).
export function cleanUp(keys: string[]): { freed: number; failed: string[] } {
  let freed = 0;
  const failed: string[] = [];
  for (const key of keys) {
    const k = kinds[key];
    if (key === 'database') {
      const before = freePages();
      db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM; PRAGMA wal_checkpoint(TRUNCATE);');
      freed += before;
      continue;
    }
    if (!k) continue;
    for (const p of k.find()) {
      const n = size(p);
      try {
        rmSync(p, { recursive: true, force: true, maxRetries: 2 });
        freed += n;
      } catch (err) {
        failed.push(`${p}: ${(err as Error).message}`);
        freed += n - size(p);
      }
    }
    k.drop?.();
  }
  return { freed, failed };
}
