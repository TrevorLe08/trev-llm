import { CHAT_MODE, all, get, run } from './db.ts';

// Every model call the app makes, with the tokens the provider counted: the Usage page. Kept apart from the messages,
// so deleting a chat or /compact does not take its usage with it.
export type UseKind = 'chat' | 'compact' | 'search' | 'studio' | 'summary' | 'embed' | 'image' | 'video' | 'speech' | 'ocr' | 'title' | 'decision' | 'test';
export interface Use {
  kind: UseKind;
  conversationId?: string | null;
  notebookId?: string | null;
  mode?: string | null;
  providerName?: string | null;
  explicit?: boolean;
  confirmLargePrompt?: boolean;
  bypassScope?: string;
  studioId?: string | null; // the Studio item a picture or voice is for
}

const resolveMode = (use: Use) =>
  use.mode !== undefined
    ? use.mode
    : (use.conversationId && get<{ mode: string }>(`SELECT ${CHAT_MODE} AS mode FROM conversations c WHERE c.id = ?`, use.conversationId)?.mode) || (use.notebookId ? 'notebook' : null);

const resolveProviderName = (providerId?: string, providerName?: string | null) =>
  providerName !== undefined
    ? providerName
    : (providerId ? get<{ name: string }>('SELECT name FROM providers WHERE id = ?', providerId)?.name ?? null : null);

/** Snapshots chat mode and provider name before an async request starts, so deleting either mid-flight keeps usage metadata. */
export function snapshotUse(use: Use, providerId?: string, providerName?: string): Use {
  return {
    ...use,
    mode: resolveMode(use),
    providerName: providerName ?? resolveProviderName(providerId, use.providerName),
  };
}

export function logUsage(use: Use, providerId: string, model: string, t: { input: number; cached?: number; output: number; picture?: number; usd?: number | null }) {
  // the chat's mode now, so deleting the chat later keeps it; a notebook's call without a chat (Studio on its page) is the notebook's
  const mode = resolveMode(use);
  const providerName = resolveProviderName(providerId, use.providerName);
  const input = Math.round(Math.max(0, Number.isFinite(t.input) ? t.input : 0));
  const cached = Math.min(input, Math.round(Math.max(0, Number.isFinite(t.cached ?? 0) ? (t.cached ?? 0) : 0)));
  const output = Math.round(Math.max(0, Number.isFinite(t.output) ? t.output : 0));
  const picture = Math.round(Math.max(0, Number.isFinite(t.picture ?? 0) ? (t.picture ?? 0) : 0));
  run(
    'INSERT INTO usage_log (at, provider_id, provider_name, model, kind, input, cached, output, picture, usd, conversation_id, notebook_id, mode, studio_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    Date.now(), providerId, providerName, model, use.kind, input, cached, output, picture, t.usd != null && Number.isFinite(t.usd) ? t.usd : null, use.conversationId ?? null, use.notebookId ?? null, mode, use.studioId ?? null,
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
  const q = f.q?.trim().toLowerCase();
  if (q) {
    sql.push(`(instr(fold(u.model), ?) OR instr(fold(u.provider_name), ?) OR u.provider_id IN (SELECT id FROM providers WHERE instr(fold(name), ?)) OR u.conversation_id IN (SELECT id FROM conversations WHERE instr(fold(title), ?)))`);
    args.push(q, q, q, q);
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
  const sum = 'count(*) AS requests, sum(u.input) AS input, sum(u.cached) AS cached, sum(u.output) AS output, sum(u.picture) AS picture, sum(u.usd) AS usd';
  const hourly = range === 'today' || range === '24h';
  const chatMode = "CASE WHEN u.kind = 'chat' THEN u.mode END";
  // local time buckets: an hour for a day, a day otherwise
  const bucket = hourly ? "strftime('%Y-%m-%d %H:00', u.at / 1000, 'unixepoch', 'localtime')" : "strftime('%Y-%m-%d', u.at / 1000, 'unixepoch', 'localtime')";
  return {
    from,
    hourly,
    totals: get<{ requests: number; input: number | null; cached: number | null; output: number | null; picture: number | null; usd: number | null }>(`SELECT ${sum} FROM usage_log u WHERE ${where}`, ...args)!,
    byModel: all(
      `SELECT u.provider_id AS providerId, COALESCE(p.name, max(u.provider_name)) AS providerName, u.model, ${sum}, max(u.at) AS last
       FROM usage_log u LEFT JOIN providers p ON p.id = u.provider_id WHERE ${where} GROUP BY u.provider_id, u.model ORDER BY sum(u.input) + sum(u.output) DESC`,
      ...args,
    ),
    // chat replies apart per mode (agent, notebook, trev, chat; none: a chat deleted before modes were kept)
    byKind: all(`SELECT u.kind, ${chatMode} AS mode, ${sum} FROM usage_log u WHERE ${where} GROUP BY u.kind, ${chatMode} ORDER BY sum(u.input) + sum(u.output) DESC`, ...args),
    series: all(`SELECT ${bucket} AS t, ${sum} FROM usage_log u WHERE ${where} GROUP BY t ORDER BY t`, ...args),
    // per model and use in each bucket: the page prices them (cost over time and by use) and splits the time chart by them
    cells: all(
      `SELECT ${bucket} AS t, u.provider_id AS providerId, COALESCE(p.name, max(u.provider_name)) AS providerName, u.model, u.kind, ${chatMode} AS mode, ${sum}
       FROM usage_log u LEFT JOIN providers p ON p.id = u.provider_id WHERE ${where} GROUP BY t, u.provider_id, u.model, u.kind, ${chatMode}`,
      ...args,
    ),
    recent: all(
      `SELECT u.id, u.at, u.provider_id AS providerId, COALESCE(p.name, u.provider_name) AS providerName, u.model, u.kind, ${chatMode} AS mode, u.input, u.cached, u.output, u.picture, u.usd, u.conversation_id AS conversationId, u.notebook_id AS notebookId,
        c.project_id AS projectId, c.title AS chat
      FROM usage_log u LEFT JOIN conversations c ON c.id = u.conversation_id LEFT JOIN providers p ON p.id = u.provider_id WHERE ${where} ORDER BY u.at DESC, u.id DESC LIMIT ? OFFSET ?`,
      ...args, PAGE, page * PAGE,
    ),
    page,
    pageSize: PAGE,
    tags: all(
      `SELECT u.provider_id AS providerId, COALESCE(p.name, max(u.provider_name)) AS providerName, u.model, u.kind, count(*) AS requests
       FROM usage_log u LEFT JOIN providers p ON p.id = u.provider_id WHERE u.at >= ? GROUP BY u.provider_id, u.model, u.kind`,
      from,
    ),
  };
}
