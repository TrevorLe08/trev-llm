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

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-submod-test-'));
process.env.DATA_DIR = dataDir;
const { db, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { settings } = await import('../../src/routes/settings.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { tools } = await import('../../src/routes/tools.ts');

const work = realpathSync(mkdtempSync(path.join(tmpdir(), 'webgenai-submod-work-')));
mkdirSync(path.join(work, 'src'), { recursive: true });
writeFileSync(path.join(work, 'src', 'a.txt'), 'hello\n');

type Body = {
  model: string;
  messages: { role: string; content: unknown; reasoning_content?: unknown; tool_calls?: { extra_content?: unknown }[] }[];
  tools?: { function: { name: string } }[];
  reasoning_effort?: string;
};
type Call = { name: string; args: unknown; extra?: unknown };
type MockReply = { content?: string; call?: Call; calls?: Call[]; thinking?: string };
type MockHandler = (b: Body, signal?: AbortSignal) => MockReply | Promise<MockReply>;

let onMain: MockHandler = () => ({ call: { name: 'finish', args: { summary: 'done' } } });
let onPlan: MockHandler = () => ({ call: { name: 'finish', args: { summary: 'plan done' } } });
const mainSeen: Body[] = [];
const planSeen: Body[] = [];

function makeMock(seen: Body[], handler: () => MockHandler, models: { id: string; object: string; capabilities?: { reasoning?: boolean; vision?: boolean }; thinking_levels?: string[] }[]) {
  return http.createServer((req, res) => {
    if (req.url!.endsWith('/models')) {
      return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          object: 'list',
          data: models,
        }),
      );
    }
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', async () => {
      try {
        const b = JSON.parse(raw) as Body;
        seen.push(b);
        const ac = new AbortController();
        res.on('close', () => ac.abort());
        const r = await handler()(b, ac.signal);
        if (ac.signal.aborted || res.destroyed) return;
        const calls = r.calls ?? (r.call ? [r.call] : []);
        const delta = calls.length
          ? {
              role: 'assistant',
              ...(r.content ? { content: r.content } : {}),
              tool_calls: calls.map((c, i) => ({
                index: i,
                id: `c${seen.length}_${i}`,
                type: 'function',
                function: { name: c.name, arguments: JSON.stringify(c.args) },
                ...(c.extra ? { extra_content: c.extra } : {}),
              })),
            }
          : { role: 'assistant', content: r.content };
        const chunk = (c: object) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: b.model, ...c })}\n\n`;
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (r.thinking) res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', reasoning_content: r.thinking } }] }));
        res.write(chunk({ choices: [{ index: 0, delta }] }));
        res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: calls.length ? 'tool_calls' : 'stop' }] }));
        res.end('data: [DONE]\n\n');
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: (err as Error).message } }));
      }
    });
  });
}

const mainMock = makeMock(mainSeen, () => onMain, [
  { id: 'main-m', object: 'model' },
  { id: 'sub-m', object: 'model' },
  { id: 'vision-sub', object: 'model', capabilities: { vision: true } },
  { id: 'reason-m', object: 'model', capabilities: { reasoning: true } },
  { id: 'tl-m', object: 'model', thinking_levels: ['low', 'medium', 'high', 'xhigh'] },
  { id: 'cloudflare/deepseek-v4.1-flash', object: 'model' },
  { id: 'river/deepseek-v4.1-flash', object: 'model' },
]);
const planMock = makeMock(planSeen, () => onPlan, [
  { id: 'plan-m', object: 'model', capabilities: { reasoning: true } },
  { id: 'sub-m', object: 'model' },
]);
await once(mainMock.listen(0, '127.0.0.1'), 'listening');
await once(planMock.listen(0, '127.0.0.1'), 'listening');

const mainPort = (mainMock.address() as AddressInfo).port;
const planPort = (planMock.address() as AddressInfo).port;
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'p-main', 'Main', 'openai', `http://127.0.0.1:${mainPort}/v1`, '', 'local');
run('INSERT INTO providers (id, name, kind, base_url, api_key, location) VALUES (?, ?, ?, ?, ?, ?)', 'p-plan', 'PlanProv', 'openai', `http://127.0.0.1:${planPort}/v1`, '', 'local');

const app = express()
  .use(express.json())
  .use('/settings', settings)
  .use('/conversations', conversations)
  .use('/', chat)
  .use('/', tools);
app.use(((err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err instanceof ZodError ? 400 : 500;
  const message = err instanceof ZodError ? err.issues.map((i) => i.message).join('; ') : err.message;
  res.status(status).json({ error: message });
}) as ErrorRequestHandler);

const server = app.listen(0, '127.0.0.1');

await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(() => {
  server.close();
  mainMock.closeAllConnections();
  mainMock.close();
  planMock.closeAllConnections();
  planMock.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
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

async function sendRun(convId: string, content: string, agentEffort?: string, model = 'main-m') {
  const r = await fetch(`${base}/conversations/${convId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId: 'p-main', model, content, agentEffort }),
  });
  return { status: r.status, text: await r.text() };
}

test('GET/PUT /settings/agent-models and sub-provider delete protection', async () => {
  const ep = await apiReq('POST', '/settings/endpoints', { name: 'CustomPlan', api: 'openai', baseUrl: `http://127.0.0.1:${planPort}/v1`, apiKey: '' });
  assert.equal(ep.status, 200);
  const epId = ep.json.id as string;

  const saved = await apiReq('PUT', '/settings/agent-models', {
    plan: { providerId: epId, model: 'plan-m' },
    sub: { providerId: 'p-main', model: 'sub-m' },
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.json, {
    plan: {
      providerId: epId,
      model: 'plan-m',
      custom: { api: 'openai', apiKey: '', baseUrl: `http://127.0.0.1:${planPort}/v1`, hasKey: false },
    },
    sub: { providerId: 'p-main', model: 'sub-m' },
    more: [],
  });

  // Deleting sub-provider while used by agent tab fails 409
  const delBlocked = await apiReq('DELETE', `/settings/endpoints/${epId}`);
  assert.equal(delBlocked.status, 409);

  // Clear plan & sub
  const cleared = await apiReq('PUT', '/settings/agent-models', { plan: null, sub: null });
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.json, { plan: null, sub: null, more: [] });

  // a second subagent model on the endpoint also keeps it, and comes back without its key
  const more = await apiReq('PUT', '/settings/agent-models', { more: [{ providerId: epId, model: 'sub-2' }, { providerId: 'p-main', model: 'sub-3' }] });
  const list = more.json.more as { model: string; custom?: { apiKey: string } }[];
  assert.deepEqual(list.map((c) => c.model), ['sub-2', 'sub-3']);
  assert.equal(list[0].custom?.apiKey, '');
  assert.equal((await apiReq('DELETE', `/settings/endpoints/${epId}`)).status, 409);
  assert.deepEqual((await apiReq('PUT', '/settings/agent-models', { more: [] })).json.more, []);

  const delOk = await apiReq('DELETE', `/settings/endpoints/${epId}`);
  assert.equal(delOk.status, 200);
});

test('cross-provider planChoice runs step 1 on plan provider and strips foreign extras for main provider', async () => {
  mainSeen.length = 0;
  planSeen.length = 0;
  await apiReq('PUT', '/settings/agent-models', {
    plan: { providerId: 'p-plan', model: 'plan-m' },
    sub: null,
  });

  let planStep = 0;
  onPlan = () => {
    planStep++;
    if (planStep === 1) {
      return {
        thinking: 'foreign thought',
        call: { name: 'ws_list', args: {}, extra: { google: { thoughtSignature: 'sig-123' } } },
      };
    }
    return { call: { name: 'exit_plan_mode', args: { plan: '1. Finish cleanly.' } } };
  };
  onMain = () => ({
    call: { name: 'finish', args: { summary: 'all clear' } },
  });

  const conv = await createRun({ approval: 'all' });
  const res = await sendRun(conv.id, 'List files and finish');
  assert.equal(res.status, 200);
  assert.equal(planSeen.length, 2);
  assert.equal(planSeen.every((b) => b.model === 'plan-m'), true);
  assert.equal(mainSeen.length, 1);
  assert.equal(mainSeen[0].model, 'main-m');

  // Foreign reasoning_content and extra_content from plan provider must be stripped
  const assistantMsg = mainSeen[0].messages.find((m) => m.role === 'assistant');
  assert.ok(assistantMsg);
  assert.equal(assistantMsg.reasoning_content, undefined);
  assert.equal(assistantMsg.tool_calls?.[0]?.extra_content, undefined);

  await apiReq('PUT', '/settings/agent-models', { plan: null });
});

test('global subChoice runs every subagent, also the ones Ultracode asks to change files', async () => {
  mainSeen.length = 0;
  planSeen.length = 0;
  await apiReq('PUT', '/settings/agent-models', {
    plan: null,
    sub: { providerId: 'p-plan', model: 'sub-m' },
  });

  // 1) Normal mode: sub_agent uses subChoice (p-plan / sub-m) and stays read-only
  let subDone = false;
  onMain = () =>
    subDone
      ? { call: { name: 'finish', args: { summary: 'read ok' } } }
      : ((subDone = true), { call: { name: 'sub_agent', args: { role: 'Reader', task: 'Read src/a.txt' } } });
  onPlan = (b) => {
    // Verify read-only subagent has no ws_write, run_command, ask_user, finish, or sub_agent
    const toolNames = (b.tools ?? []).map((t) => t.function.name);
    assert.ok(toolNames.includes('ws_read'));
    assert.ok(!toolNames.includes('ws_write'));
    assert.ok(!toolNames.includes('run_command'));
    assert.ok(!toolNames.includes('ask_user'));
    assert.ok(!toolNames.includes('finish'));
    assert.ok(!toolNames.includes('sub_agent'));
    return { call: { name: 'report', args: { findings: 'hello' } } };
  };

  const normalConv = await createRun({ approval: 'all' });
  await sendRun(normalConv.id, 'Use a subagent to check src/a.txt', 'low');
  assert.equal(planSeen.length, 1);
  assert.equal(planSeen[0].model, 'sub-m');

  // 2) Ultracode: every subagent runs on subChoice, the one asked to change files too
  mainSeen.length = 0;
  planSeen.length = 0;
  let step = 0;
  onPlan = (b) => {
    const sys = String(b.messages[0]?.content ?? '');
    const toolNames = (b.tools ?? []).map((t) => t.function.name);
    if (!sys.includes('The agent asked you to make changes')) return { call: { name: 'report', args: { findings: 'read it' } } };
    assert.ok(toolNames.includes('ws_write'));
    assert.ok(toolNames.includes('run_command'));
    assert.ok(!toolNames.includes('sub_agent'));
    assert.ok(!toolNames.includes('ask_user'));
    return b.messages.some((m) => m.role === 'tool')
      ? { call: { name: 'report', args: { findings: 'created src/worker.txt' } } }
      : { call: { name: 'ws_write', args: { path: 'src/worker.txt', content: 'from worker\n' } } };
  };
  onMain = () => {
    step++;
    if (step === 1) return { call: { name: 'sub_agent', args: { role: 'Writer', mode: 'write', scope: 'src/', task: 'Write src/worker.txt' } } };
    if (step === 2) return { call: { name: 'sub_agent', args: { role: 'Reader', task: 'Check src/a.txt' } } };
    return { call: { name: 'finish', args: { summary: 'worker finished' } } };
  };

  const ultraConv = await createRun({ approval: 'all' });
  const ultraRes = await sendRun(ultraConv.id, 'Write src/worker.txt', 'ultra');
  assert.equal(ultraRes.status, 200);
  assert.ok(!ultraRes.text.includes('event: error'), ultraRes.text);
  assert.ok(planSeen.length >= 3 && planSeen.every((b) => b.model === 'sub-m')); // writer (2 rounds) and reader
  assert.equal(mainSeen.length, 3); // the run's own three steps only
  assert.equal(readFileSync(path.join(work, 'src', 'worker.txt'), 'utf8'), 'from worker\n');

  await apiReq('PUT', '/settings/agent-models', { sub: null });
});

test('Ultracode worker subagent honors approval (deny blocks write, allow writes file)', async () => {
  mainSeen.length = 0;
  let step = 0;
  onMain = (b) => {
    const isSub = b.messages[0]?.role === 'system' && String(b.messages[0].content).includes('The agent asked you to make changes');
    if (isSub) {
      const toolMsgs = b.messages.filter((m) => m.role === 'tool');
      if (toolMsgs.length === 0) {
        return { call: { name: 'ws_write', args: { path: 'src/denied.txt', content: 'nope\n' } } };
      }
      if (toolMsgs.length === 1) {
        assert.match(String(toolMsgs[0].content), /denied this tool call/);
        return { call: { name: 'ws_write', args: { path: 'src/allowed.txt', content: 'yes\n' } } };
      }
      return { call: { name: 'report', args: { findings: 'wrote allowed.txt, denied.txt was rejected' } } };
    }
    step++;
    if (step === 1) return { call: { name: 'sub_agent', args: { role: 'Worker', mode: 'write', scope: 'src/', task: 'Write files' } } };
    return { call: { name: 'finish', args: { summary: 'done with approval' } } };
  };

  const conv = await createRun({ approval: 'ask' });
  const streamPromise = fetch(`${base}/conversations/${conv.id}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId: 'p-main', model: 'main-m', content: 'Run worker', agentEffort: 'ultra' }),
  });

  // Read SSE stream and respond to pending subagent tool calls in order (1st deny, 2nd allow)
  const r = await streamPromise;
  assert.equal(r.status, 200);
  const reader = r.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const decided = new Set<string>();
  let count = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const events = buf.split('\n\n');
    buf = events.pop() ?? '';
    for (const ev of events) {
      const dataLine = ev.split('\n').find((l) => l.startsWith('data: '));
      if (!dataLine || !ev.includes('event: tool')) continue;
      const call = JSON.parse(dataLine.slice(6)) as { id: string; status: string; sub?: { steps: { id: string; status: string }[] } };
      // Find assistant message id from DB
      const msg = db.prepare("SELECT id FROM messages WHERE conversation_id = ? AND role = 'assistant' ORDER BY created_at DESC LIMIT 1").get(conv.id) as { id: string } | undefined;
      for (const s of call.sub?.steps ?? []) {
        if (s.status === 'pending' && !decided.has(s.id) && msg) {
          decided.add(s.id);
          count++;
          await apiReq('POST', '/tool-calls/decide', {
            messageId: msg.id,
            callId: s.id,
            decision: count === 1 ? 'deny' : 'allow',
          });
        }
      }
    }
  }

  assert.equal(count, 2);
  assert.equal(existsSync(path.join(work, 'src', 'denied.txt')), false);
  assert.equal(readFileSync(path.join(work, 'src', 'allowed.txt'), 'utf8'), 'yes\n');
});

test('Ultracode worker subagent refuses writes outside its assigned scope', async () => {
  mainSeen.length = 0;
  let workerCalled = false;
  onMain = (b) => {
    const isSub = b.messages[0]?.role === 'system' && String(b.messages[0].content).includes('The agent asked you to make changes');
    if (isSub) {
      const toolMsgs = b.messages.filter((m) => m.role === 'tool');
      if (toolMsgs.length === 0) return { call: { name: 'ws_write', args: { path: 'outside.txt', content: 'nope\n' } } };
      assert.match(String(toolMsgs[0].content), /outside your assigned scope/);
      return { call: { name: 'report', args: { findings: 'blocked outside scope' } } };
    }
    if (!workerCalled) {
      workerCalled = true;
      return { call: { name: 'sub_agent', args: { role: 'ScopedWriter', mode: 'write', scope: 'src/', task: 'Write outside.txt' } } };
    }
    return { call: { name: 'finish', args: { summary: 'scope enforced' } } };
  };

  const conv = await createRun({ approval: 'all' });
  const res = await sendRun(conv.id, 'Test scope enforcement', 'ultra');
  assert.equal(res.status, 200);
  assert.equal(existsSync(path.join(work, 'outside.txt')), false);
});

test('flexible subagent: default uses main model with same/lower effort, explicit model resolves across providers', async () => {
  await apiReq('PUT', '/settings/agent-models', { plan: null, sub: null });
  mainSeen.length = 0;
  planSeen.length = 0;

  let turn = 0;
  onMain = (b) => {
    const sys = String(b.messages[0]?.content ?? '');
    if (sys.startsWith('You are a helper') || sys.includes('The agent asked you to make changes')) {
      return { call: { name: 'report', args: { findings: `ran on ${b.model} at ${b.reasoning_effort ?? 'none'}` } } };
    }
    turn++;
    if (turn === 1) {
      return {
        calls: [
          { name: 'sub_agent', args: { role: 'SameEffort', effort: 'same', task: 'Check A' } },
          { name: 'sub_agent', args: { role: 'LowerEffort', effort: 'lower', task: 'Check B' } },
        ],
      };
    }
    return { call: { name: 'finish', args: { summary: 'both checked' } } };
  };

  const conv1 = await createRun({ approval: 'all' });
  const res1 = await sendRun(conv1.id, 'Use subagents to check A and B', 'high', 'reason-m');
  assert.equal(res1.status, 200);
  const subReqs = mainSeen.filter((b) => String(b.messages[0]?.content ?? '').startsWith('You are a helper'));
  assert.equal(subReqs.length, 2);
  assert.ok(subReqs.every((r) => r.model === 'reason-m'));
  assert.deepEqual(
    subReqs.map((r) => r.reasoning_effort).sort(),
    ['high', 'medium'],
  );

  // Explicit model requested by user resolves across providers (`plan-m` on `p-plan`), even in Ultracode
  mainSeen.length = 0;
  planSeen.length = 0;
  let step2 = 0;
  let toolMsgs2: string[] = [];
  onPlan = (b) => ({ call: { name: 'report', args: { findings: `plan prov saw ${b.model}` } } });
  onMain = (b) => {
    step2++;
    if (step2 === 1) {
      return {
        calls: [
          { name: 'sub_agent', args: { role: 'NamedModel', model: 'plan-m', task: 'Inspect with plan-m' } },
          { name: 'sub_agent', args: { role: 'MissingModel', model: 'does-not-exist-xyz', task: 'Should report error cleanly' } },
        ],
      };
    }
    toolMsgs2 = b.messages.filter((m) => m.role === 'tool' || m.role === 'user').map((m) => String(m.content)); // reports come as messages (background subagents)
    return { call: { name: 'finish', args: { summary: 'explicit model and error handled' } } };
  };

  const conv2 = await createRun({ approval: 'all' });
  const res2 = await sendRun(conv2.id, 'Run subagent on plan-m', 'ultra', 'reason-m');
  assert.equal(res2.status, 200);
  assert.equal(planSeen.length, 1);
  assert.equal(planSeen[0].model, 'plan-m');
  assert.ok(toolMsgs2.some((t) => t.includes('plan prov saw plan-m')));
  assert.ok(toolMsgs2.some((t) => t.includes('was not found')));
});

test('write-mode subAgentTool reveals one pending call at a time and deduplicates against usedIds', async () => {
  const { subAgentTool } = await import('../../src/agent/sub.ts');
  const { agentTools } = await import('../../src/agent/tools.ts');
  const { withEntries } = await import('../../src/tools/index.ts');
  const baseTs = withEntries(null, agentTools(work, 'ask', false))!;
  const usedIds = new Set(['dup_1']);
  const pendingAtApprove: number[] = [];
  const approvedIds: string[] = [];
  let round = 0;
  const [, sub] = subAgentTool({
    dir: work,
    toolset: () => baseTs,
    model: () => 'main-m',
    context: () => 128_000,
    note: () => {},
    allowWrite: true,
    usedIds,
    round: async () => {
      round++;
      if (round === 1) {
        return {
          text: '',
          calls: [
            { id: 'dup_1', name: 'ws_write', args: JSON.stringify({ path: 'src/x1.txt', content: '1' }) },
            { id: 'dup_2', name: 'ws_write', args: JSON.stringify({ path: 'src/x2.txt', content: '2' }) },
          ],
        };
      }
      return { text: '', calls: [{ id: 'rep_1', name: 'report', args: JSON.stringify({ findings: 'wrote both' }) }] };
    },
    approve: async (call) => {
      approvedIds.push(call.id);
      return 'allow';
    },
  });

  let maxPendingSeen = 0;
  const res = await sub.run(
    { role: 'Writer', task: 'Write two files', mode: 'write' },
    new AbortController().signal,
    (patch) => {
      const nPending = (patch.sub?.steps ?? []).filter((s) => s.status === 'pending').length;
      if (nPending > maxPendingSeen) maxPendingSeen = nPending;
      pendingAtApprove.push(nPending);
    },
  );
  assert.equal(res.ok, true);
  assert.equal(maxPendingSeen, 1); // never shows 2 pending calls at once
  assert.equal(approvedIds.length, 2);
  assert.notEqual(approvedIds[0], 'dup_1'); // collided with usedIds, so regenerated
  assert.equal(approvedIds[1], 'dup_2');
  rmSync(path.join(work, 'src', 'x1.txt'), { force: true });
  rmSync(path.join(work, 'src', 'x2.txt'), { force: true });
});

test('a subagent that reported takes a follow-up with what it read, reports its usage, can be stopped alone and closed', async () => {
  const { subAgentTool, subAgentCloseTool, stopHelper } = await import('../../src/agent/sub.ts');
  const { agentTools } = await import('../../src/agent/tools.ts');
  const { withEntries } = await import('../../src/tools/index.ts');
  const baseTs = withEntries(null, agentTools(work, 'ask', false))!;
  const seen: string[][] = []; // the user messages each request had
  let hang: ((v: void) => void) | undefined;
  const [, sub] = subAgentTool({
    dir: work,
    toolset: () => baseTs,
    model: () => 'main-m',
    context: () => 1000,
    note: () => {},
    chatId: 'chat-follow',
    round: async (messages, _tools, _target, signal) => {
      const asks = messages.filter((m) => m.role === 'user').map((m) => String(m.content));
      seen.push(asks);
      if (asks.at(-1) === 'never ends') {
        await new Promise<void>((resolve) => {
          hang = resolve;
          signal?.addEventListener('abort', () => resolve());
        });
        return { text: '', calls: [] };
      }
      return { text: '', calls: [{ id: `r${seen.length}`, name: 'report', args: JSON.stringify({ findings: `answer ${seen.length}` }) }], usage: { prompt: 400, cached: 100, out: 20, usd: 0.5 } };
    },
  });
  const ups: { id?: string; usage?: { prompt: number; usd: number; last?: number }; window?: number; continues?: boolean }[] = [];
  const first = await sub.run({ task: 'find the price' }, new AbortController().signal, (p) => p.sub && ups.push(p.sub));
  const id = /^\[subagent (\w+)\] answer 1$/.exec(first.text)?.[1];
  assert.ok(id, first.text);
  assert.deepEqual({ ...ups.at(-1)!.usage }, { prompt: 400, cached: 100, out: 20, usd: 0.5, last: 400 });
  assert.equal(ups.at(-1)!.window, 1000);

  const again = await sub.run({ task: 'and the tax?', continue: id }, new AbortController().signal, (p) => p.sub && ups.push(p.sub));
  assert.equal(again.text, `[subagent ${id}] answer 2`);
  assert.deepEqual(seen[1], ['find the price', 'and the tax?']); // it still has its first job and report
  assert.equal(ups.at(-1)!.id, id);
  assert.equal(ups.at(-1)!.continues, true);

  // the user's Stop for this one subagent: it ends, without stopping the run
  const run = new AbortController();
  let busyId = '';
  const stopped = sub.run({ task: 'never ends' }, run.signal, (p) => void (busyId = p.sub?.id ?? busyId));
  while (!hang) await new Promise((r) => setTimeout(r, 5));
  assert.ok(busyId && busyId !== id);
  assert.ok(stopHelper(busyId));
  const end = await stopped;
  assert.equal(end.ok, false);
  assert.match(end.text, /user stopped this subagent/);
  assert.equal(run.signal.aborted, false);

  const [, close] = subAgentCloseTool('chat-follow');
  assert.match((await close.run({ ids: [id] }, new AbortController().signal)).text, new RegExp(`Closed ${id}`));
  const gone = await sub.run({ task: 'more', continue: id }, new AbortController().signal);
  assert.equal(gone.ok, false);
  assert.match(gone.text, /No subagent/);
});

test('/plan keeps mustPlan active after "Change the plan" even in approval: all mode', async (t) => {
  const { awaitsDecision, decide } = await import('../../src/tools/index.ts');
  const { getJob } = await import('../../src/core/jobs.ts');
  const conv = await createRun({ approval: 'all' });
  t.after(() => rmSync(path.join(work, 'src', 'b.txt'), { force: true }));

  // Turn 1: /plan -> agent shows plan via ask_user
  onMain = () => ({
    call: {
      name: 'ask_user',
      args: { plan: '# Plan\n1. Edit a.txt', questions: [{ question: 'Proceed with this plan?', options: ['Proceed', 'Change the plan'] }] },
    },
  });
  const t1 = await sendRun(conv.id, '/plan Edit src/a.txt');
  assert.equal(t1.status, 200);

  // Turn 2: user rejects the plan ("Change the plan"), then model tries to edit a file -> must still ask once (PLAN_KEY)
  let t2Step = 0;
  let deniedTextSaw = '';
  onMain = (b) => {
    t2Step++;
    if (t2Step === 1) return { call: { name: 'ws_write', args: { path: 'src/b.txt', content: 'early' } } };
    deniedTextSaw = String(b.messages.findLast((m) => m.role === 'tool')?.content ?? '');
    return {
      call: {
        name: 'ask_user',
        args: { plan: '# Revised Plan\n1. Create b.txt', questions: [{ question: 'Proceed with this plan?', options: ['Proceed', 'Change the plan'] }] },
      },
    };
  };
  const runningT2 = sendRun(conv.id, 'Change the plan: touch b.txt instead');
  let replyId = '';
  try {
    for (let i = 0; i < 100 && !replyId; i++) {
      await new Promise((r) => setTimeout(r, 25));
      const got = await apiReq('GET', `/conversations/${conv.id}`);
      replyId = (got.json.active as string) ?? '';
    }
    assert.ok(replyId, 'expected turn 2 to be active waiting for plan-first approval');
    for (let i = 0; i < 100 && !awaitsDecision(replyId); i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(awaitsDecision(replyId), true, 'expected ws_write to pause for plan-first approval');
    const pendingCall = (getJob(replyId)?.events ?? [])
      .map((ev) => {
        const m = /^event: tool\ndata: (.+)/m.exec(ev);
        return m ? (JSON.parse(m[1]) as { id: string; status: string; once?: boolean }) : null;
      })
      .findLast((c) => c?.status === 'pending');
    assert.ok(pendingCall, 'expected pending tool SSE event');
    assert.equal(pendingCall.once, true);
    decide(`${replyId}/${pendingCall.id}`, 'deny');
  } finally {
    if (replyId && awaitsDecision(replyId)) await apiReq('POST', `/messages/${replyId}/stop`, {}).catch(() => undefined);
  }
  const t2 = await runningT2;
  assert.equal(t2.status, 200);
  assert.match(deniedTextSaw, /denied/i);
  assert.equal(existsSync(path.join(work, 'src', 'b.txt')), false);

  // Turn 3: user approves the revised plan ("Proceed") -> ws_write runs without asking in approval: all mode
  let t3Step = 0;
  onMain = () => {
    t3Step++;
    if (t3Step === 1) return { call: { name: 'ws_write', args: { path: 'src/b.txt', content: 'approved' } } };
    return { call: { name: 'finish', args: { summary: 'done' } } };
  };
  const t3 = await sendRun(conv.id, 'Proceed');
  assert.equal(t3.status, 200);
  assert.equal(existsSync(path.join(work, 'src', 'b.txt')), true);
});

test('background subagent lets main agent work concurrently, then waits via sub_agent_wait', async () => {
  mainSeen.length = 0;
  let releaseSub!: () => void;
  const subGate = new Promise<void>((r) => (releaseSub = r));
  let subStarted!: () => void;
  const subStartedP = new Promise<void>((r) => (subStarted = r));
  let mainStep = 0;
  const events: string[] = [];

  onMain = async (b) => {
    const sys = String(b.messages[0]?.content ?? '');
    if (sys.startsWith('You are a helper')) {
      events.push('sub:start');
      subStarted();
      await subGate;
      events.push('sub:finish');
      return { call: { name: 'report', args: { findings: 'sub checked a.txt' } } };
    }
    mainStep++;
    if (mainStep === 1) {
      events.push('main:spawn');
      return { call: { name: 'sub_agent', args: { role: 'Checker', task: 'Inspect workspace' } } };
    }
    if (mainStep === 2) {
      await subStartedP;
      events.push('main:read');
      return { call: { name: 'ws_read', args: { path: 'src/a.txt' } } };
    }
    if (mainStep === 3) {
      events.push('main:wait');
      // Release subagent shortly after main enters sub_agent_wait
      setTimeout(() => releaseSub(), 60);
      return { call: { name: 'sub_agent_wait', args: {} } };
    }
    events.push('main:finish');
    return { call: { name: 'finish', args: { summary: 'all done' } } };
  };

  const conv = await createRun({ approval: 'all' });
  const res = await sendRun(conv.id, 'Use subagents to inspect while you read src/a.txt');
  assert.equal(res.status, 200);
  assert.match(res.text, /"key":"sub_wait"/);
  assert.ok(events.indexOf('main:read') < events.indexOf('sub:finish'), `expected main:read before sub:finish, got ${events.join(', ')}`);
  assert.ok(events.indexOf('sub:finish') < events.indexOf('main:finish'), `expected sub:finish before main:finish, got ${events.join(', ')}`);
});

test('text-only pause while background subagent works waits without failing, then resumes with report', async () => {
  mainSeen.length = 0;
  let releaseSub!: () => void;
  const subGate = new Promise<void>((r) => (releaseSub = r));
  let mainStep = 0;
  let sawReport = false;

  onMain = async (b) => {
    const sys = String(b.messages[0]?.content ?? '');
    if (sys.startsWith('You are a helper')) {
      await subGate;
      return { call: { name: 'report', args: { findings: 'helper result 42' } } };
    }
    mainStep++;
    if (mainStep === 1) return { call: { name: 'sub_agent', args: { role: 'Scout', task: 'Find answer' } } };
    if (mainStep === 2) {
      setTimeout(() => releaseSub(), 60);
      return { content: 'I delegated the search to Scout and am waiting for the result.' };
    }
    sawReport = b.messages.some((m) => m.role === 'user' && String(m.content).includes('helper result 42'));
    return { call: { name: 'finish', args: { summary: 'got 42' } } };
  };

  const conv = await createRun({ approval: 'all' });
  const res = await sendRun(conv.id, 'Use a subagent to find the answer');
  assert.equal(res.status, 200);
  assert.equal(sawReport, true);
  assert.match(res.text, /"key":"sub_wait"/);
  assert.doesNotMatch(res.text, /kept answering without calling a tool/);
});

test('stopping one running subagent via POST /helpers/:id/stop aborts its request immediately and wakes waiting agent', async () => {
  mainSeen.length = 0;
  let mainStep = 0;
  let subAborted = false;
  let sawStoppedReport = false;
  let subEntered!: () => void;
  const subEnteredP = new Promise<void>((r) => (subEntered = r));

  onMain = async (b, signal) => {
    const sys = String(b.messages[0]?.content ?? '');
    if (sys.startsWith('You are a helper')) {
      subEntered();
      await new Promise<void>((resolve) => {
        if (signal?.aborted) {
          subAborted = true;
          return resolve();
        }
        signal?.addEventListener('abort', () => {
          subAborted = true;
          resolve();
        }, { once: true });
      });
      return { content: '' };
    }
    mainStep++;
    if (mainStep === 1) return { call: { name: 'sub_agent', args: { role: 'HangingHelper', task: 'Hang until stopped' } } };
    if (mainStep === 2) return { call: { name: 'sub_agent_wait', args: {} } };
    sawStoppedReport = b.messages.some((m) => m.role === 'user' && String(m.content).includes('The user stopped this subagent'));
    return { call: { name: 'finish', args: { summary: 'continued after subagent stop' } } };
  };

  const conv = await createRun({ approval: 'all' });
  const running = sendRun(conv.id, 'Use a subagent to hang');
  await subEnteredP;

  const { getJob } = await import('../../src/core/jobs.ts');
  let replyId = '';
  let subId = '';
  for (let i = 0; i < 100 && !subId; i++) {
    await new Promise((r) => setTimeout(r, 20));
    const got = await apiReq('GET', `/conversations/${conv.id}`);
    replyId = (got.json.active as string) ?? '';
    const events = replyId ? (getJob(replyId)?.events ?? []) : [];
    for (const ev of events) {
      const m = /^event: tool\ndata: (.+)/m.exec(ev);
      if (!m) continue;
      const call = JSON.parse(m[1]) as { name?: string; sub?: { id?: string } };
      if (call.name === 'sub_agent' && call.sub?.id) subId = call.sub.id;
    }
  }
  assert.ok(subId, 'expected sub.id in SSE tool event immediately');
  const stopRes = await apiReq('POST', `/helpers/${subId}/stop`, {});
  assert.equal(stopRes.status, 200);

  const res = await running;
  assert.equal(res.status, 200);
  assert.equal(subAborted, true);
  assert.equal(sawStoppedReport, true);
});

test('POST /messages/:id/say wakes sub_agent_wait promptly while subagent still runs', async () => {
  mainSeen.length = 0;
  let releaseSub!: () => void;
  const subGate = new Promise<void>((r) => (releaseSub = r));
  let mainStep = 0;
  let sawMidRun = false;

  onMain = async (b) => {
    const sys = String(b.messages[0]?.content ?? '');
    if (sys.startsWith('You are a helper')) {
      await subGate;
      return { call: { name: 'report', args: { findings: 'late report' } } };
    }
    mainStep++;
    if (mainStep === 1) return { call: { name: 'sub_agent', args: { role: 'SlowWorker', task: 'Slow work' } } };
    if (mainStep === 2) return { call: { name: 'sub_agent_wait', args: {} } };
    sawMidRun = b.messages.some((m) => m.role === 'user' && String(m.content).includes('skip waiting'));
    releaseSub();
    return { call: { name: 'finish', args: { summary: 'woke on user message' } } };
  };

  const conv = await createRun({ approval: 'all' });
  const running = sendRun(conv.id, 'Use a subagent to work slowly');
  const { getJob } = await import('../../src/core/jobs.ts');
  let replyId = '';
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 20));
    const got = await apiReq('GET', `/conversations/${conv.id}`);
    replyId = (got.json.active as string) ?? '';
    const events = replyId ? (getJob(replyId)?.events ?? []) : [];
    if (events.some((ev) => ev.includes('"key":"sub_wait"'))) break;
  }
  assert.ok(replyId);
  const sayRes = await apiReq('POST', `/messages/${replyId}/say`, { content: 'skip waiting' });
  assert.equal(sayRes.status, 200);

  const res = await running;
  assert.equal(res.status, 200);
  assert.equal(sawMidRun, true);
});

test('subagent model routing keeps vendor prefix and blocks unconfigured models when list is set', async () => {
  await apiReq('PUT', '/settings/agent-models', {
    plan: null,
    sub: { providerId: 'p-main', model: 'river/deepseek-v4.1-flash' },
    more: [],
  });
  mainSeen.length = 0;

  let turn = 0;
  let sawRejected = '';
  let enumVals: string[] | undefined;
  onMain = (b) => {
    const sys = String(b.messages[0]?.content ?? '');
    if (sys.startsWith('You are a helper')) {
      return { call: { name: 'report', args: { findings: `used ${b.model}` } } };
    }
    turn++;
    if (turn === 1) {
      const subDef = b.tools?.find((t) => t.function.name === 'sub_agent') as { function: { parameters?: { properties?: { model?: { enum?: string[] } } } } } | undefined;
      enumVals = subDef?.function.parameters?.properties?.model?.enum;
      return {
        calls: [
          { name: 'sub_agent', args: { role: 'RiverByBare', model: 'deepseek-v4.1-flash', task: 'Bare name check' } },
          { name: 'sub_agent', args: { role: 'ForbiddenCloudflare', model: 'cloudflare/deepseek-v4.1-flash', task: 'Should reject unconfigured provider prefix' } },
        ],
      };
    }
    sawRejected = b.messages.filter((m) => m.role === 'user' || m.role === 'tool').map((m) => String(m.content)).join('\n');
    return { call: { name: 'finish', args: { summary: 'done' } } };
  };

  const conv1 = await createRun({ approval: 'all' });
  const r1 = await sendRun(conv1.id, 'Use a subagent to check src/a.txt');
  assert.equal(r1.status, 200);
  assert.deepEqual(enumVals, ['river/deepseek-v4.1-flash']);
  const subCalls1 = mainSeen.filter((b) => String(b.messages[0]?.content ?? '').startsWith('You are a helper'));
  assert.equal(subCalls1.length, 1);
  assert.equal(subCalls1[0].model, 'river/deepseek-v4.1-flash');
  assert.match(sawRejected, /not in the configured subagent models/i);

  // Default mode (no subagent list set): bare basename resolves to active run model `river/deepseek-v4.1-flash`, NOT `cloudflare/...`
  await apiReq('PUT', '/settings/agent-models', { sub: null, more: [] });
  mainSeen.length = 0;
  let turn2 = 0;
  onMain = (b) => {
    const sys = String(b.messages[0]?.content ?? '');
    if (sys.startsWith('You are a helper')) return { call: { name: 'report', args: { findings: `used ${b.model}` } } };
    turn2++;
    if (turn2 === 1) {
      return { call: { name: 'sub_agent', args: { role: 'SameFamily', model: 'deepseek-v4.1-flash', task: 'Check default' } } };
    }
    return { call: { name: 'finish', args: { summary: 'done' } } };
  };
  const conv2 = await createRun({ approval: 'all' });
  const r2 = await sendRun(conv2.id, 'Use subagents to inspect', 'high', 'river/deepseek-v4.1-flash');
  assert.equal(r2.status, 200);
  const subCalls2 = mainSeen.filter((b) => String(b.messages[0]?.content ?? '').startsWith('You are a helper'));
  assert.equal(subCalls2.length, 1);
  assert.equal(subCalls2[0].model, 'river/deepseek-v4.1-flash');
});

test('AI and API can remove old/failed commands and subagents while persisting hidden state', async () => {
  mainSeen.length = 0;
  let mainStep = 0;
  onMain = (b) => {
    const sys = String(b.messages[0]?.content ?? '');
    if (sys.startsWith('You are a helper')) {
      if (sys.includes('fail') || String(b.messages[1]?.content ?? '').includes('FAIL')) {
        return { content: '' };
      }
      return { call: { name: 'report', args: { findings: 'helper ok' } } };
    }
    mainStep++;
    if (mainStep === 1) {
      return {
        calls: [
          { name: 'run_command', args: { command: 'node -e "console.log(123)"' } },
          { name: 'run_command', args: { command: 'node -e "process.exit(2)"' } },
          { name: 'sub_agent', args: { role: 'FailSub', task: 'FAIL please' } },
          { name: 'sub_agent', args: { role: 'OkSub', task: 'SUCCEED please' } },
        ],
      };
    }
    if (mainStep === 2) {
      return {
        calls: [
          { name: 'command_remove', args: { cleanup: 'failed' } },
          { name: 'sub_agent_close', args: { cleanup: 'failed' } },
        ],
      };
    }
    return { call: { name: 'finish', args: { summary: 'cleaned failed items' } } };
  };

  const conv = await createRun({ approval: 'all' });
  const res = await sendRun(conv.id, 'Use subagents to run checks');
  assert.equal(res.status, 200);

  const afterAi = await apiReq('GET', `/conversations/${conv.id}`);
  const optsAi = JSON.parse((afterAi.json.conversation as { agent_json: string }).agent_json) as { hiddenCommands?: string[]; hiddenHelpers?: string[] };
  assert.equal(optsAi.hiddenCommands?.length, 1);
  assert.equal(optsAi.hiddenHelpers?.length, 1);

  // User API removes remaining finished commands and finished subagents
  const rmCmds = await apiReq('POST', `/conversations/${conv.id}/commands/remove`, { cleanup: 'finished' });
  assert.equal(rmCmds.status, 200);
  const rmHelpers = await apiReq('POST', `/conversations/${conv.id}/helpers/remove`, { cleanup: 'finished' });
  assert.equal(rmHelpers.status, 200);

  const afterUser = await apiReq('GET', `/conversations/${conv.id}`);
  const optsUser = JSON.parse((afterUser.json.conversation as { agent_json: string }).agent_json) as { hiddenCommands?: string[]; hiddenHelpers?: string[] };
  assert.equal(optsUser.hiddenCommands?.length, 2);
  assert.equal(optsUser.hiddenHelpers?.length, 2);
});

test('cloud agent preserves requested effort on intermediate/finish steps and defaults read subagents to same effort', async () => {
  await apiReq('PUT', '/settings/agent-models', { plan: null, sub: null, more: [] });
  mainSeen.length = 0;
  run('UPDATE providers SET location = ?, category = ? WHERE id = ?', 'cloud', 'cloud', 'p-main');
  try {
    let mainStep = 0;
    const seenMainEfforts: (string | undefined)[] = [];
    const seenSubEfforts: (string | undefined)[] = [];

    onMain = (b) => {
      if (!b.tools?.some((t) => t.function.name === 'finish')) {
        seenSubEfforts.push(b.reasoning_effort);
        return { call: { name: 'report', args: { findings: 'sub checked' } } };
      }
      mainStep++;
      seenMainEfforts.push(b.reasoning_effort);
      if (mainStep === 1) {
        return {
          calls: [
            { name: 'ws_read', args: { path: 'src/a.txt' } },
            { name: 'sub_agent', args: { role: 'DefaultRead', task: 'Inspect codebase' } },
          ],
        };
      }
      if (mainStep === 2) {
        return { call: { name: 'sub_agent_wait', args: {} } };
      }
      return { call: { name: 'finish', args: { summary: 'done at full effort' } } };
    };

    const conv = await createRun({ approval: 'all' });
    const res = await sendRun(conv.id, 'Use a subagent to inspect the files', 'high', 'reason-m');
    assert.equal(res.status, 200);
    assert.deepEqual(seenMainEfforts, ['high', 'high', 'high']);
    assert.deepEqual(seenSubEfforts, ['high']);
  } finally {
    run('UPDATE providers SET location = ?, category = ? WHERE id = ?', 'local', '', 'p-main');
  }
});

test('cloud agent supports direct plain-text finish with self-checks and parses 9Router thinking_levels', async () => {
  const { listModels, capEffort, getProvider } = await import('../../src/models/providers.ts');
  const pMain = getProvider('p-main');
  const listed = await listModels(pMain);
  const tl = listed.find((m) => m.id === 'tl-m');
  assert.deepEqual(tl?.reasoning, ['low', 'medium', 'high', 'xhigh']);
  assert.equal(capEffort(tl?.reasoning, 'max'), 'xhigh');

  run('UPDATE providers SET location = ?, category = ? WHERE id = ?', 'cloud', 'cloud', 'p-main');
  const appTs = path.join(work, 'src', 'app.ts');
  writeFileSync(appTs, 'export const x = 1;\n');
  try {
    // 1) Read-only review ends cleanly in plain text without calling finish
    mainSeen.length = 0;
    let step = 0;
    onMain = () => {
      step++;
      if (step === 1) return { call: { name: 'ws_read', args: { path: 'src/a.txt' } } };
      return { content: 'Full review text without calling finish.' };
    };
    const conv1 = await createRun({ approval: 'all' });
    const res1 = await sendRun(conv1.id, 'Review src/a.txt', 'high', 'reason-m');
    assert.equal(res1.status, 200);
    const v1 = await apiReq('GET', `/conversations/${conv1.id}`);
    const last1 = (v1.json.messages as { role: string; content: string; stats?: { finishReason?: string } }[]).at(-1)!;
    assert.equal(last1.role, 'assistant');
    assert.equal(last1.content, 'Full review text without calling finish.');
    assert.equal(last1.stats?.finishReason, 'stop');

    // 2) Code edit followed by plain text triggers finish self-check before allowing finish
    mainSeen.length = 0;
    step = 0;
    let sawSelfCheck = false;
    onMain = (b) => {
      step++;
      if (step === 1) return { call: { name: 'ws_edit', args: { path: 'src/app.ts', old_str: 'x = 1', new_str: 'x = 2' } } };
      if (step === 2) return { content: 'Done editing.' };
      const lastMsg = String(b.messages.at(-1)?.content ?? '');
      if (lastMsg.includes('Not finished: you changed')) sawSelfCheck = true;
      return { content: 'Verified and complete.' };
    };
    const conv2 = await createRun({ approval: 'all' });
    const res2 = await sendRun(conv2.id, 'Edit src/app.ts', 'high', 'reason-m');
    assert.equal(res2.status, 200);
    assert.equal(sawSelfCheck, true);
  } finally {
    rmSync(appTs, { force: true });
    run('UPDATE providers SET location = ?, category = ? WHERE id = ?', 'local', '', 'p-main');
  }
});

test('agent-models persists planEffort and browser choice with roles-summary and endpoint protection', async (t) => {
  const ep = await apiReq('POST', '/settings/endpoints', { name: 'CustomBrowser', api: 'openai', baseUrl: `http://127.0.0.1:${planPort}/v1`, apiKey: '' });
  assert.equal(ep.status, 200);
  const epId = ep.json.id as string;

  t.after(async () => {
    await apiReq('PUT', '/settings/agent-models', { plan: null, planEffort: null, sub: null, more: [], browser: null });
    await apiReq('DELETE', `/settings/endpoints/${epId}`);
  });

  const saved = await apiReq('PUT', '/settings/agent-models', {
    plan: { providerId: 'p-plan', model: 'plan-m' },
    planEffort: 'max',
    browser: { providerId: epId, model: 'vision-sub' },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.planEffort, 'max');
  assert.equal((saved.json.browser as { providerId: string; model: string }).providerId, epId);
  assert.equal((saved.json.browser as { model: string }).model, 'vision-sub');

  const delBlocked = await apiReq('DELETE', `/settings/endpoints/${epId}`);
  assert.equal(delBlocked.status, 409);

  await apiReq('PUT', '/settings/agent-models', { plan: null, planEffort: null });
  const summary = await apiReq('GET', '/settings/roles-summary');
  assert.equal(summary.status, 200);
  assert.equal((summary.json as { configured: number }).configured >= 1, true);

  const cleared = await apiReq('PUT', '/settings/agent-models', { browser: null });
  assert.equal(cleared.status, 200);
  assert.equal('browser' in cleared.json, false);
  assert.equal('planEffort' in cleared.json, false);
});

test('separate planEffort overrides planner reasoning without changing executor effort', async (t) => {
  mainSeen.length = 0;
  planSeen.length = 0;
  run('UPDATE providers SET location = ?, category = ? WHERE id = ?', 'cloud', 'cloud', 'p-main');
  run('UPDATE providers SET location = ?, category = ? WHERE id = ?', 'cloud', 'cloud', 'p-plan');
  await apiReq('PUT', '/settings/agent-models', {
    plan: { providerId: 'p-plan', model: 'plan-m' },
    planEffort: 'high',
    sub: null,
    browser: null,
  });
  t.after(async () => {
    await apiReq('PUT', '/settings/agent-models', { plan: null, planEffort: null });
    run('UPDATE providers SET location = ?, category = ? WHERE id = ?', 'local', '', 'p-main');
    run('UPDATE providers SET location = ?, category = ? WHERE id = ?', 'local', '', 'p-plan');
  });

  onPlan = () => ({ call: { name: 'exit_plan_mode', args: { plan: '1. Inspect.\n2. Finish.' } } });
  onMain = () => ({ call: { name: 'finish', args: { summary: 'Executed at low effort.' } } });

  const conv = await createRun({ approval: 'all' });
  const res = await sendRun(conv.id, 'Do a planned edit', 'low', 'reason-m');
  assert.equal(res.status, 200);
  assert.equal(planSeen.length, 1);
  assert.equal(mainSeen.length, 1);
  assert.equal(planSeen[0].reasoning_effort, 'high');
  assert.equal(mainSeen[0].reasoning_effort, 'low');
});

test('browser testing prompt enables sub_agent mode="browser" on configured browser model with live shot and image handoff', async (t) => {
  mainSeen.length = 0;
  await apiReq('PUT', '/settings/agent-models', {
    plan: null,
    planEffort: null,
    sub: null,
    more: [],
    browser: { providerId: 'p-main', model: 'vision-sub' },
  });
  t.after(async () => {
    await apiReq('PUT', '/settings/agent-models', { browser: null });
  });

  let subToolsSeen: string[] = [];
  let mainStep = 0;
  let subStep = 0;
  onMain = (b) => {
    if (b.model === 'vision-sub') {
      subStep++;
      subToolsSeen = b.tools?.map((t) => t.function.name) ?? [];
      if (subStep === 1) return { content: 'Reading workspace page file.', call: { name: 'ws_read', args: { path: 'src/a.txt' } } };
      return { call: { name: 'report', args: { findings: 'PASS: UI checked via browser subagent.' } } };
    }
    mainStep++;
    if (mainStep === 1) {
      const subDef = b.tools?.find((x) => x.function.name === 'sub_agent')?.function as unknown as {
        parameters: { properties: { mode?: { enum?: string[] } } };
      };
      assert.ok(subDef?.parameters.properties.mode?.enum?.includes('browser'));
      return { call: { name: 'sub_agent', args: { role: 'UI Tester', mode: 'browser', task: 'Check the web page UI' } } };
    }
    if (mainStep === 2) return { call: { name: 'sub_agent_wait', args: {} } };
    return { call: { name: 'finish', args: { summary: 'UI check complete.' } } };
  };

  const conv = await createRun({ approval: 'all' });
  // Note: mentions "giao diện" / "web" (BROWSER_ASKED) without saying "subagent"
  const res = await sendRun(conv.id, 'Kiểm tra giao diện trang web giúp tôi');
  assert.equal(res.status, 200);
  assert.ok(subToolsSeen.includes('browser_open'));
  assert.ok(subToolsSeen.includes('browser_snapshot'));
  assert.ok(subToolsSeen.includes('screenshot'));
  assert.ok(subToolsSeen.includes('ws_read'));
  assert.equal(subToolsSeen.includes('ws_write'), false);
  assert.equal(subToolsSeen.includes('run_command'), false);

  const view = await apiReq('GET', `/conversations/${conv.id}`);
  const msg = (view.json.messages as { role: string; steps?: { calls: { name: string; sub?: { mode?: string; model?: string; steps: { note?: string }[] } }[] }[] }[]).at(-1)!;
  const subCall = msg.steps?.flatMap((r) => r.calls).find((c) => c.name === 'sub_agent');
  assert.equal(subCall?.sub?.mode, 'browser');
  assert.equal(subCall?.sub?.model, 'vision-sub');
  assert.equal(subCall?.sub?.steps[0]?.note, 'Reading workspace page file.');
});

test('browser subagent forwards screenshots, records shot thumbnails, enforces single-browser lock, and strips images on persistence', async () => {
  const { subAgentTool, SubJobs } = await import('../../src/agent/sub.ts');
  const { fn } = await import('../../src/chat/projects.ts');
  const fakePng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const dataUrl = `data:image/jpeg;base64,${fakePng.toString('base64')}`;

  const emptyToolset = { defs: [], prompt: '', entries: new Map(), errors: [], skillLines: [] };
  const fakeBrowserTools = (): [string, { def: ReturnType<typeof fn>; approvalKey: () => null; run: () => Promise<{ ok: boolean; text: string; picture: Uint8Array; image: { type: 'image_url'; image_url: { url: string } }; pointer: [number, number] }> }][] => [
    [
      'browser_open',
      {
        def: fn('browser_open', 'Open a page', { url: { type: 'string' } }, ['url']),
        approvalKey: () => null,
        run: async () => ({
          ok: true,
          text: 'Opened page cleanly.',
          picture: new Uint8Array(fakePng),
          image: { type: 'image_url', image_url: { url: dataUrl } },
          pointer: [0.5, 0.5],
        }),
      },
    ],
  ];

  const jobs = new SubJobs();
  let lockChecked = false;
  let stepNum = 0;
  const patches: unknown[] = [];

  const [, entry] = subAgentTool({
    dir: work,
    toolset: () => emptyToolset,
    allowBrowser: true,
    allowWrite: false,
    browserTools: () => fakeBrowserTools(),
    chatId: 'lock-test-chat',
    jobs,
    model: () => 'vision-sub',
    context: () => 64_000,
    note: () => {},
    cloud: true,
    notes: true,
    round: async () => {
      stepNum++;
      if (stepNum === 1) {
        return {
          text: 'Opening the local UI page now.',
          calls: [{ id: 'bc1', name: 'browser_open', args: JSON.stringify({ url: 'http://localhost:5173' }) }],
        };
      }
      return {
        text: '',
        calls: [{ id: 'bc2', name: 'report', args: JSON.stringify({ findings: 'PASS: page rendered.' }) }],
      };
    },
  });

  const ac = new AbortController();
  const first = await entry.run(
    { role: 'BrowserTester', mode: 'browser', task: 'Test localhost:5173' },
    ac.signal,
    (p) => patches.push(p),
  );
  assert.equal(first.running, true);

  // Starting a second concurrent browser subagent on the same chat must be rejected cleanly
  const second = await entry.run({ role: 'SecondBrowser', mode: 'browser', task: 'Conflict test' }, ac.signal);
  lockChecked = !second.ok && /already using this chat's browser/.test(second.text);
  assert.equal(lockChecked, true);

  await jobs.wait(ac.signal);
  const reports = jobs.takeReports();
  assert.equal(reports.texts.length, 1);
  assert.match(reports.texts[0], /PASS: page rendered\./);
  assert.equal(reports.images.length, 1);
  assert.equal(reports.images[0].image_url.url, dataUrl);

  const lastPatch = patches.at(-1) as { status?: string; shot?: string };
  assert.equal(lastPatch.status, 'done');
  assert.ok(lastPatch.shot);
  const subPatch = [...patches]
    .reverse()
    .find((p): p is { shot?: string; sub?: { steps: { shot?: string; note?: string; pointer?: [number, number] }[] } } => !!(p as { sub?: { steps?: unknown[] } }).sub?.steps?.length);
  assert.ok(subPatch?.shot);
  assert.ok(subPatch?.sub?.steps[0]?.shot);
  assert.equal(subPatch?.sub?.steps[0]?.note, 'Opening the local UI page now.');
  assert.deepEqual(subPatch?.sub?.steps[0]?.pointer, [0.5, 0.5]);

  // Verify SQLite subagent_sessions omitted image_url base64 payload
  const { get: getRow } = await import('../../src/core/db.ts');
  const savedRow = getRow<{ data_json: string }>('SELECT data_json FROM subagent_sessions WHERE chat_id = ?', 'lock-test-chat');
  assert.ok(savedRow);
  assert.equal(savedRow.data_json.includes('data:image/jpeg;base64'), false);
});

test('Paid provider with manualOnly still grants sub_agent mode="browser" on browser prompt or explicit subagent ask without configured sub model', async (t) => {
  mainSeen.length = 0;
  run('UPDATE providers SET location = ?, category = ?, guard_json = ? WHERE id = ?', 'cloud', 'paid', JSON.stringify({ manualOnly: true, unrestricted: false }), 'p-main');
  await apiReq('PUT', '/settings/agent-models', {
    plan: null,
    planEffort: null,
    sub: null,
    more: [],
    browser: null,
  });
  t.after(async () => {
    run('UPDATE providers SET location = ?, category = ?, guard_json = ? WHERE id = ?', 'local', '', '{}', 'p-main');
    await apiReq('PUT', '/settings/agent-models', { browser: null, sub: null });
  });

  let subToolsSeen: string[] = [];
  let mainStep = 0;
  let subStep = 0;
  onMain = (b) => {
    if (b.tools?.some((t) => t.function.name === 'report')) {
      subStep++;
      subToolsSeen = b.tools?.map((x) => x.function.name) ?? [];
      if (subStep === 1) return { call: { name: 'ws_read', args: { path: 'src/a.txt' } } };
      return { call: { name: 'report', args: { findings: 'PASS: manualOnly active model ran browser subagent.' } } };
    }
    mainStep++;
    if (mainStep === 1) {
      const subDef = b.tools?.find((x) => x.function.name === 'sub_agent')?.function as unknown as {
        parameters: { properties: { mode?: { enum?: string[] } } };
      };
      assert.ok(subDef?.parameters.properties.mode?.enum?.includes('browser'));
      return { call: { name: 'sub_agent', args: { role: 'UI Tester', mode: 'browser', task: 'Check the web UI' } } };
    }
    if (mainStep === 2) return { call: { name: 'sub_agent_wait', args: {} } };
    return { call: { name: 'finish', args: { summary: 'Done with active model.' } } };
  };

  const conv = await createRun({ approval: 'all' });
  const res = await sendRun(conv.id, 'Kiểm tra giao diện trang web', 'medium', 'vision-sub');
  assert.equal(res.status, 200);
  assert.ok(subToolsSeen.includes('browser_open'));

  // Explicit subagent request without browser keywords also works under manualOnly: true
  mainSeen.length = 0;
  let sawSubOnExplicitAsk = false;
  onMain = (b) => {
    sawSubOnExplicitAsk = !!b.tools?.some((x) => x.function.name === 'sub_agent');
    return { call: { name: 'finish', args: { summary: 'Ok.' } } };
  };
  const conv2 = await createRun({ approval: 'all' });
  const res2 = await sendRun(conv2.id, 'kêu subagent đọc thử file src/a.txt', 'medium', 'main-m');
  assert.equal(res2.status, 200);
  assert.equal(sawSubOnExplicitAsk, true);
});

test('mid-run /say asking for browser subagent splits the conversation into normal turns and upgrades toolset live', async () => {
  mainSeen.length = 0;
  await apiReq('PUT', '/settings/agent-models', {
    plan: null,
    planEffort: null,
    sub: null,
    more: [],
    browser: null,
  });

  const { decide, awaitsDecision } = await import('../../src/tools/index.ts');
  let mainStep = 0;
  let part2HadBrowserAndSub = false;
  let subRanBrowserMode = false;

  onMain = (b) => {
    if (b.tools?.some((t) => t.function.name === 'report')) {
      subRanBrowserMode = !!b.tools?.some((x) => x.function.name === 'browser_open');
      return { call: { name: 'report', args: { findings: 'PASS: browser subagent ran after mid-run split.' } } };
    }
    mainStep++;
    if (mainStep === 1) {
      // Initially no browser/subagent keywords -> neither tool should be attached yet
      assert.equal(b.tools?.some((x) => x.function.name === 'browser_open'), false);
      assert.equal(b.tools?.some((x) => x.function.name === 'sub_agent'), false);
      return { content: 'Prepared mock data.', call: { name: 'ws_write', args: { path: 'src/mock.txt', content: 'ok' } } };
    }
    if (mainStep === 2) {
      const subDef = b.tools?.find((x) => x.function.name === 'sub_agent')?.function as unknown as {
        parameters: { properties: { mode?: { enum?: string[] } } };
      };
      part2HadBrowserAndSub =
        !!b.tools?.some((x) => x.function.name === 'browser_open') &&
        !!subDef?.parameters.properties.mode?.enum?.includes('browser');
      return { call: { name: 'sub_agent', args: { role: 'UI Tester', mode: 'browser', task: 'Open http://localhost:5173' } } };
    }
    if (mainStep === 3) return { call: { name: 'sub_agent_wait', args: {} } };
    return { call: { name: 'finish', args: { summary: 'Browser tested after split.' } } };
  };

  const conv = await createRun({ approval: 'ask' });
  const running = sendRun(conv.id, 'Tạo dữ liệu giả để chạy thử');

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

  // Send mid-run /say requesting a browser subagent before allowing ws_write
  const sayRes = await apiReq('POST', `/messages/${replyId}/say`, { content: 'bro kêu subagent test giao diện trên browser di' });
  assert.equal(sayRes.status, 200);
  decide(`${replyId}/c1_0`, 'allow');

  const res = await running;
  assert.equal(res.status, 200);
  assert.match(res.text, /event: split/);
  assert.equal(part2HadBrowserAndSub, true);
  assert.equal(subRanBrowserMode, true);

  const view = await apiReq('GET', `/conversations/${conv.id}`);
  const msgs = view.json.messages as { role: string; content: string; stats?: { finishReason?: string }; steps?: { calls: { name: string }[] }[] }[];
  assert.equal(msgs.length, 4);
  assert.equal(msgs[0].role, 'user');
  assert.equal(msgs[0].content, 'Tạo dữ liệu giả để chạy thử');
  assert.equal(msgs[1].role, 'assistant');
  assert.equal(msgs[1].content, 'Prepared mock data.');
  assert.equal(msgs[1].stats?.finishReason, undefined);
  assert.equal(msgs[2].role, 'user');
  assert.equal(msgs[2].content, 'bro kêu subagent test giao diện trên browser di');
  assert.equal(msgs[3].role, 'assistant');
  assert.equal(msgs[3].content, 'Browser tested after split.');
  assert.equal(msgs[3].stats?.finishReason, 'stop');
});

test('browser subagent falls back to active execution model (not subTarget) when browser model is unset', async (t) => {
  mainSeen.length = 0;
  planSeen.length = 0;
  await apiReq('PUT', '/settings/agent-models', {
    plan: null,
    planEffort: null,
    sub: { providerId: 'p-plan', model: 'sub-m' },
    more: [],
    browser: null,
  });
  t.after(async () => {
    await apiReq('PUT', '/settings/agent-models', { sub: null, browser: null });
  });

  let browserSubModelSeen = '';
  let readSubModelSeen = '';
  let mainStep = 0;
  onPlan = (b) => {
    if (b.tools?.some((x) => x.function.name === 'report')) {
      readSubModelSeen = b.model;
      return { call: { name: 'report', args: { findings: 'PASS: read subagent used subTarget.' } } };
    }
    return { call: { name: 'finish', args: { summary: 'unexpected' } } };
  };
  onMain = (b) => {
    if (b.tools?.some((x) => x.function.name === 'report')) {
      browserSubModelSeen = b.model;
      return { call: { name: 'report', args: { findings: 'PASS: browser subagent used execution model.' } } };
    }
    mainStep++;
    if (mainStep === 1) {
      return {
        calls: [
          { name: 'sub_agent', args: { role: 'Reader', mode: 'read', task: 'Read src/a.txt' } },
          { name: 'sub_agent', args: { role: 'UI Tester', mode: 'browser', task: 'Check the web UI' } },
        ],
      };
    }
    if (mainStep === 2) return { call: { name: 'sub_agent_wait', args: {} } };
    return { call: { name: 'finish', args: { summary: 'Checked both.' } } };
  };

  const conv = await createRun({ approval: 'all' });
  const res = await sendRun(conv.id, 'Use subagent to read src/a.txt and test the web UI in browser', 'medium', 'main-m');
  assert.equal(res.status, 200);
  assert.equal(readSubModelSeen, 'sub-m');
  assert.equal(browserSubModelSeen, 'main-m');
  assert.equal(planSeen.some((b) => b.tools?.some((x) => x.function.name === 'browser_open')), false);

  const view = await apiReq('GET', `/conversations/${conv.id}`);
  const calls = (view.json.messages as { role: string; steps?: { calls: { name: string; sub?: { mode?: string; model?: string } }[] }[] }[])
    .at(-1)!
    .steps?.flatMap((r) => r.calls) ?? [];
  const browserCall = calls.find((c) => c.name === 'sub_agent' && c.sub?.mode === 'browser');
  assert.equal(browserCall?.sub?.model, 'main-m');
});

test('cloud plain-text finish allows temp-file cleanup without bouncing and caps repeated check-edit-fail loops', async () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'webgenai-cloud-loop-')));
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node test.js' } }));
  writeFileSync(path.join(dir, 'test.js'), 'process.exit(0);\n');
  mkdirSync(path.join(dir, 'shots'));
  writeFileSync(path.join(dir, 'shots', 'one.png'), 'png');
  run('UPDATE providers SET location = ?, category = ? WHERE id = ?', 'cloud', 'cloud', 'p-main');

  try {
    // 1. Create temp .spec.ts, pass project check, delete temp file + screenshot folder, finish in plain text with 0 bounces
    mainSeen.length = 0;
    let step = 0;
    let sawNotFinished = false;
    onMain = (b) => {
      if (b.messages.some((m) => String(m.content).includes('Not finished:'))) sawNotFinished = true;
      step++;
      if (step === 1) return { call: { name: 'ws_write', args: { path: 'temp.spec.ts', content: 'export const t = 1;\n' } } };
      if (step === 2) return { call: { name: 'run_command', args: { command: 'npm test' } } };
      if (step === 3) return { call: { name: 'ws_delete', args: { path: 'temp.spec.ts' } } };
      if (step === 4) return { call: { name: 'ws_delete', args: { path: 'shots', recursive: true } } };
      return { content: 'All verified and temp test files cleaned up.' };
    };
    const conv1 = await apiReq('POST', '/conversations', { agentDir: dir, agent: { approval: 'all' } });
    assert.equal(conv1.status, 200);
    const id1 = (conv1.json as { conversation: { id: string } }).conversation.id;
    const res1 = await sendRun(id1, 'Verify and clean up', 'high', 'reason-m');
    assert.equal(res1.status, 200);
    assert.equal(sawNotFinished, false);
    const view1 = await apiReq('GET', `/conversations/${id1}`);
    const last1 = (view1.json.messages as { role: string; content: string; stats?: { finishReason?: string } }[]).at(-1)!;
    assert.equal(last1.content, 'All verified and temp test files cleaned up.');
    assert.equal(last1.stats?.finishReason, 'stop');

    // 2. Repeatedly edit code + fail check + answer in plain text -> capped at 2 bounces, never infinite-loops
    writeFileSync(path.join(dir, 'test.js'), 'process.exit(1);\n');
    mainSeen.length = 0;
    let round = 0;
    let bounceCount = 0;
    let editIdx = 0;
    onMain = (b) => {
      const lastMsg = String(b.messages.at(-1)?.content ?? '');
      if (lastMsg.includes('Not finished:')) bounceCount++;
      round++;
      if (round === 1 || lastMsg.includes('Not finished:')) {
        editIdx++;
        return { call: { name: 'ws_write', args: { path: 'app.ts', content: `export const v = ${editIdx};\n` } } };
      }
      if (b.messages.at(-1)?.role === 'tool' && String(b.messages.at(-1)?.content).includes('app.ts')) {
        return { call: { name: 'run_command', args: { command: 'npm test' } } };
      }
      return { content: 'Done with my final explanation.' };
    };
    const conv2 = await apiReq('POST', '/conversations', { agentDir: dir, agent: { approval: 'all' } });
    assert.equal(conv2.status, 200);
    const id2 = (conv2.json as { conversation: { id: string } }).conversation.id;
    const res2 = await sendRun(id2, 'Fix app.ts', 'high', 'reason-m');
    assert.equal(res2.status, 200);
    assert.equal(bounceCount, 2);
    const view2 = await apiReq('GET', `/conversations/${id2}`);
    const last2 = (view2.json.messages as { role: string; content: string; stats?: { finishReason?: string } }[]).at(-1)!;
    assert.equal(last2.stats?.finishReason, 'stop');
    assert.match(last2.content, /Done with my final explanation\./);
    assert.match(last2.content, /Not checked: `npm test` failed after the last change\./);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    run('UPDATE providers SET location = ?, category = ? WHERE id = ?', 'local', '', 'p-main');
  }
});

test('long command_output (wait_s >= 120) emits sub_wait phase with bg info and task count, and POST /messages/:id/say wakes it', async () => {
  mainSeen.length = 0;
  let step = 0;
  let bgId = '';
  let sawWokeNote = false;

  onMain = (b) => {
    step++;
    if (step === 1) return { call: { name: 'run_command', args: { command: 'node -e "setTimeout(() => {}, 15000)"', background: true } } };
    if (step === 2) {
      const toolText = String(b.messages.at(-1)?.content ?? '');
      bgId = /as (bg\d+)/.exec(toolText)?.[1] ?? '';
      return { call: { name: 'command_output', args: { id: bgId, wait_s: 120, until: 'DONE_MARKER' } } };
    }
    if (step === 3) {
      sawWokeNote =
        b.messages.some((m) => m.role === 'tool' && String(m.content).includes('The user wrote meanwhile')) &&
        b.messages.some((m) => m.role === 'user' && String(m.content).includes('stop waiting now'));
      return { call: { name: 'command_stop', args: { id: bgId } } };
    }
    return { call: { name: 'finish', args: { summary: 'Stopped and handled user message.' } } };
  };

  const conv = await createRun({ approval: 'all' });
  const running = sendRun(conv.id, 'Start a background command and wait for it');
  const { getJob } = await import('../../src/core/jobs.ts');
  let replyId = '';
  let waitEvent = '';
  for (let i = 0; i < 150; i++) {
    await new Promise((r) => setTimeout(r, 20));
    const got = await apiReq('GET', `/conversations/${conv.id}`);
    replyId = (got.json.active as string) ?? '';
    const events = replyId ? (getJob(replyId)?.events ?? []) : [];
    const hit = events.find((ev) => ev.includes('"key":"sub_wait"') && ev.includes('"waiting":"bg"'));
    if (hit) {
      waitEvent = hit;
      break;
    }
  }
  assert.ok(replyId && waitEvent, 'expected sub_wait phase event with waiting=bg');
  assert.match(waitEvent, new RegExp(`"bgId":"${bgId}"`));
  assert.match(waitEvent, /"tasks":1/);

  const sayRes = await apiReq('POST', `/messages/${replyId}/say`, { content: 'stop waiting now' });
  assert.equal(sayRes.status, 200);

  const res = await running;
  assert.equal(res.status, 200);
  assert.equal(sawWokeNote, true);
});
