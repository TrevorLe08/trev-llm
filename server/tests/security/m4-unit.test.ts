import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-m4-unit-'));
const work = mkdtempSync(path.join(tmpdir(), 'webgenai-m4-work-'));
process.env.DATA_DIR = dataDir;

const { db, get, run, tx } = await import('../../src/core/db.ts');
const { internetUp } = await import('../../src/core/network.ts');
const { loadAttachments } = await import('../../src/chat/store.ts');
const { joinSounds } = await import('../../src/chat/speech.ts');
const { toClaude } = await import('../../src/models/anthropic.ts');
const { ggufString } = await import('../../src/models/gguf.ts');
const { LoadConfig, scanModels } = await import('../../src/models/llama.ts');
const { dot, unit } = await import('../../src/rag/embed.ts');
const { toUnit } = await import('../../src/rag/rerank.ts');
const { ocrIdle, startOcr } = await import('../../src/rag/ocr.ts');
const { parseQueries, searchQueries } = await import('../../src/rag/queries.ts');
const { searchChunks } = await import('../../src/rag/chunks.ts');
const { installFiles, readSkillFile, scanSkills } = await import('../../src/tools/skills.ts');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

test('M4.1: tx nests with savepoints, an inner failure undoes only its own writes, the original error comes through', () => {
  run('CREATE TABLE m4_t (v TEXT)');
  tx(() => {
    run("INSERT INTO m4_t VALUES ('outer')");
    assert.throws(
      () =>
        tx(() => {
          run("INSERT INTO m4_t VALUES ('inner')");
          throw new Error('inner boom');
        }),
      /inner boom/,
    );
  });
  assert.deepEqual(db.prepare('SELECT v FROM m4_t').all().map((r) => (r as { v: string }).v), ['outer']);

  assert.throws(() => tx(() => (run("INSERT INTO m4_t VALUES ('gone')"), tx(() => run("INSERT INTO m4_t VALUES ('gone2')")), assert.fail('outer boom'))), /outer boom/);
  assert.equal(get<{ n: number }>('SELECT count(*) AS n FROM m4_t')!.n, 1);
  assert.equal(db.isTransaction, false);
});

test('M4.1: internetUp answers false at once for no probes, and true as soon as one probe connects', async () => {
  assert.equal(await Promise.race([internetUp([]), new Promise((r) => setTimeout(() => r('hung'), 500))]), false);

  const srv = createServer((s) => s.end()).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const open = (srv.address() as AddressInfo).port;
  const closed = createServer().listen(0, '127.0.0.1');
  await new Promise((r) => closed.once('listening', r));
  const shut = (closed.address() as AddressInfo).port;
  await new Promise((r) => closed.close(r));
  try {
    assert.equal(await internetUp([{ host: '127.0.0.1', port: shut }]), false);
    assert.equal(await internetUp([{ host: '127.0.0.1', port: shut }, { host: '127.0.0.1', port: open }]), true);
  } finally {
    srv.close();
  }
});

test('M4.1: loadAttachments counts the same file twice once; joinSounds refuses no parts and broken WAV headers', () => {
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'm4-att', 'a.txt', 'text/plain', 1, 'a', Date.now());
  assert.equal(loadAttachments(['m4-att', 'm4-att']).length, 1);
  assert.throws(() => loadAttachments(['m4-att', 'missing']), /Attachment not found/);

  assert.throws(() => joinSounds([], 'audio/wav'), /No sound/);
  const wav = (fmt: Buffer) => {
    const data = Buffer.from([0, 0, 0, 0]);
    const b = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.from([fmt.length, 0, 0, 0]), fmt, Buffer.from('data'), Buffer.from([data.length, 0, 0, 0]), data]);
    return new Uint8Array(b);
  };
  assert.throws(() => joinSounds([wav(Buffer.alloc(8))], 'audio/wav'), /broken format header/);
  assert.throws(() => joinSounds([wav(Buffer.alloc(16))], 'audio/wav'), /broken format header/); // byteRate 0
});

test('M4.2: toClaude safe retry sends no thinking even for a reply that was only thinking, and never changes the caller blocks', () => {
  const own = [{ type: 'thinking', thinking: 'hmm', signature: 'sig' }] as never[];
  const body = {
    model: 'claude-x',
    stream: true,
    messages: [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: '', tool_calls: [{ id: 't1', type: 'function', function: { name: 'f', arguments: '{}' }, extra_content: { anthropic: own } }] },
      { role: 'assistant', content: 'more' },
      { role: 'user', content: 'again' },
    ],
  } as never;
  toClaude(body, true);
  assert.equal(own.length, 1, 'the caller array must not grow when the next assistant message merges in');
  toClaude(body, false);
  assert.equal(own.length, 1);

  // a reply that was only thinking, followed by the user: the safe retry must still send no thinking
  const lone = {
    model: 'claude-x',
    stream: true,
    messages: [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: '', tool_calls: [{ id: 't2', type: 'function', function: { name: 'f', arguments: '{}' }, extra_content: { anthropic: [{ type: 'thinking', thinking: 'hmm', signature: 'sig' }] } }] },
      { role: 'user', content: 'again' },
    ],
  } as never;
  const blocks = toClaude(lone, true).messages.flatMap((m) => m.content as { type: string }[]);
  assert.equal(blocks.some((b) => b.type === 'thinking' || b.type === 'redacted_thinking'), false);
  assert.ok(blocks.some((b) => b.type === 'text'), 'the turn stays, with a placeholder');
});

test('M4.2: ggufString gives up on a header that claims a size past the end of the file, without allocating it', (t) => {
  const allocs: number[] = [];
  const realAlloc = Buffer.alloc.bind(Buffer);
  // record sizes; a huge one is refused here instead of really allocated, so a regression fails instead of eating RAM
  t.mock.method(Buffer, 'alloc', (n: number) => {
    allocs.push(n);
    if (n > 1 << 20) throw new RangeError('test: huge allocation');
    return realAlloc(n);
  });
  const u64 = (n: bigint) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(n);
    return b;
  };
  const file = path.join(work, 'evil.gguf');
  writeFileSync(file, Buffer.concat([Buffer.from('GGUF'), Buffer.from([3, 0, 0, 0]), u64(0n), u64(1n), u64(2n ** 40n), Buffer.from('ab')]));
  const t0 = Date.now();
  assert.equal(ggufString(file, 'tokenizer.chat_template'), undefined);
  // an array of 2^40 bytes: refused from its size, not walked item by item
  const key = Buffer.from('x.y');
  writeFileSync(file, Buffer.concat([Buffer.from('GGUF'), Buffer.from([3, 0, 0, 0]), u64(0n), u64(1n), u64(BigInt(key.length)), key, Buffer.from([9, 0, 0, 0]), Buffer.from([0, 0, 0, 0]), u64(2n ** 40n)]));
  assert.equal(ggufString(file, 'tokenizer.chat_template'), undefined);
  assert.ok(Date.now() - t0 < 2000);
  assert.ok(allocs.every((n) => n <= 1 << 20), `allocated ${Math.max(...allocs)} bytes for a tiny file`);
});

test('M4.2: llama load settings refuse options the app owns, and model ids cannot break the preset file', () => {
  for (const line of ['model = C:/other.gguf', 'api-key = x', 'mmproj = a.gguf', 'chat-template-file = /etc/passwd', 'host = 0.0.0.0', 'port = 80', 'hf-repo = a/b', 'log-file = x'])
    assert.equal(LoadConfig.safeParse({ extra: line }).success, false, line);
  assert.equal(LoadConfig.safeParse({ extra: 'temp = 0.7\ntop-k = 40' }).success, true);

  const dir = path.join(work, 'models');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'odd]name[x.gguf'), 'x');
  assert.deepEqual(scanModels([dir]).map((m) => m.id), ['odd_name_x']);
});

test('M4.3: embeddings refuse broken vectors and never compare vectors of different lengths; toUnit ignores -Infinity', () => {
  assert.throws(() => unit([1, Number.NaN]), /broken vector/);
  assert.throws(() => unit([]), /broken vector/);
  assert.equal(dot(new Float32Array([1, 0]), new Float32Array([1, 0, 0])), -1);
  assert.ok(Math.abs(dot(unit([3, 4]), unit([3, 4])) - 1) < 1e-6);
  assert.deepEqual(toUnit([0.2, Number.NEGATIVE_INFINITY, 0.9]), [0.2, Number.NEGATIVE_INFINITY, 0.9]);
  assert.ok(toUnit([3, -2]).every((s) => s > 0 && s < 1)); // logits still go through the sigmoid
});

test('M4.3: a failing OCR queue (database error) is not left marked as running and does not crash the process', async () => {
  run('ALTER TABLE ocr_jobs RENAME TO ocr_jobs_away');
  const seen: unknown[] = [];
  const onRejection = (e: unknown) => seen.push(e);
  process.on('unhandledRejection', onRejection);
  const log = console.error;
  console.error = () => {};
  try {
    startOcr();
    for (let i = 0; i < 50 && !ocrIdle(); i++) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 50)); // time for an unhandled rejection to be reported
    assert.equal(ocrIdle(), true);
    assert.deepEqual(seen, []);
  } finally {
    console.error = log;
    process.off('unhandledRejection', onRejection);
    run('ALTER TABLE ocr_jobs_away RENAME TO ocr_jobs');
  }
});

test('M4.3: query rewriting skips a preface line, refuses an answer, and works for a provider without stream_options', async (t) => {
  assert.deepEqual(parseQueries('Here are the queries:\nnewton second law\nforce mass acceleration', 'q'), ['newton second law', 'force mass acceleration']);
  assert.deepEqual(parseQueries('Sure:\n## Answer\nF = ma', 'q'), []);
  assert.deepEqual(parseQueries('newton law\nSteps:\n- push', 'q'), []);

  const bodies: Record<string, unknown>[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    const chunk = (c: unknown) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'm', ...(c as object) })}\n\n`;
    return new Response(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: 'luật hai newton\nví dụ lực' } }] }) + chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  });
  const mistral = { id: 'm4-mistral', name: 'Mistral', kind: 'openai', base_url: 'https://api.mistral.ai/v1', api_key: 'k', location: 'cloud', category: 'cloud', icon: '', guard_json: '{}' } as never;
  const turns = [
    { role: 'user', content: 'giải thích định luật newton' },
    { role: 'assistant', content: 'F = ma' },
    { role: 'user', content: 'cho ví dụ về nó' },
  ];
  const qs = await searchQueries(mistral, 'm', undefined, turns, new AbortController().signal, { kind: 'search', explicit: true });
  assert.deepEqual(qs, ['luật hai newton', 'ví dụ lực']);
  assert.equal('stream_options' in bodies[0], false);
});

test('M4.3: a pasted page as a question is cut to a bounded search instead of thousands of OR terms', () => {
  run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', 'm4-fts', 'f.txt', 'text/plain', 1, 'x', Date.now());
  run("INSERT INTO rag_fts (rowid, attachment_id, start, page, heading, text) VALUES (90001, 'm4-fts', 0, NULL, '', 'alpha beta gamma')");
  const huge = Array.from({ length: 6000 }, (_, i) => `word${i}`).join(' ') + ' alpha';
  const t0 = Date.now();
  assert.deepEqual(searchChunks(huge, ['m4-fts'], 5), []); // "alpha" is past the cut: the first words are searched
  assert.equal(searchChunks('alpha', ['m4-fts'], 5).length, 1);
  assert.ok(Date.now() - t0 < 2000);
});

test('M4.2: skill paths outside the folder are refused before existence is checked; case-only folder clashes are refused off Linux', () => {
  installFiles({ 'm4skill/SKILL.md': new TextEncoder().encode('---\nname: m4skill\ndescription: d\n---\nbody\n') }, 'm4skill');
  const skill = scanSkills().find((s) => s.name === 'm4skill')!;
  // both a path that exists and one that does not, outside the skill: the same 400, so nothing is learned about the disk
  for (const rel of ['../../../definitely-missing-file', `../../${path.basename(dataDir)}`])
    assert.throws(() => readSkillFile(skill, rel), (e: unknown) => (e as { status?: number }).status === 400, rel);

  const clash = () => installFiles({ 'Dup/SKILL.md': new Uint8Array([45]), 'dup/SKILL.md': new Uint8Array([45]) }, 'x');
  if (process.platform === 'linux') assert.doesNotThrow(clash);
  else assert.throws(clash, /would both go in the folder/);
});
