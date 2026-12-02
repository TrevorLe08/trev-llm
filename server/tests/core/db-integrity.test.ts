import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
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

test('schema user_version is set to >= 2 and studio_outputs tracks token breakdown columns', () => {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
  assert.ok((row?.user_version ?? 0) >= 2, `expected PRAGMA user_version >= 2, got ${row?.user_version}`);
  const cols = (db.prepare('PRAGMA table_info(studio_outputs)').all() as { name: string }[]).map((c) => c.name);
  for (const col of ['input_tokens', 'cached_tokens', 'output_tokens']) {
    assert.ok(cols.includes(col), `expected studio_outputs.${col} column`);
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
