import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aboutUser, estTokens, splitContext } from './context.ts';
import { ThinkSplitter } from './reasoning.ts';
import { afterSummary, descend, pathTo } from './tree.ts';

test('ThinkSplitter handles tags split across chunks', () => {
  const s = new ThinkSplitter();
  let content = '';
  let reasoning = '';
  for (const chunk of ['<th', 'ink>plan ', 'it</thi', 'nk>', 'Hello <', 'b>']) {
    const o = s.push(chunk);
    content += o.content;
    reasoning += o.reasoning;
  }
  content += s.flush().content;
  assert.equal(reasoning, 'plan it');
  assert.equal(content, 'Hello <b>');
});

test('ThinkSplitter keeps unfinished thinking as reasoning', () => {
  const s = new ThinkSplitter();
  assert.deepEqual(s.push('<think>still going'), { content: '', reasoning: 'still going' });
  assert.deepEqual(s.flush(), { content: '', reasoning: '' });
});

test('tree path and descend', () => {
  const n = (id: string, parent_id: string | null) => ({ id, parent_id });
  // u1 -> a1, a2 (regenerated) ; a2 -> u2 -> a3
  const nodes = [n('u1', null), n('a1', 'u1'), n('a2', 'u1'), n('u2', 'a2'), n('a3', 'u2')];
  assert.deepEqual(pathTo(nodes, 'a3').map((x) => x.id), ['u1', 'a2', 'u2', 'a3']);
  assert.deepEqual(pathTo(nodes, null), []);
  assert.equal(descend(nodes, 'u1'), 'a3');
  assert.equal(descend(nodes, 'a1'), 'a1');
});

test('context split adds up to the real prompt_tokens', () => {
  assert.equal(estTokens('abcd'), 1);
  assert.equal(estTokens('ệệ'), 1);
  // text only: parts scale to match the reported total exactly
  const tools = { mcp: [{ name: 'mcp__a__x', tokens: 10 }, { name: 'mcp__a__y', tokens: 30 }], skills: [{ name: 'pdf', tokens: 10 }] };
  const a = splitContext({ system: 10, ...tools, chat: 30, files: 60, images: 0 }, 300);
  assert.deepEqual([a.system, a.mcp, a.skills, a.files, a.images, a.system + a.mcp + a.skills + a.chat + a.files + a.images], [20, 80, 20, 120, 0, 300]);
  assert.deepEqual(a.mcpItems, [{ name: 'mcp__a__y', tokens: 60 }, { name: 'mcp__a__x', tokens: 20 }]); // scaled too, biggest first
  // with images: what the text can't explain is attributed to images
  const b = splitContext({ system: 0, mcp: [], skills: [], chat: 100, files: 0, images: 2 }, 600);
  assert.deepEqual([b.chat, b.images, b.imageCount, b.estimated], [100, 500, 2, false]);
  // no usage from the provider: raw estimates, flagged
  assert.equal(splitContext({ system: 1.4, mcp: [], skills: [], chat: 2, files: 0, images: 0 }).estimated, true);
});

test('aboutUser puts the profile into the system prompt, empty when there is none', () => {
  assert.equal(aboutUser(undefined), '');
  assert.equal(aboutUser({ name: '  ', bio: '' }), '');
  assert.equal(aboutUser({ name: ' Triết ', bio: 'Sinh viên CNTT' }), 'Thông tin về người dùng:\nTên: Triết\nGiới thiệu: Sinh viên CNTT');
});

test('ggufString finds the chat template after other keys and arrays', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { ggufString, canStopThinking } = await import('./gguf.ts');
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const s = (t: string) => Buffer.concat([u64(Buffer.byteLength(t)), Buffer.from(t)]);
  const file = (tpl: string) => Buffer.concat([
    Buffer.from('GGUF'), u32(3), u64(0), u64(3),
    s('general.name'), u32(8), s('x'),
    s('tokenizer.ggml.tokens'), u32(9), u32(8), u64(3), s('a'), s('b'), s('c'),
    s('tokenizer.chat_template'), u32(8), s(tpl),
  ]);
  const dir = mkdtempSync(path.join(tmpdir(), 'gguf-'));
  const a = path.join(dir, 'a.gguf');
  const b = path.join(dir, 'b.gguf');
  writeFileSync(a, file('{% if enable_thinking %}<think>{% endif %}'));
  writeFileSync(b, file('{{ messages }}'));
  assert.equal(ggufString(a, 'tokenizer.chat_template'), '{% if enable_thinking %}<think>{% endif %}');
  assert.equal(ggufString(a, 'missing.key'), undefined);
  assert.equal(canStopThinking(a), true);
  assert.equal(canStopThinking(b), false);
  writeFileSync(b, Buffer.from('not a gguf'));
  assert.equal(ggufString(b, 'tokenizer.chat_template'), undefined);
  rmSync(dir, { recursive: true, force: true });
});

test('afterSummary: the latest summary replaces everything before it', () => {
  const m = (role: string, content: string) => ({ role, content });
  const path = [m('user', 'a'), m('assistant', 'b'), m('summary', 'S1'), m('user', 'c'), m('assistant', 'd'), m('summary', 'S2'), m('user', 'e')];
  assert.deepEqual(afterSummary(path), { summary: 'S2', rest: [m('user', 'e')] });
  assert.deepEqual(afterSummary(path.slice(0, 5)), { summary: 'S1', rest: [m('user', 'c'), m('assistant', 'd')] });
  assert.deepEqual(afterSummary(path.slice(0, 2)), { summary: '', rest: path.slice(0, 2) });
  // an empty (failed / stopped) summary is ignored
  assert.deepEqual(afterSummary([m('user', 'a'), m('summary', ' '), m('user', 'b')]), { summary: '', rest: [m('user', 'a'), m('user', 'b')] });
});

test('internetUp: true if any probe connects, false when none do', async () => {
  const { createServer } = await import('node:net');
  const { internetUp } = await import('./network.ts');
  const server = createServer((s) => s.end()).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const open = (server.address() as { port: number }).port;
  const closed = { host: '127.0.0.1', port: 1 };
  assert.equal(await internetUp([closed, { host: '127.0.0.1', port: open }], 1000), true);
  assert.equal(await internetUp([closed], 1000), false);
  server.close();
});
