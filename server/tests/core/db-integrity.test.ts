import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import express from 'express';

const root = mkdtempSync(path.join(tmpdir(), 'webgenai-db-integrity-'));
process.env.DATA_DIR = root;
const { db, get, run } = await import('../../src/core/db.ts');
const { providers } = await import('../../src/routes/providers.ts');

after(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

const MODEL_TABLES = [
  'model_settings',
  'model_prices',
  'model_stars',
  'model_icons',
  'model_hidden',
  'model_removed',
  'model_custom',
] as const;

function seedProviderAndModels(providerId: string) {
  run("INSERT OR IGNORE INTO providers (id, name, kind, base_url, api_key, location, category) VALUES (?, 'Test', 'openai', 'https://api.example.com/v1', '', 'cloud', 'cloud')", providerId);
  run("INSERT INTO model_settings (provider_id, model, system_prompt, params_json) VALUES (?, 'm1', 'p', '{}')", providerId);
  run("INSERT INTO model_prices (provider_id, model, input, cached, output) VALUES (?, 'm1', 1, 0.5, 2)", providerId);
  run("INSERT INTO model_stars (provider_id, model) VALUES (?, 'm1')", providerId);
  run("INSERT INTO model_icons (provider_id, model, icon) VALUES (?, 'm1', 'lobe:openai')", providerId);
  run("INSERT INTO model_hidden (provider_id, model) VALUES (?, 'm1')", providerId);
  run("INSERT INTO model_removed (provider_id, model) VALUES (?, 'm1')", providerId);
  run("INSERT INTO model_custom (provider_id, model, name) VALUES (?, 'm1', 'Custom')", providerId);
}

function modelRowCount(table: string, providerId: string): number {
  return get<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE provider_id = ?`, providerId)?.n ?? 0;
}

test('schema user_version is set to >= 7 and studio_outputs / mcp_servers track added columns', () => {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
  assert.ok((row?.user_version ?? 0) >= 7, `expected PRAGMA user_version >= 7, got ${row?.user_version}`);
  const studioCols = (db.prepare('PRAGMA table_info(studio_outputs)').all() as { name: string }[]).map((c) => c.name);
  for (const col of ['input_tokens', 'cached_tokens', 'output_tokens']) {
    assert.ok(studioCols.includes(col), `expected studio_outputs.${col} column`);
  }
  const mcpCols = (db.prepare('PRAGMA table_info(mcp_servers)').all() as { name: string }[]).map((c) => c.name);
  for (const col of ['oauth_json', 'disabled_tools_json', 'icon']) {
    assert.ok(mcpCols.includes(col), `expected mcp_servers.${col} column`);
  }
});

test('upgrades a legacy user_version=5 database missing mcp_servers.icon and disabled_tools_json', (t) => {
  const legacyDir = mkdtempSync(path.join(tmpdir(), 'webgenai-db-legacy-'));
  t.after(() => rmSync(legacyDir, { recursive: true, force: true }));
  const legacyDb = new DatabaseSync(path.join(legacyDir, 'app.db'));
  legacyDb.exec(`
    CREATE TABLE mcp_servers (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, transport TEXT NOT NULL,
      command TEXT NOT NULL DEFAULT '', args_json TEXT NOT NULL DEFAULT '[]', env_json TEXT NOT NULL DEFAULT '{}',
      url TEXT NOT NULL DEFAULT '', headers_json TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE providers (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, base_url TEXT NOT NULL, api_key TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT 'cloud', category TEXT NOT NULL DEFAULT 'cloud', icon TEXT NOT NULL DEFAULT '', guard_json TEXT NOT NULL DEFAULT '{}');
    CREATE TABLE usage_log (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, provider_id TEXT NOT NULL, model TEXT NOT NULL, kind TEXT NOT NULL, input INTEGER NOT NULL, cached INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL, conversation_id TEXT, notebook_id TEXT);
    CREATE TABLE conversations (id TEXT PRIMARY KEY, title TEXT NOT NULL, provider_id TEXT, model TEXT, system_prompt TEXT NOT NULL DEFAULT '', params_json TEXT NOT NULL DEFAULT '{}', leaf_id TEXT, project_id TEXT, notebook_id TEXT, agent_dir TEXT, agent_project_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    INSERT INTO mcp_servers (id, name, transport, command) VALUES ('m1', 'Legacy', 'stdio', 'node');
    PRAGMA user_version = 5;
  `);
  legacyDb.close();

  const dbModule = pathToFileURL(path.resolve('src/core/db.ts')).href;
  execFileSync(process.execPath, ['--input-type=module', '-e', `const { db } = await import(${JSON.stringify(dbModule)}); db.close();`], {
    env: { ...process.env, DATA_DIR: legacyDir },
  });

  const migrated = new DatabaseSync(path.join(legacyDir, 'app.db'));
  try {
    const cols = (migrated.prepare('PRAGMA table_info(mcp_servers)').all() as { name: string }[]).map((c) => c.name);
    for (const col of ['oauth_json', 'disabled_tools_json', 'icon']) {
      assert.ok(cols.includes(col), `expected upgraded mcp_servers.${col} column`);
    }
    const ver = (migrated.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    assert.ok(ver >= 7, `expected upgraded user_version >= 7, got ${ver}`);
  } finally {
    migrated.close();
  }
});

test('deleting a provider cascades to all 7 model_* tables including model_prices and model_removed', () => {
  seedProviderAndModels('p-cascade');
  run('DELETE FROM providers WHERE id = ?', 'p-cascade');
  for (const table of MODEL_TABLES) {
    assert.equal(modelRowCount(table, 'p-cascade'), 0, `expected 0 rows in ${table} after provider delete`);
  }
});

test('DELETE /api/providers/:id route removes provider and all 7 model_* tables', async (t) => {
  const app = express();
  app.use('/api/providers', providers);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const { port } = server.address() as { port: number };

  seedProviderAndModels('p-route');
  const res = await fetch(`http://127.0.0.1:${port}/api/providers/p-route`, { method: 'DELETE' });
  assert.equal(res.status, 200);
  assert.equal(get<{ n: number }>('SELECT count(*) AS n FROM providers WHERE id = ?', 'p-route')?.n, 0);
  for (const table of MODEL_TABLES) {
    assert.equal(modelRowCount(table, 'p-route'), 0, `expected 0 rows in ${table} after DELETE route`);
  }

  // Also clear orphan rows when the provider row itself no longer exists
  run("INSERT INTO model_prices (provider_id, model, input, cached, output) VALUES ('p-orphan', 'm1', 1, 0, 2)");
  run("INSERT INTO model_removed (provider_id, model) VALUES ('p-orphan', 'm1')");
  const orphanRes = await fetch(`http://127.0.0.1:${port}/api/providers/p-orphan`, { method: 'DELETE' });
  assert.equal(orphanRes.status, 200);
  assert.equal(modelRowCount('model_prices', 'p-orphan'), 0);
  assert.equal(modelRowCount('model_removed', 'p-orphan'), 0);
});

test('conversations trigger rejects setting both project_id and notebook_id on insert and update', () => {
  assert.throws(() => {
    run(
      "INSERT INTO conversations (id, title, project_id, notebook_id, created_at, updated_at) VALUES ('c-both', 'bad', 'proj1', 'nb1', 1, 1)",
    );
  });

  // Agent run with project_id only or notebook_id only is valid
  run(
    "INSERT INTO conversations (id, title, project_id, notebook_id, agent_dir, created_at, updated_at) VALUES ('c-agent-proj', 'ok1', 'proj1', NULL, 'C:/work', 1, 1)",
  );
  run(
    "INSERT INTO conversations (id, title, project_id, notebook_id, agent_dir, created_at, updated_at) VALUES ('c-agent-nb', 'ok2', NULL, 'nb1', 'C:/work', 1, 1)",
  );

  assert.throws(() => {
    run("UPDATE conversations SET notebook_id = 'nb1' WHERE id = 'c-agent-proj'");
  });

  run("DELETE FROM conversations WHERE id IN ('c-agent-proj', 'c-agent-nb')");
});

test('hot lookup queries use SQLite indexes instead of full table scans', () => {
  const queries = [
    ['notebook_sources by attachment_id', 'SELECT 1 FROM notebook_sources WHERE attachment_id = ?'],
    ['project_files by attachment_id', 'SELECT 1 FROM project_files WHERE attachment_id = ?'],
    ['studio_outputs by notebook_id', 'SELECT * FROM studio_outputs WHERE notebook_id = ?'],
    ['conversations by project_id', 'SELECT * FROM conversations WHERE project_id = ?'],
    ['conversations by notebook_id', 'SELECT * FROM conversations WHERE notebook_id = ?'],
    ['conversations by agent_project_id', 'SELECT * FROM conversations WHERE agent_project_id = ?'],
    ['conversations ordered by updated_at', 'SELECT * FROM conversations ORDER BY updated_at DESC'],
    ['attachments by created_at', 'SELECT id FROM attachments WHERE created_at < ?'],
  ] as const;

  for (const [label, sql] of queries) {
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[];
    const details = plan.map((r) => r.detail).join(' | ');
    assert.match(details, /INDEX/i, `${label} did not use an index: ${details}`);
  }
});
