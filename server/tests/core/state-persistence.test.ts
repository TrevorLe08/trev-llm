import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const root = mkdtempSync(path.join(tmpdir(), 'webgenai-state-persist-'));
process.env.DATA_DIR = root;
process.env.TREV_CONFIG = path.join(root, 'config.json');

const { db, get, run } = await import('../../src/core/db.ts');
const { cleanUp } = await import('../../src/core/cleanup.ts');
const { subAgentTool, resetSubagentMemoryForTest } = await import('../../src/agent/sub.ts');
const { clearWebResearchState, dropWebResearch, resetWebResearchMemoryForTest, startWebResearch, webResearchOf, webResearchStateStats } = await import('../../src/chat/web-research.ts');
const { withEntries } = await import('../../src/tools/index.ts');
const { agentTools } = await import('../../src/agent/tools.ts');

after(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

test('subagent follow-up survives memory reset (simulated restart) without storing provider api_key, and handles deleted provider', async () => {
  const secretKey = 'sk-super-secret-subagent-key';
  run(
    "INSERT INTO providers (id, name, kind, base_url, api_key, location, category) VALUES ('p-sub', 'SubProv', 'openai', 'https://api.example.com/v1', ?, 'cloud', 'paid')",
    secretKey,
  );
  const prov = get<{ id: string; name: string; kind: 'openai'; base_url: string; api_key: string; location: 'cloud' }>(
    "SELECT id, name, kind, base_url, api_key, location FROM providers WHERE id = 'p-sub'",
  )!;

  let roundNum = 0;
  let seenTargets: Array<{ hasProvider: boolean; apiKey?: string; model?: string }> = [];
  const baseTs = withEntries(null, agentTools(root, 'ask', false))!;
  const [, sub] = subAgentTool({
    dir: root,
    toolset: () => baseTs,
    round: async (messages, _tools, target) => {
      roundNum++;
      seenTargets.push({
        hasProvider: !!target?.provider,
        apiKey: (target?.provider as { api_key?: string } | undefined)?.api_key,
        model: target?.model,
      });
      const lastUser = String(messages.at(-1)?.content ?? '');
      return {
        calls: [{ id: `c${roundNum}`, name: 'report', args: JSON.stringify({ findings: `report for: ${lastUser}` }) }],
        text: '',
      };
    },
    model: () => 'default-model',
    context: () => 8000,
    note: () => {},
    chatId: 'chat-restart-1',
    resolveTarget: async () => ({ provider: prov, model: 'worker-model', context: 4096, effort: 'low' }),
  });

  const first = await sub.run({ task: 'inspect db.ts' }, new AbortController().signal);
  assert.equal(first.ok, true, first.text);
  const idMatch = /\[subagent ([a-f0-9]+)\]/.exec(first.text);
  assert.ok(idMatch, `expected subagent id in ${first.text}`);
  const helperId = idMatch[1];

  // Verify raw SQLite row never contains the secret api_key
  const row = get<{ data_json: string }>('SELECT data_json FROM subagent_sessions WHERE chat_id = ? AND helper_id = ?', 'chat-restart-1', helperId);
  assert.ok(row, 'expected subagent session persisted in SQLite');
  assert.equal(row.data_json.includes(secretKey), false, 'api_key must never be persisted into subagent_sessions');
  const parsed = JSON.parse(row.data_json) as { target?: { providerId?: string; provider?: unknown } };
  assert.equal(parsed.target?.providerId, 'p-sub');
  assert.equal(parsed.target?.provider, undefined);

  // Simulate server restart: wipe in-memory cache, then follow up with live provider hydrated from DB
  resetSubagentMemoryForTest();
  const second = await sub.run({ task: 'and check cleanup.ts', continue: helperId }, new AbortController().signal);
  assert.equal(second.ok, true);
  assert.match(second.text, /report for: and check cleanup\.ts/);
  assert.equal(seenTargets.at(-1)?.hasProvider, true);
  assert.equal(seenTargets.at(-1)?.apiKey, secretKey);

  // Now delete the provider row, clear RAM again, and verify follow-up still succeeds cleanly without crashing
  run("DELETE FROM providers WHERE id = 'p-sub'");
  resetSubagentMemoryForTest();
  const third = await sub.run({ task: 'and vendors.ts', continue: helperId }, new AbortController().signal);
  assert.equal(third.ok, true);
  assert.equal(seenTargets.at(-1)?.hasProvider, false);
  assert.equal(seenTargets.at(-1)?.model, 'worker-model');

  cleanUp(['subagent-state']);
});

test('web research jobs survive memory reset, stale running rows recover as error, and active running jobs are protected from cleanup', () => {
  // 1. Done & asking jobs persisted in SQLite survive simulated restart
  run(
    "INSERT INTO web_research_jobs (notebook_id, status, job_json, updated_at) VALUES ('nb-done', 'done', ?, 10)",
    JSON.stringify({ id: 'j-done', query: 'transformers', kind: 'academic', mode: 'fast', status: 'done', step: 3, steps: 3, label: 'Done', summary: 'found 2', items: [], searched: ['transformers'], notes: [] }),
  );
  run(
    "INSERT INTO web_research_jobs (notebook_id, status, job_json, updated_at) VALUES ('nb-ask', 'asking', ?, 11)",
    JSON.stringify({ id: 'j-ask', query: 'apple', kind: 'web', mode: 'deep', status: 'asking', asks: ['Fruit or company?'], step: 1, steps: 5, label: 'A question first', summary: '', items: [], searched: [], notes: [] }),
  );
  // 2. Stale 'running' row left in SQLite from an earlier process recovers as 'error'
  run(
    "INSERT INTO web_research_jobs (notebook_id, status, job_json, updated_at) VALUES ('nb-stale', 'running', ?, 12)",
    JSON.stringify({ id: 'j-stale', query: 'stale', kind: 'web', mode: 'fast', status: 'running', step: 2, steps: 3, label: 'Searching the web', summary: '', items: [], searched: [], notes: [] }),
  );

  resetWebResearchMemoryForTest();

  const done = webResearchOf('nb-done');
  assert.equal(done?.status, 'done');
  assert.equal(done?.summary, 'found 2');

  const asking = webResearchOf('nb-ask');
  assert.equal(asking?.status, 'asking');
  assert.deepEqual(asking?.asks, ['Fruit or company?']);

  const recovered = webResearchOf('nb-stale');
  assert.equal(recovered?.status, 'error');
  assert.match(recovered?.error ?? '', /restarted/i);

  // 3. Actively running in-memory job must not be counted or deleted by cleanup
  const activeJob = startWebResearch('nb-live', null, { query: 'active query', kind: 'web', mode: 'fast' });
  assert.equal(activeJob.status, 'running');

  const statsBefore = webResearchStateStats();
  assert.equal(statsBefore.count, 3); // nb-done, nb-ask, nb-stale only (not nb-live)

  const freed = clearWebResearchState();
  assert.ok(freed > 0);
  assert.equal(webResearchOf('nb-done'), null);
  assert.equal(webResearchOf('nb-ask'), null);
  assert.equal(webResearchOf('nb-stale'), null);
  assert.ok(get("SELECT 1 FROM web_research_jobs WHERE notebook_id = 'nb-live'"), 'active running job row must be preserved');

  dropWebResearch('nb-live');
});
