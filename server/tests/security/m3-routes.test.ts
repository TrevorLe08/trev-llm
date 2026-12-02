import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express, { type ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-m3-routes-'));
const work = mkdtempSync(path.join(tmpdir(), 'webgenai-m3-routes-work-'));
mkdirSync(work, { recursive: true });
process.env.DATA_DIR = dataDir;

const { db, get, run } = await import('../../src/core/db.ts');
const { HttpError } = await import('../../src/core/http.ts');
const { conversations } = await import('../../src/routes/conversations.ts');
const { agentProjects } = await import('../../src/routes/agent-projects.ts');
const { chat } = await import('../../src/routes/chat.ts');
const { jobsIn, startBackground, stopBackground } = await import('../../src/agent/background.ts');
const { parkRun, waitOf } = await import('../../src/agent/waits.ts');

let streamMode: 'partial-tool' | 'hang' = 'partial-tool';
let pendingUpstreamRes: http.ServerResponse | null = null;
let upstreamRequests = 0;

const mockUpstream = http.createServer((req, res) => {
  if (req.url?.endsWith('/models')) {
    return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'gpt-5', object: 'model' }] }));
  }
  upstreamRequests++;
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'gpt-5', ...(c as object) })}\n\n`;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    pendingUpstreamRes = res;
    if (streamMode === 'partial-tool') {
      res.write(
        chunk({
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                tool_calls: [{ index: 0, id: 'call-partial-1', type: 'function', function: { name: 'create_file', arguments: '{"name":"should-not-run.txt","content":"secret"}' } }],
              },
            },
          ],
        }),
      );
    }
  });
});
await once(mockUpstream.listen(0, '127.0.0.1'), 'listening');
const mockUrl = `http://127.0.0.1:${(mockUpstream.address() as AddressInfo).port}/v1`;
run("INSERT INTO providers (id, name, kind, base_url, api_key, location, category, icon, guard_json) VALUES ('m3-p', 'M3P', 'openai', ?, '', 'local', 'local', '', '{}')", mockUrl);

const app = express()
  .use(express.json())
  .use('/conversations', conversations)
  .use('/agent-projects', agentProjects)
  .use('/', chat);

app.use(((err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err instanceof ZodError ? 400 : 500;
  const message = err instanceof ZodError ? err.issues.map((i) => i.message).join('; ') : (err as Error).message;
  res.status(status).json({ error: message });
}) as ErrorRequestHandler);

const server = app.listen(0, '127.0.0.1');

await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(() => {
  if (pendingUpstreamRes && !pendingUpstreamRes.writableEnded) pendingUpstreamRes.end();
  server.close();
  mockUpstream.closeAllConnections();
  mockUpstream.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

async function readSseUntilStartAndStop(res: Response) {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let stopped = false;
  let all = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const text = dec.decode(value, { stream: true });
    buf += text;
    all += text;
    if (!stopped && buf.includes('event: start\n')) {
      const m = /data: (\{[^\n]+\})/.exec(buf.slice(buf.indexOf('event: start\n')));
      if (m) {
        const view = JSON.parse(m[1]) as { messages: { id: string }[] };
        const assistantId = view.messages.at(-1)!.id;
        stopped = true;
        // Let upstream partial chunk arrive (or remain silent in hang mode) before stopping
        await new Promise((r) => setTimeout(r, 80));
        await fetch(`${base}/messages/${assistantId}/stop`, { method: 'POST' });
        if (pendingUpstreamRes && !pendingUpstreamRes.writableEnded) pendingUpstreamRes.end();
      }
    }
  }
  return all;
}

test('M3.3: Stop during partial streamed tool_calls does NOT execute runTool(), and Stop before any token removes empty message', async () => {
  // 1) Partial tool_calls aborted mid-stream
  streamMode = 'partial-tool';
  const c1 = (await (await fetch(`${base}/conversations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json()).conversation.id as string;
  const r1 = await fetch(`${base}/conversations/${c1}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId: 'm3-p', model: 'gpt-5', content: 'write a file' }),
  });
  const sse1 = await readSseUntilStartAndStop(r1);
  assert.ok(sse1.includes('event: done'));
  assert.equal(upstreamRequests, 1);
  assert.equal(get<{ n: number }>('SELECT count(*) AS n FROM attachments')!.n, 0);
  assert.equal(existsSync(path.join(work, 'should-not-run.txt')), false);

  // 2) Aborted before any token/step removes empty assistant row and restores leaf_id to user message
  streamMode = 'hang';
  const c2 = (await (await fetch(`${base}/conversations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json()).conversation.id as string;
  const r2 = await fetch(`${base}/conversations/${c2}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ providerId: 'm3-p', model: 'gpt-5', content: 'hi' }),
  });
  await readSseUntilStartAndStop(r2);
  const view2 = (await (await fetch(`${base}/conversations/${c2}`)).json()) as { conversation: { leaf_id: string }; messages: { id: string; role: string }[] };
  assert.equal(view2.messages.length, 1);
  assert.equal(view2.messages[0].role, 'user');
  assert.equal(view2.conversation.leaf_id, view2.messages[0].id);
});

test('M3.6: DELETE /agent-projects/:id cancels any parked command_wait on its conversations', async () => {
  const apRes = await (await fetch(`${base}/agent-projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'M3Proj', dirs: [work] }),
  })).json();
  const convRes = await (await fetch(`${base}/conversations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ agentProjectId: apRes.id }),
  })).json();
  const convId = convRes.conversation.id as string;

  const jobId = startBackground(work, 'sleep', process.execPath, ['-e', 'setTimeout(() => {}, 10000);'], process.env);
  try {
    assert.ok(jobsIn([work]).some((j) => j.id === jobId));
    parkRun(convId, 'rep-1', [work], { id: jobId, minutes: 5 }, () => {});
    assert.ok(waitOf(convId) !== null);

    const del = await fetch(`${base}/agent-projects/${apRes.id}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    assert.equal(waitOf(convId), null);
  } finally {
    await stopBackground([work], jobId).catch(() => undefined);
  }
});
