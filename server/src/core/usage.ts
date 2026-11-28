import { CHAT_MODE, all, get, run } from './db.ts';

// Every model call the app makes, with the tokens the provider counted: the Usage page. Kept apart from the messages,
// so deleting a chat or /compact does not take its usage with it.
export type UseKind = 'chat' | 'compact' | 'search' | 'studio' | 'summary' | 'embed' | 'image' | 'speech' | 'title' | 'decision';
export interface Use {
  kind: UseKind;
  conversationId?: string | null;
  notebookId?: string | null;
}

export function logUsage(use: Use, providerId: string, model: string, t: { input: number; cached?: number; output: number }) {
  // the chat's mode now, so deleting the chat later keeps it; a notebook's call without a chat (Studio on its page) is the notebook's
  const mode = (use.conversationId && get<{ mode: string }>(`SELECT ${CHAT_MODE} AS mode FROM conversations c WHERE c.id = ?`, use.conversationId)?.mode) || (use.notebookId ? 'notebook' : null);
  run(
    'INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output, conversation_id, notebook_id, mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    Date.now(), providerId, model, use.kind, Math.max(0, t.input), Math.max(0, t.cached ?? 0), Math.max(0, t.output), use.conversationId ?? null, use.notebookId ?? null, mode,
  );
}

// Once, on a database from before the log: the replies, Studio items and summaries it still holds. Their split is
// partly unknown: a reply counted only its last round's input, Studio and summaries only a total (put down as input).
export function backfillUsage() {
  if (get('SELECT 1 FROM usage_log LIMIT 1')) return;
  run(`INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output, conversation_id, notebook_id, mode)
    SELECT m.created_at, COALESCE(json_extract(m.stats_json, '$.billed.provider'), c.provider_id, ''), COALESCE(m.model, c.model, ''),
      CASE m.role WHEN 'summary' THEN 'compact' ELSE 'chat' END,
      COALESCE(json_extract(m.stats_json, '$.billed.prompt'), json_extract(m.stats_json, '$.promptTokens'), 0),
      COALESCE(json_extract(m.stats_json, '$.billed.cached'), 0), COALESCE(json_extract(m.stats_json, '$.completionTokens'), 0), c.id, c.notebook_id, ${CHAT_MODE}
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE m.role IN ('assistant', 'summary') AND m.stats_json IS NOT NULL`);
  run(`INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output, conversation_id, notebook_id, mode)
    SELECT created_at, provider_id, model, 'studio', tokens, 0, 0, conversation_id, notebook_id, 'notebook' FROM studio_outputs WHERE tokens > 0`);
  run(`INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output, conversation_id, notebook_id)
    SELECT created_at, provider_id, model, 'summary', tokens, 0, 0, NULL, NULL FROM summary_jobs WHERE tokens > 0`);
}

export const RANGES = { today: 0, '24h': 24 * 3600_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000, all: Infinity } as const;
export type Range = keyof typeof RANGES;

export const PAGE = 10; // latest calls per page

// What the page narrows to: `q` found in the model, the provider's name or the chat's title, and per kind, provider and
// model the tags to keep (any of them) or, written '!tag', to leave out.
export interface UsageFilter {
  q?: string;
  kind?: string[];
  provider?: string[];
  model?: string[];
}

function filterSql(from: number, f: UsageFilter) {
  const sql = ['u.at >= ?'];
  const args: (string | number)[] = [from];
  const marks = (v: string[]) => v.map(() => '?').join(', ');
  for (const [col, tags = []] of [['u.kind', f.kind], ['u.provider_id', f.provider], ['u.model', f.model]] as const) {
    const keep = tags.filter((t) => !t.startsWith('!'));
    const drop = tags.filter((t) => t.startsWith('!')).map((t) => t.slice(1));
    if (keep.length) {
      sql.push(`${col} IN (${marks(keep)})`);
      args.push(...keep);
    }
    if (drop.length) {
      sql.push(`${col} NOT IN (${marks(drop)})`);
      args.push(...drop);
    }
  }
  // shortcut: SQLite's lower() folds ASCII only, so "Ả" in a title does not match "ả"; use a JS-side match if that matters
  const q = f.q?.trim().toLowerCase();
  if (q) {
    sql.push(`(instr(lower(u.model), ?) OR u.provider_id IN (SELECT id FROM providers WHERE instr(lower(name), ?)) OR u.conversation_id IN (SELECT id FROM conversations WHERE instr(lower(title), ?)))`);
    args.push(q, q, q);
  }
  return { where: sql.join(' AND '), args };
}

// Totals, by model and by kind, over time and the latest calls (page `page`, newest first), since the start of `range`
// (today: since local midnight), of the calls `filter` keeps; `tags`: every kind, provider and model of the range, to
// filter by.
export function usageReport(range: Range, now = new Date(), page = 0, filter: UsageFilter = {}) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const from = range === 'today' ? midnight : range === 'all' ? 0 : now.getTime() - RANGES[range];
  const { where, args } = filterSql(from, filter);
  const sum = 'count(*) AS requests, sum(input) AS input, sum(cached) AS cached, sum(output) AS output';
  const hourly = range === 'today' || range === '24h';
  const chatMode = "CASE WHEN u.kind = 'chat' THEN u.mode END";
  // local time buckets: an hour for a day, a day otherwise
  const bucket = hourly ? "strftime('%Y-%m-%d %H:00', at / 1000, 'unixepoch', 'localtime')" : "strftime('%Y-%m-%d', at / 1000, 'unixepoch', 'localtime')";
  return {
    from,
    hourly,
    totals: get<{ requests: number; input: number | null; cached: number | null; output: number | null }>(`SELECT ${sum} FROM usage_log u WHERE ${where}`, ...args)!,
    byModel: all(`SELECT provider_id AS providerId, model, ${sum}, max(at) AS last FROM usage_log u WHERE ${where} GROUP BY provider_id, model ORDER BY sum(input) + sum(output) DESC`, ...args),
    // chat replies apart per mode (agent, notebook, trev, chat; none: a chat deleted before modes were kept)
    byKind: all(`SELECT kind, ${chatMode} AS mode, ${sum} FROM usage_log u WHERE ${where} GROUP BY kind, 2 ORDER BY sum(input) + sum(output) DESC`, ...args),
    series: all(`SELECT ${bucket} AS t, ${sum} FROM usage_log u WHERE ${where} GROUP BY t ORDER BY t`, ...args),
    // per model and use in each bucket: the page prices them (cost over time and by use) and splits the time chart by them
    cells: all(`SELECT ${bucket} AS t, provider_id AS providerId, model, kind, ${chatMode} AS mode, ${sum} FROM usage_log u WHERE ${where} GROUP BY t, provider_id, model, kind, 5`, ...args),
    recent: all(
      `SELECT u.id, u.at, u.provider_id AS providerId, u.model, u.kind, ${chatMode} AS mode, u.input, u.cached, u.output, u.conversation_id AS conversationId, u.notebook_id AS notebookId,
        c.project_id AS projectId, c.title AS chat
      FROM usage_log u LEFT JOIN conversations c ON c.id = u.conversation_id WHERE ${where} ORDER BY u.at DESC, u.id DESC LIMIT ? OFFSET ?`,
      ...args, PAGE, page * PAGE,
    ),
    page,
    pageSize: PAGE,
    tags: all(`SELECT provider_id AS providerId, model, kind, count(*) AS requests FROM usage_log WHERE at >= ? GROUP BY provider_id, model, kind`, from),
  };
}
