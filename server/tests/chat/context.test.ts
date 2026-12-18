import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aboutUser, autoCompactRatio, autoCompactThreshold, countMessageImages, estMessages, estTokens, shouldAutoCompact, splitContext, styleGuide, toolParts, userPrompt } from '../../src/chat/context.ts';
import { apiParams } from '../../src/chat/schema.ts';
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
  assert.match(g, /\nKeep this style in your replies .* takes the tone its purpose needs\.$/);
});

test("the user's system prompt is labelled as winning over the style options; none adds nothing", () => {
  assert.equal(userPrompt(''), '');
  assert.match(userPrompt('Gọi tôi là bro'), /follow these\):\nGọi tôi là bro$/);
});

test('aboutUser puts the profile into the system prompt, empty when there is none', () => {
  assert.equal(aboutUser(undefined), '');
  assert.equal(aboutUser({ name: '  ', bio: '' }), '');
  assert.equal(aboutUser({ name: ' Trevor ', bio: 'Sinh viên CNTT' }), 'About the user (use it where it matters to the question; never bring it into one it does not):\nName: Trevor\nAbout: Sinh viên CNTT');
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

test('toolParts counts built-in tools (including skill_read/skill_run) apart from custom skills, MCP instructions, and skillGuide', () => {
  const def = (name: string, description: string) => ({ type: 'function' as const, function: { name, description, parameters: { type: 'object', properties: {} } } });
  const line = '- pdf: Read PDF files';
  const mcpInstr = '- graphify: Query the codebase graph first.';
  const t = {
    defs: [def('mcp__a__x', 'x'), def('project_create_file', 'Create a file '.repeat(20)), def('skill_read', 'Read a skill'), def('skill_run', 'Run a skill')],
    prompt: `# Skills\nHow to use them.\n${line}\n\n# MCP server instructions\n${mcpInstr}`,
    skillLines: [{ name: 'pdf', line }],
    mcpInstructions: [{ name: 'graphify', text: mcpInstr }],
  } as unknown as Toolset;
  const p = toolParts(t);
  assert.deepEqual(p.mcp.map((i) => i.name), ['mcp__a__x']);
  assert.deepEqual(p.tools!.map((i) => i.name), ['project_create_file', 'skill_read', 'skill_run']);
  assert.deepEqual(p.skills.map((i) => i.name), ['pdf']);
  assert.deepEqual(p.mcpInstructions!.map((i) => i.name), ['graphify']);
  assert.ok(p.skillGuide > 0);
  const split = splitContext({ system: p.skillGuide, systemItems: [{ name: 'Skills system guide', tokens: p.skillGuide }], ...p, chat: 0, files: 0, images: 0 });
  assert.equal(split.tools, Math.round(p.tools![0].tokens) + Math.round(p.tools![1].tokens) + Math.round(p.tools![2].tokens));
  assert.deepEqual(toolParts(null), { mcp: [], mcpInstructions: [], tools: [], skills: [], skillGuide: 0 });
});

test('splitContext keeps system, custom instructions, memory, and MCP instructions distinct and sums exactly to promptTokens', () => {
  const s = splitContext(
    {
      system: 20,
      systemItems: [{ name: 'Agent system prompt', tokens: 20 }],
      userInstructions: 15,
      userInstructionItems: [{ name: 'Model system prompt', tokens: 10 }, { name: 'User profile', tokens: 5 }],
      memory: [{ name: 'AGENTS.md', tokens: 25 }],
      mcp: [{ name: 'mcp__graphify__query_graph', tokens: 15 }],
      mcpInstructions: [{ name: 'graphify', tokens: 10 }],
      tools: [{ name: 'ws_read', tokens: 15 }],
      skills: [{ name: 'pdf', tokens: 10 }],
      chat: 40,
      files: 0,
      images: 0,
    },
    300,
  );
  const total = s.system + s.userInstructions + s.memory + s.mcp + s.mcpInstructions + s.tools + s.skills + s.chat + s.files + s.summary + s.project + s.images;
  assert.equal(total, 300);
  assert.deepEqual(s.memoryItems, [{ name: 'AGENTS.md', tokens: 50 }]);
  assert.deepEqual(s.mcpInstructionItems, [{ name: 'graphify', tokens: 20 }]);
  assert.deepEqual(s.userInstructionItems, [{ name: 'Model system prompt', tokens: 20 }, { name: 'User profile', tokens: 10 }]);
});

test('autoCompactRatio clamps 10..90, floors small models at 8k, respects custom ratios, and strips auto_compact_pct from apiParams', () => {
  assert.equal(autoCompactRatio(undefined), 0.9);
  assert.equal(autoCompactRatio(5), 0.1);
  assert.equal(autoCompactRatio(15), 0.15);
  assert.equal(autoCompactRatio(95), 0.9);

  // 1M window at 15% triggers at 150k, avoiding 200k long-context tier jump.
  assert.equal(autoCompactThreshold(1_000_000, 0.15), 150_000);
  assert.equal(shouldAutoCompact({ ctx: 1_000_000, lastUsed: 149_999, lastChat: 50_000, estHistory: 50_000, isAgent: true, agentFallback: 64_000, ratio: 0.15 }), false);
  assert.equal(shouldAutoCompact({ ctx: 1_000_000, lastUsed: 150_000, lastChat: 50_000, estHistory: 50_000, isAgent: true, agentFallback: 64_000, ratio: 0.15 }), true);

  // 32k window at 10% (3.2k raw) is floored safely at 8k so low % never loops.
  assert.equal(autoCompactThreshold(32_000, 0.1), 8_000);
  assert.equal(shouldAutoCompact({ ctx: 32_000, lastUsed: 7_500, lastChat: 4_000, estHistory: 4_000, isAgent: false, agentFallback: 64_000, ratio: 0.1 }), false);
  assert.equal(shouldAutoCompact({ ctx: 32_000, lastUsed: 8_500, lastChat: 4_000, estHistory: 4_000, isAgent: false, agentFallback: 64_000, ratio: 0.1 }), true);

  // Static overhead guard still applies.
  assert.equal(shouldAutoCompact({ ctx: 1_000_000, lastUsed: 160_000, lastChat: 200, estHistory: 200, isAgent: false, agentFallback: 64_000, ratio: 0.15 }), false);

  // Client-only setting is stripped before sending upstream API params.
  const sent = apiParams({ temperature: 0.7, auto_compact_pct: 20 }, { kind: 'openai', base_url: 'https://api.openai.com/v1' });
  assert.equal('auto_compact_pct' in sent, false);
  assert.equal(sent.temperature, 0.7);
});

test('estMessages counts reasoning_content, countMessageImages counts image parts, and splitContext clamps static scaling', () => {
  const msgs = [
    { role: 'assistant' as const, content: 'abcd', reasoning_content: 'abcdefgh' },
    {
      role: 'user' as const,
      content: [
        { type: 'text' as const, text: 'abcd' },
        { type: 'image_url' as const, image_url: { url: 'data:image/jpeg;base64,1' } },
        { type: 'image_url' as const, image_url: { url: 'data:image/jpeg;base64,2' } },
      ],
    },
  ];
  assert.equal(estMessages(msgs), 4);
  assert.equal(countMessageImages(msgs), 2);

  // Even when images === 0 and promptTokens is 10x larger than text estimates, static buckets are capped at 2.5x
  const s = splitContext(
    {
      system: 2000,
      systemItems: [{ name: 'Agent prompt', tokens: 2000 }],
      tools: [{ name: 'ws_read', tokens: 10000 }],
      mcp: [{ name: 'mcp__x__y', tokens: 400 }],
      skills: [{ name: 'pdf', tokens: 200 }],
      chat: 10000,
      files: 0,
      images: 0,
    },
    300_000,
  );
  assert.equal(s.system, 5000);
  assert.equal(s.tools, 25000);
  assert.equal(s.mcp, 1000);
  assert.equal(s.skills, 500);
  assert.equal(s.system + s.tools + s.mcp + s.skills + s.chat + s.files + s.images, 300_000);
});
