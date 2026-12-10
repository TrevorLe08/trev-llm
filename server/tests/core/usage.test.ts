import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

// Isolated data dir; must be set before db.ts is loaded.
const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db, all, run } = await import('../../src/core/db.ts');
const { backfillUsage, logUsage, snapshotUse, usageReport } = await import('../../src/core/usage.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

// Each test starts from an empty log and makes what it reads, so it runs alone too (--test-name-pattern).
const reset = () => {
  for (const t of ['usage_log', 'messages', 'conversations']) run(`DELETE FROM ${t}`);
  run("DELETE FROM providers WHERE id = 'e'");
};
// chat "Chat" with one reply of 100 + 10 tokens an hour ago, and a question with none
const oldChat = () => {
  const t = Date.now() - 3600_000;
  run("INSERT INTO conversations (id, title, provider_id, model, created_at, updated_at) VALUES ('c', 'Chat', 'p', 'm', ?, ?)", t, t);
  run(
    "INSERT INTO messages (id, conversation_id, role, content, model, stats_json, created_at) VALUES ('a', 'c', 'assistant', 'hi', 'm', ?, ?)",
    JSON.stringify({ promptTokens: 100, completionTokens: 10 }), t,
  );
  run("INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES ('u', 'c', 'user', 'q', ?)", t); // no tokens: not counted
};
// the backfilled reply, then a chat call and a search call in chat c, an embedding, and one call 40 days old
const someCalls = () => {
  reset();
  oldChat();
  backfillUsage();
  logUsage({ kind: 'chat', conversationId: 'c' }, 'p', 'm', { input: 1000, cached: 400, output: 50 });
  logUsage({ kind: 'search', conversationId: 'c' }, 'p', 'm', { input: 200, output: 20 });
  logUsage({ kind: 'embed' }, 'e', 'bge', { input: 500, output: 0 });
  run("INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output) VALUES (?, 'p', 'm', 'chat', 9999, 0, 9)", Date.now() - 40 * 86_400_000); // too old for 30d
};
const twelveChats = () => {
  for (let i = 0; i < 12; i++) logUsage({ kind: 'chat' }, 'p', 'm', { input: i, output: 0 });
};

test('an old database is backfilled once from its replies, Studio items and summaries', () => {
  reset();
  oldChat();
  backfillUsage();
  backfillUsage(); // twice: nothing added
  assert.deepEqual(all('SELECT provider_id, model, kind, input, output, conversation_id FROM usage_log').map((r) => ({ ...(r as object) })), [
    { provider_id: 'p', model: 'm', kind: 'chat', input: 100, output: 10, conversation_id: 'c' },
  ]);
});

test('the report adds up by model, kind and time, from the start of the range', () => {
  someCalls();

  const r = usageReport('30d');
  assert.deepEqual({ ...r.totals }, { requests: 4, input: 1800, cached: 400, output: 80, picture: 0, usd: null }); // with the backfilled reply
  assert.deepEqual(r.byModel.map((x) => { const m = x as { providerId: string; model: string; requests: number }; return [m.providerId, m.model, m.requests]; }), [['p', 'm', 3], ['e', 'bge', 1]]);
  assert.deepEqual(r.byKind.map((x) => (x as { kind: string }).kind).sort(), ['chat', 'embed', 'search']);
  assert.equal(r.hourly, false);
  assert.equal(r.recent.length, 4);
  twelveChats();
  const [p0, p1] = [usageReport('30d', new Date(), 0), usageReport('30d', new Date(), 1)];
  assert.deepEqual([p0.recent.length, p1.recent.length, (p0.recent[0] as { input: number }).input, (p1.recent[0] as { input: number }).input], [10, 6, 11, 1]); // 16 calls: newest first, 10 a page
  assert.equal(usageReport('all').totals.requests, 17);
  assert.equal(usageReport('today').hourly, true);
  // per model and bucket, for the cost over time: the buckets of a model add up to its row
  const cells = usageReport('30d').cells as { t: string; providerId: string; model: string; input: number }[];
  assert.equal(cells.filter((c) => c.model === 'm').reduce((a, c) => a + c.input, 0), 1300 + 66);
  assert.ok(cells.every((c) => /^\d{4}-\d\d-\d\d$/.test(c.t)));
});

test('filters keep any of the tags of a group, leave out the "!" ones, and search model, provider and chat title', () => {
  someCalls();
  twelveChats();
  run("INSERT INTO providers (id, name, kind, base_url) VALUES ('e', 'Embedder Co', 'openai', '')");
  const now = new Date();
  const count = (f: Parameters<typeof usageReport>[3]) => usageReport('all', now, 0, f).totals.requests;
  assert.equal(count({ kind: ['chat'] }), 15);
  assert.equal(count({ kind: ['chat', 'search'] }), 16);
  assert.equal(count({ kind: ['!chat'] }), 2);
  assert.equal(count({ kind: ['chat'], provider: ['!p'] }), 0);
  assert.equal(count({ model: ['bge'] }), 1);
  assert.equal(count({ q: 'EMBEDDER' }), 1); // provider name, any case
  assert.equal(count({ q: 'cha' }), 3); // chat title "Chat": the backfilled reply and the two calls of conversation c
  run("UPDATE conversations SET title = 'Ảnh Chat' WHERE id = 'c'");
  assert.equal(count({ q: 'ảnh' }), 3); // a capital with an accent, folded too
  assert.equal(usageReport('all', now, 0, { kind: ['embed'] }).tags.length, 3); // the tags to pick from are never filtered
});

test("chat replies are kept apart by their chat's mode, still after the chat is deleted", () => {
  const t = Date.now();
  run("INSERT INTO conversations (id, title, created_at, updated_at, agent_dir) VALUES ('ag', 'Run', ?, ?, '')", t, t);
  run("INSERT INTO conversations (id, title, created_at, updated_at, project_id) VALUES ('tr', 'Trev chat', ?, ?, 'p1')", t, t);
  logUsage({ kind: 'chat', conversationId: 'ag' }, 'p', 'm', { input: 7, output: 0 });
  logUsage({ kind: 'chat', conversationId: 'tr' }, 'p', 'm', { input: 5, output: 0 });
  logUsage({ kind: 'title', conversationId: 'ag' }, 'p', 'm', { input: 1, output: 0 }); // other uses: not split
  run("DELETE FROM conversations WHERE id IN ('ag', 'tr')");
  const rows = (usageReport('today').byKind as { kind: string; mode: string | null; input: number }[]).map((k) => `${k.kind}:${k.mode}:${k.input}`);
  assert.ok(rows.includes('chat:agent:7') && rows.includes('chat:trev:5') && rows.includes('title:null:1'), rows.join(' '));
});

test('rounds fractional tokens, clamps cached <= input, and reports test kind separately from chat', () => {
  logUsage({ kind: 'test' }, 'p', 'm', { input: 12.6, cached: 50, output: 3.2 });
  const r = usageReport('today');
  const latest = r.recent[0] as { kind: string; mode: string | null; input: number; cached: number; output: number };
  assert.deepEqual({ kind: latest.kind, mode: latest.mode, input: latest.input, cached: latest.cached, output: latest.output }, { kind: 'test', mode: null, input: 13, cached: 13, output: 3 });
  assert.ok((r.byKind as { kind: string; mode: string | null }[]).some((k) => k.kind === 'test' && k.mode === null));
});

test('snapshotUse preserves mode and providerName after conversation and provider are deleted and keeps removed providers searchable', () => {
  const t = Date.now();
  run("INSERT INTO providers (id, name, kind, base_url) VALUES ('gone-prov', 'Ephemeral Gateway', 'openai', '')");
  run("INSERT INTO conversations (id, title, created_at, updated_at, agent_dir) VALUES ('gone-chat', 'Temp Run', ?, ?, '')", t, t);
  const snap = snapshotUse({ kind: 'chat', conversationId: 'gone-chat' }, 'gone-prov', 'Ephemeral Gateway');
  run("DELETE FROM conversations WHERE id = 'gone-chat'");
  run("DELETE FROM providers WHERE id = 'gone-prov'");
  logUsage(snap, 'gone-prov', 'gone-model', { input: 250, cached: 100, output: 25 });

  const filtered = usageReport('today', new Date(), 0, { q: 'ephemeral' });
  assert.equal(filtered.totals.requests, 1);
  assert.equal(filtered.totals.input, 250);
  assert.equal(filtered.totals.cached, 100);
  assert.equal(filtered.totals.output, 25);
  assert.equal((filtered.byModel[0] as { providerName?: string | null }).providerName, 'Ephemeral Gateway');
  assert.equal((filtered.recent[0] as { mode: string | null; providerName?: string | null }).mode, 'agent');
  assert.equal((filtered.recent[0] as { mode: string | null; providerName?: string | null }).providerName, 'Ephemeral Gateway');
});
