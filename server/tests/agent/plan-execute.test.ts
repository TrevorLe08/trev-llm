import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-planexec-test-'));
process.env.DATA_DIR = dataDir;

const { db, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { settings } = await import('../../src/routes/settings.ts');
const { conversations, messages } = await import('../../src/routes/conversations.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { expandAgentCommand } = await import('../../src/agent/commands.ts');
const { awaitsDecision, decide } = await import('../../src/tools/index.ts');

const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'webgenai-planexec-work-')));
mkdirSync(path.join(work, 'src'), { recursive: true });
writeFileSync(path.join(work, 'src', 'app.ts'), 'export const v = 1;\n');

type Body = {
  model: string;
  messages: { role: string; content: unknown }[];
  tools?: { function: { name: string } }[];
};
type Call = { name: string; args: unknown };
type MockReply = {
  content?: string;
  call?: Call;
  calls?: Call[];
  usage?: { prompt_tokens: number; completion_tokens: number; prompt_tokens_details?: { cached_tokens: number } };
};
type MockHandler = (b: Body) => MockReply | Promise<MockReply>;

let onModel: MockHandler = () => ({ call: { name: 'finish', args: { summary: 'done' } } });
const seen: Body[] = [];

const mock = http.createServer((req, res) => {
  if (req.url!.endsWith('/models')) {
    return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        object: 'list',
        data: [
          { id: 'small', object: 'model' },
          { id: 'big', object: 'model' },
        ],
      }),
    );
  }
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', async () => {
    try {
      const b = JSON.parse(raw) as Body;
      seen.push(b);
      const r = await onModel(b);
      const calls = r.calls ?? (r.call ? [r.call] : []);
      const delta = calls.length
        ? {
            role: 'assistant',
            tool_calls: calls.map((c, i) => ({
              index: i,
              id: `c${seen.length}_${i}`,
              type: 'function',
              function: { name: c.name, arguments: JSON.stringify(c.args) },
            })),
          }
        : { role: 'assistant', content: r.content };
      const chunk = (c: object) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: b.model, ...c })}\n\n`;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(chunk({ choices: [{ index: 0, delta }] }));
      res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: calls.length ? 'tool_calls' : 'stop' }] }));
      if (r.usage) res.write(chunk({ choices: [], usage: r.usage }));
      res.end('data: [DONE]\n\n');
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: (err as Error).message } }));
    }
  });
});

await once(mock.listen(0, '127.0.0.1'), 'listening');
const mockPort = (mock.address() as AddressInfo).port;
run(
  'INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)',
  'p-main',
  'Main',
  'openai',
  `http://127.0.0.1:${mockPort}/v1`,
  '',
  'local',
);

const app = express()
  .use(express.json())
  .use('/settings', settings)
  .use('/conversations', conversations)
  .use('/messages', messages)
  .use('/', chat);
app.use(((err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err instanceof ZodError ? 400 : 500;
  const message = err instanceof ZodError ? err.issues.map((i) => i.message).join('; ') : err.message;
  res.status(status).json({ error: message });
}) as ErrorRequestHandler);

const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(() => {
  server.closeAllConnections();
  server.close();
  mock.closeAllConnections();
  mock.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
});

async function apiReq(method: string, url: string, body?: unknown) {
  const r = await fetch(base + url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, json: (await r.json()) as Record<string, unknown> };
}

async function createRun(agent: Record<string, unknown>) {
  const r = await apiReq('POST', '/conversations', { agentDir: work, agent });
  assert.equal(r.status, 200);
  return (r.json as { conversation: { id: string } }).conversation;
}

async function sendRun(convId: string, content: string, model = 'small') {
  const r = await fetch(`${base}/conversations/${convId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId: 'p-main', model, content }),
  });
  return { status: r.status, text: await r.text() };
}

const toolNames = (b: Body) => (b.tools ?? []).map((t) => t.function.name);
const sysText = (b: Body) => String(b.messages.find((m) => m.role === 'system')?.content ?? '');
const toolOutputs = (b: Body) => b.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));

test('dual-phase plan lock: planner stays read-only across steps and blocks mutations without prompting user', async (t) => {
  t.after(() => rmSync(path.join(work, 'src', 'created.ts'), { force: true }));
  seen.length = 0;
  let step = 0;
  onModel = (b) => {
    step++;
    if (step === 1) return { call: { name: 'ws_list', args: {} } };
    if (step === 2) return { call: { name: 'ws_read', args: { path: 'src/app.ts' } } };
    if (step === 3) return { call: { name: 'ws_write', args: { path: 'src/created.ts', content: 'blocked\n' } } };
    if (step === 4) return { call: { name: 'run_command', args: { command: 'echo blocked' } } };
    if (step === 5) return { call: { name: 'exit_plan_mode', args: { plan: '1. Finish cleanly.' } } };
    assert.ok(b.messages.length > 0);
    return { call: { name: 'finish', args: { summary: 'Done.' } } };
  };

  // Use approval: 'ask' to verify blocked plan-mode mutations fail immediately without prompting the user
  const conv = await createRun({ approval: 'ask', planModel: 'big' });
  const res = await sendRun(conv.id, 'Plan and implement src/created.ts');
  assert.equal(res.status, 200);

  assert.equal(step, 6);
  assert.deepEqual(seen.slice(0, 5).map((b) => b.model), ['big', 'big', 'big', 'big', 'big']);
  assert.equal(seen[5].model, 'small');
  assert.ok(toolNames(seen[0]).includes('exit_plan_mode'));
  assert.ok(toolNames(seen[0]).includes('enter_plan_mode'));
  assert.match(sysText(seen[0]), /# Dual-phase workflow/);

  // Steps 4 & 5 saw the plan-mode refusal messages for ws_write and run_command
  assert.match(toolOutputs(seen[3]).at(-1) ?? '', /^Refused in plan mode: "ws_write"/);
  assert.match(toolOutputs(seen[4]).at(-1) ?? '', /^Refused in plan mode: only read-only workspace tools and read-only git commands/);
  assert.equal(existsSync(path.join(work, 'src', 'created.ts')), false);
});

test('dual-phase executor runs continuously past 12 steps in approval: all without PLAN_EVERY bounce', async (t) => {
  t.after(() => rmSync(path.join(work, 'src', 'exec.txt'), { force: true }));
  seen.length = 0;
  let step = 0;
  onModel = () => {
    step++;
    if (step === 1) return { call: { name: 'ws_read', args: { path: 'src/app.ts' } } };
    if (step === 2) return { call: { name: 'exit_plan_mode', args: { plan: 'Write src/exec.txt after 14 reads.' } } };
    if (step >= 3 && step <= 16) return { call: { name: 'ws_list', args: { pattern: `*exec_${step}*` } } };
    if (step === 17) return { call: { name: 'ws_write', args: { path: 'src/exec.txt', content: 'exec ok\n' } } };
    if (step === 18) return { call: { name: 'ws_read', args: { path: 'src/exec.txt' } } };
    return { call: { name: 'finish', args: { summary: 'All 16 execution steps ran continuously.' } } };
  };

  const conv = await createRun({ approval: 'all', planModel: 'big' });
  const res = await sendRun(conv.id, 'Execute 14 reads and write src/exec.txt');
  assert.equal(res.status, 200);

  assert.deepEqual(seen.slice(0, 2).map((b) => b.model), ['big', 'big']);
  assert.deepEqual(seen.slice(2).map((b) => b.model), Array(seen.length - 2).fill('small'));
  assert.equal(seen.length, 19);
  assert.equal(readFileSync(path.join(work, 'src', 'exec.txt'), 'utf8'), 'exec ok\n');
});

test('enter_plan_mode returns control to planner and enforces MAX_REPLAN (4)', async () => {
  seen.length = 0;
  let step = 0;
  let fifthRejection = '';
  onModel = (b) => {
    step++;
    if (step === 1) return { call: { name: 'exit_plan_mode', args: { plan: 'Attempt 1' } } };
    if (step === 2) return { call: { name: 'enter_plan_mode', args: { reason: 'Replan 1' } } };
    if (step === 3) return { call: { name: 'exit_plan_mode', args: { plan: 'Attempt 2' } } };
    if (step === 4) return { call: { name: 'enter_plan_mode', args: { reason: 'Replan 2' } } };
    if (step === 5) return { call: { name: 'exit_plan_mode', args: { plan: 'Attempt 3' } } };
    if (step === 6) return { call: { name: 'enter_plan_mode', args: { reason: 'Replan 3' } } };
    if (step === 7) return { call: { name: 'exit_plan_mode', args: { plan: 'Attempt 4' } } };
    if (step === 8) return { call: { name: 'enter_plan_mode', args: { reason: 'Replan 4' } } };
    if (step === 9) return { call: { name: 'exit_plan_mode', args: { plan: 'Attempt 5' } } };
    if (step === 10) return { call: { name: 'enter_plan_mode', args: { reason: 'Replan 5 (should hit limit)' } } };
    fifthRejection = toolOutputs(b).at(-1) ?? '';
    return { call: { name: 'finish', args: { summary: 'Hit replan cap cleanly.' } } };
  };

  const conv = await createRun({ approval: 'all', planModel: 'big' });
  const res = await sendRun(conv.id, 'Test replanning cap');
  assert.equal(res.status, 200);
  assert.deepEqual(
    seen.map((b) => b.model),
    ['big', 'small', 'big', 'small', 'big', 'small', 'big', 'small', 'big', 'small', 'small'],
  );
  assert.match(fifthRejection, /^Re-plan limit \(4\) reached/);
});

test('same-model bypass: unset planModel, per-run matching planModel, and global matching agent_plan all run in single-phase without handoff tools', async (t) => {
  t.after(async () => {
    await apiReq('PUT', '/settings/agent-models', { plan: null });
    rmSync(path.join(work, 'src', 'same1.txt'), { force: true });
    rmSync(path.join(work, 'src', 'same2.txt'), { force: true });
    rmSync(path.join(work, 'src', 'same3.txt'), { force: true });
  });

  const runSinglePhaseCase = async (label: string, file: string, agentOpts: Record<string, unknown>) => {
    seen.length = 0;
    let step = 0;
    onModel = () => {
      step++;
      if (step === 1) return { call: { name: 'ws_write', args: { path: `src/${file}`, content: `${label}\n` } } };
      return { call: { name: 'finish', args: { summary: `${label} ok` } } };
    };
    const conv = await createRun(agentOpts);
    const res = await sendRun(conv.id, `Create src/${file}`);
    assert.equal(res.status, 200);
    assert.deepEqual(seen.map((b) => b.model), ['small', 'small']);
    assert.equal(toolNames(seen[0]).includes('exit_plan_mode'), false, `${label}: exit_plan_mode must be absent`);
    assert.equal(toolNames(seen[0]).includes('enter_plan_mode'), false, `${label}: enter_plan_mode must be absent`);
    assert.doesNotMatch(sysText(seen[0]), /# Dual-phase workflow/, `${label}: dual-phase prompt must be absent`);
    assert.equal(readFileSync(path.join(work, 'src', file), 'utf8'), `${label}\n`);
  };

  // 1. No planModel configured (Same as chat model)
  await apiReq('PUT', '/settings/agent-models', { plan: null });
  await runSinglePhaseCase('unset', 'same1.txt', { approval: 'all' });

  // 2. Per-run agent.planModel equals active chat model ('small')
  await runSinglePhaseCase('per-run-same', 'same2.txt', { approval: 'all', planModel: 'small' });

  // 3. Global agent_plan matches active (providerId: 'p-main', model: 'small')
  await apiReq('PUT', '/settings/agent-models', { plan: { providerId: 'p-main', model: 'small' } });
  await runSinglePhaseCase('global-same', 'same3.txt', { approval: 'all' });
});

test('pure question in dual-phase: planner finishes directly without calling executor', async () => {
  seen.length = 0;
  onModel = () => ({ call: { name: 'finish', args: { summary: 'The project exports v = 1.' } } });
  const conv = await createRun({ approval: 'all', planModel: 'big' });
  const res = await sendRun(conv.id, 'What does src/app.ts export?');
  assert.equal(res.status, 200);
  assert.deepEqual(seen.map((b) => b.model), ['big']);
});

test('/plan + dual-phase: turn 1 refuses exit_plan_mode and uses ask_user; turn 2 after Proceed starts directly in execute mode on chat model', async (t) => {
  t.after(() => rmSync(path.join(work, 'src', 'planned.txt'), { force: true }));
  seen.length = 0;
  let t1Step = 0;
  let exitRefusal = '';
  onModel = (b) => {
    t1Step++;
    if (t1Step === 1) return { call: { name: 'exit_plan_mode', args: { plan: 'Premature handoff' } } };
    exitRefusal = toolOutputs(b).at(-1) ?? '';
    return {
      call: {
        name: 'ask_user',
        args: {
          plan: '## Goal\nCreate src/planned.txt\n## Cross-file contracts\nNone.',
          questions: [{ question: 'Proceed with this plan?', options: ['Proceed', 'Change the plan'] }],
        },
      },
    };
  };

  const conv = await createRun({ approval: 'all', planModel: 'big' });
  const t1 = await sendRun(conv.id, '/plan Create src/planned.txt');
  assert.equal(t1.status, 200);
  assert.deepEqual(seen.map((b) => b.model), ['big', 'big']);
  assert.match(exitRefusal, /requires user approval first.*ask_user/i);

  // Turn 2: user approves ("Proceed") -> starts directly on 'small' in execute phase
  seen.length = 0;
  let t2Step = 0;
  onModel = () => {
    t2Step++;
    if (t2Step === 1) return { call: { name: 'ws_write', args: { path: 'src/planned.txt', content: 'planned ok\n' } } };
    return { call: { name: 'finish', args: { summary: 'Created src/planned.txt.' } } };
  };
  const t2 = await sendRun(conv.id, 'Proceed');
  assert.equal(t2.status, 200);
  assert.deepEqual(seen.map((b) => b.model), ['small', 'small']);
  assert.equal(readFileSync(path.join(work, 'src', 'planned.txt'), 'utf8'), 'planned ok\n');
});

test('mid-run user message during execution hands control back to planner', async () => {
  seen.length = 0;
  let step = 0;
  onModel = (b) => {
    step++;
    if (step === 1) return { call: { name: 'exit_plan_mode', args: { plan: 'Write a.txt' } } };
    if (step === 2) return { call: { name: 'ws_write', args: { path: 'src/mid.ts', content: 'x\n' } } }; // pauses for approval (approval: 'ask')
    if (b.model === 'big') return { call: { name: 'exit_plan_mode', args: { plan: 'Write y.txt instead' } } };
    return { call: { name: 'finish', args: { summary: 'Updated per user message.' } } };
  };

  const conv = await createRun({ approval: 'ask', planModel: 'big' });
  const running = sendRun(conv.id, 'Write src/mid.ts');
  let replyId = '';
  for (let i = 0; i < 60 && !replyId; i++) {
    await new Promise((r) => setTimeout(r, 25));
    replyId = ((await apiReq('GET', `/conversations/${conv.id}`)).json.active as string) ?? '';
  }
  assert.ok(replyId);
  for (let i = 0; i < 60 && !awaitsDecision(replyId); i++) {
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(awaitsDecision(replyId), true);
  assert.equal((await apiReq('POST', `/messages/${replyId}/say`, { content: 'Switch to y.txt' })).status, 200);
  decide(`${replyId}/c2_0`, 'deny');
  const done = await running;
  assert.equal(done.status, 200);
  assert.deepEqual(seen.map((b) => b.model), ['big', 'small', 'big', 'small']);
});

test('dual-phase persists separate plan and execute costBreakdown summing to stats.usd', async (t) => {
  run(
    'INSERT OR REPLACE INTO model_prices (provider_id, model, input, cached, output) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)',
    'p-main', 'big', 2, 0.5, 10,
    'p-main', 'small', 1, 0.2, 4,
  );
  t.after(() => run('DELETE FROM model_prices WHERE provider_id = ?', 'p-main'));

  seen.length = 0;
  let step = 0;
  onModel = () => {
    step++;
    if (step === 1) {
      return {
        call: { name: 'ws_read', args: { path: 'src/app.ts' } },
        usage: { prompt_tokens: 10_000, completion_tokens: 1_000, prompt_tokens_details: { cached_tokens: 2_000 } },
      };
    }
    if (step === 2) {
      return {
        call: { name: 'exit_plan_mode', args: { plan: '1. Finish cleanly.' } },
        usage: { prompt_tokens: 12_000, completion_tokens: 500, prompt_tokens_details: { cached_tokens: 10_000 } },
      };
    }
    return {
      call: { name: 'finish', args: { summary: 'Done.' } },
      usage: { prompt_tokens: 20_000, completion_tokens: 2_000, prompt_tokens_details: { cached_tokens: 5_000 } },
    };
  };

  const conv = await createRun({ approval: 'all', planModel: 'big' });
  const res = await sendRun(conv.id, 'Inspect and finish');
  assert.equal(res.status, 200);

  const view = (await apiReq('GET', `/conversations/${conv.id}`)).json as {
    messages: {
      role: string;
      stats?: {
        usd?: number;
        costBreakdown?: {
          plan?: { steps: number; prompt: number; cached: number; out: number; usd: number; models?: string[] };
          execute?: { steps: number; prompt: number; cached: number; out: number; usd: number; models?: string[] };
        };
      };
    }[];
  };
  const reply = view.messages.findLast((m) => m.role === 'assistant');
  assert.ok(reply?.stats?.costBreakdown);
  const { plan, execute } = reply.stats.costBreakdown;
  assert.ok(plan && execute);

  // Plan: (8k*2 + 2k*0.5 + 1k*10)/1e6 + (2k*2 + 10k*0.5 + 0.5k*10)/1e6 = 0.027 + 0.014 = 0.041
  assert.equal(plan.steps, 2);
  assert.equal(plan.prompt, 22_000);
  assert.equal(plan.cached, 12_000);
  assert.equal(plan.out, 1_500);
  assert.deepEqual(plan.models, ['big']);
  assert.ok(Math.abs(plan.usd - 0.041) < 1e-9);

  // Execute: (15k*1 + 5k*0.2 + 2k*4)/1e6 = 0.024
  assert.equal(execute.steps, 1);
  assert.equal(execute.prompt, 20_000);
  assert.equal(execute.cached, 5_000);
  assert.equal(execute.out, 2_000);
  assert.deepEqual(execute.models, ['small']);
  assert.ok(Math.abs(execute.usd - 0.024) < 1e-9);

  assert.ok(Math.abs((reply.stats.usd ?? 0) - (plan.usd + execute.usd)) < 1e-9);
});

test('expandAgentCommand /plan includes Cross-file contracts guidance', () => {
  const expanded = expandAgentCommand('/plan Refactor combat loop') ?? '';
  assert.match(expanded, /## Cross-file contracts/);
  assert.match(expanded, /parameter types and units/);
});

test('compact and non-agent chats never invoke planner model or ultra effort', async (t) => {
  await apiReq('PUT', '/settings/agent-models', {
    plan: { providerId: 'p-main', model: 'big' },
    planEffort: 'high',
  });
  t.after(async () => {
    await apiReq('PUT', '/settings/agent-models', { plan: null, planEffort: null });
  });

  // 1) Normal non-agent chat with global planner configured -> never calls 'big', no plan tools
  seen.length = 0;
  onModel = () => ({ content: 'Regular chat reply.' });
  const chatConv = ((await apiReq('POST', '/conversations', {})).json as { conversation: { id: string } }).conversation;
  const chatRes = await sendRun(chatConv.id, 'Explain closures');
  assert.equal(chatRes.status, 200);
  assert.deepEqual(seen.map((b) => b.model), ['small']);
  assert.equal(toolNames(seen[0]).includes('exit_plan_mode'), false);
  assert.equal(toolNames(seen[0]).includes('enter_plan_mode'), false);

  // 2) /compact on normal chat with model: 'auto' uses session AI ('small'), not planner ('big')
  seen.length = 0;
  onModel = () => ({ content: 'Compact summary from session AI.' });
  const compactChatRes = await fetch(`${base}/conversations/${chatConv.id}/compact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId: 'p-main', model: 'auto', instructions: '' }),
  });
  await compactChatRes.text();
  assert.equal(compactChatRes.status, 200);
  assert.deepEqual(seen.map((b) => b.model), ['small']);

  // 3) Agent run -> 2-phase uses 'big' then 'small'; /compact on it even with agentEffort:'ultra' uses ONLY 'small'
  seen.length = 0;
  let step = 0;
  onModel = () => {
    step++;
    if (step === 1) return { call: { name: 'exit_plan_mode', args: { plan: 'Quick edit' } } };
    return { call: { name: 'finish', args: { summary: 'Agent done.' } } };
  };
  const agentConv = await createRun({ approval: 'all' });
  assert.equal((await sendRun(agentConv.id, 'Do something')).status, 200);
  assert.deepEqual(seen.map((b) => b.model), ['big', 'small']);

  seen.length = 0;
  onModel = () => ({ content: 'Agent summary from session model.' });
  const compactAgentRes = await fetch(`${base}/conversations/${agentConv.id}/compact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      providerId: 'p-main',
      model: 'auto',
      agentEffort: 'ultra',
      effort: 'medium',
      planEffort: 'high',
      instructions: '',
    }),
  });
  await compactAgentRes.text();
  assert.equal(compactAgentRes.status, 200);
  assert.deepEqual(seen.map((b) => b.model), ['small']);
  assert.equal(seen[0].tools?.length ?? 0, 0);
});
