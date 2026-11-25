import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aboutUser, estTokens, shouldAutoCompact, splitContext, styleGuide, toolParts, userPrompt } from '../../src/chat/context.ts';
import type { Toolset } from '../../src/tools/index.ts';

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

test('styleGuide turns the personalization settings into prompt rules; defaults add nothing', () => {
  assert.equal(styleGuide(undefined), '');
  assert.equal(styleGuide({ tone: 'default', warmth: 'default' }), '');
  const g = styleGuide({ tone: 'friendly', emoji: 'less', headers: 'more' });
  assert.match(g, /^Response style the user chose:\n- Be warm and chatty/);
  assert.match(g, /\n- Do not use emoji\.\n- Organise answers with headings/);
});

test("the user's system prompt is labelled as winning over the style options; none adds nothing", () => {
  assert.equal(userPrompt(''), '');
  assert.match(userPrompt('Gọi tôi là bro'), /follow these\):\nGọi tôi là bro$/);
});

test('aboutUser puts the profile into the system prompt, empty when there is none', () => {
  assert.equal(aboutUser(undefined), '');
  assert.equal(aboutUser({ name: '  ', bio: '' }), '');
  assert.equal(aboutUser({ name: ' Triết ', bio: 'Sinh viên CNTT' }), 'Thông tin về người dùng:\nTên: Triết\nGiới thiệu: Sinh viên CNTT');
});

test('shouldAutoCompact triggers at >= 90% of known context for both chats and agents, and guards tiny chat history', () => {
  assert.equal(shouldAutoCompact({ ctx: 100_000, lastUsed: 89_999, lastChat: 30_000, estHistory: 10_000, isAgent: false, agentFallback: 64_000 }), false);
  assert.equal(shouldAutoCompact({ ctx: 100_000, lastUsed: 90_000, lastChat: 30_000, estHistory: 10_000, isAgent: false, agentFallback: 64_000 }), true);
  assert.equal(shouldAutoCompact({ ctx: 100_000, lastUsed: 10_000, lastChat: 10_000, estHistory: 90_000, isAgent: true, agentFallback: 64_000 }), true);
  // static overhead alone above 90% while messages are tiny does not loop
  assert.equal(shouldAutoCompact({ ctx: 100_000, lastUsed: 95_000, lastChat: 200, estHistory: 200, isAgent: false, agentFallback: 64_000 }), false);
  // unknown context falls back to agent budget only
  assert.equal(shouldAutoCompact({ estHistory: 70_000, isAgent: false, agentFallback: 64_000 }), false);
  assert.equal(shouldAutoCompact({ estHistory: 70_000, isAgent: true, agentFallback: 64_000 }), true);
});

test('toolParts counts built-in tools apart from skills: skills keep only their lines, skill_read and the instructions', () => {
  const def = (name: string, description: string) => ({ type: 'function' as const, function: { name, description, parameters: { type: 'object', properties: {} } } });
  const line = '- pdf: Read PDF files';
  const t = {
    defs: [def('mcp__a__x', 'x'), def('project_create_file', 'Create a file '.repeat(20)), def('skill_read', 'Read a skill')],
    prompt: `# Skills\nHow to use them.\n${line}`,
    skillLines: [{ name: 'pdf', line }],
  } as unknown as Toolset;
  const p = toolParts(t);
  assert.deepEqual(p.mcp.map((i) => i.name), ['mcp__a__x']);
  assert.deepEqual(p.tools!.map((i) => i.name), ['project_create_file']);
  assert.deepEqual(p.skills.map((i) => i.name), ['skill_read + skill_run + instructions', 'pdf']);
  const split = splitContext({ system: 0, ...p, chat: 0, files: 0, images: 0 });
  assert.equal(split.tools, Math.round(p.tools![0].tokens)); // no usage reported: the estimate, rounded
  assert.deepEqual(toolParts(null), { mcp: [], tools: [], skills: [] });
});
