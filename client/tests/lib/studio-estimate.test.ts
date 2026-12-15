import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  estimateStudioRun,
  OVERVIEW_ROOM_CLOUD,
  OVERVIEW_ROOM_LOCAL,
  PROMPT_OVERHEAD,
  STUDIO_ROOM_CLOUD,
  STUDIO_ROOM_LOCAL,
} from '../../src/lib/studio-estimate.ts';

const doneSummary = { status: 'done' as const, done: 2, total: 2, tokens: 500, error: null, stale: false };
const staleSummary = { ...doneSummary, stale: true };

test('estimateStudioRun applies local vs cloud budget caps and model context limits', () => {
  const bigUnsum = [{ tokens: 40_000 }];
  const localStd = estimateStudioRun({
    sources: bigUnsum,
    overview: false,
    topic: '',
    thinking: 'low',
    provider: { id: 'l', name: 'Local', location: 'local', category: 'local' },
    model: 'qwen3',
  });
  assert.equal(localStd.budget, STUDIO_ROOM_LOCAL);
  assert.equal(localStd.sentSourceTokens, STUDIO_ROOM_LOCAL);
  assert.equal(localStd.estInputTokens, STUDIO_ROOM_LOCAL + PROMPT_OVERHEAD);
  assert.ok(localStd.warnings.some((w) => w.includes('GPU VRAM')));

  const localOverview = estimateStudioRun({
    sources: bigUnsum,
    overview: true,
    topic: '',
    thinking: 'low',
    provider: { id: 'l', name: 'Local', location: 'local', category: 'local' },
    model: 'qwen3',
  });
  assert.equal(localOverview.budget, OVERVIEW_ROOM_LOCAL);

  const smallCtx = estimateStudioRun({
    sources: bigUnsum,
    overview: true,
    topic: '',
    thinking: 'low',
    provider: { id: 'l', name: 'Local', location: 'local', category: 'local' },
    model: 'qwen3',
    modelInfo: { id: 'qwen3', maxContext: 8192, loaded: [] },
  });
  assert.equal(smallCtx.budget, 4096);

  const cloudStd = estimateStudioRun({
    sources: bigUnsum,
    overview: false,
    topic: '',
    thinking: 'low',
    provider: { id: 'c', name: 'Gemini', location: 'cloud', category: 'paid' },
    model: 'gemini-3-flash',
  });
  assert.equal(cloudStd.budget, STUDIO_ROOM_CLOUD);

  const cloudOverview = estimateStudioRun({
    sources: bigUnsum,
    overview: true,
    topic: '',
    thinking: 'low',
    provider: { id: 'c', name: 'Gemini', location: 'cloud', category: 'paid' },
    model: 'gemini-3-flash',
  });
  assert.equal(cloudOverview.budget, OVERVIEW_ROOM_CLOUD);
});

test('estimateStudioRun determines sampling mode, cost, and warnings accurately', () => {
  const cloudProv = { id: 'g', name: 'Gemini', location: 'cloud' as const, category: 'paid' as const };
  const prices = [{ providerId: 'g', model: 'gemini-pro', input: 1.25, cached: 0.3, output: 10 }];

  const full = estimateStudioRun({
    sources: [{ tokens: 3000 }],
    overview: false,
    topic: '',
    thinking: 'low',
    provider: cloudProv,
    model: 'gemini-pro',
    prices,
  });
  assert.equal(full.mode, 'full');
  assert.equal(full.modeLabel, 'Full sources');
  assert.equal(full.estInputTokens, 3000 + PROMPT_OVERHEAD);
  assert.equal(full.estInputUsd?.toFixed(6), (((3000 + PROMPT_OVERHEAD) * 1.25) / 1e6).toFixed(6));
  assert.deepEqual(full.warnings, []);

  const topicMode = estimateStudioRun({
    sources: [{ tokens: 20_000 }],
    overview: false,
    topic: 'virtual memory',
    thinking: 'high',
    provider: cloudProv,
    model: 'gemini-pro',
    prices,
  });
  assert.equal(topicMode.mode, 'topic');
  assert.ok(topicMode.warnings.some((w) => w.includes('Thinking high') && w.includes('$10.00/1M output')));

  const sumMode = estimateStudioRun({
    sources: [{ tokens: 20_000, summary: doneSummary }],
    overview: true,
    topic: '',
    thinking: 'low',
    provider: cloudProv,
    model: 'gemini-pro',
  });
  assert.equal(sumMode.budget, STUDIO_ROOM_CLOUD); // summarised sources use STUDIO_ROOM_CLOUD
  assert.equal(sumMode.mode, 'summaries');

  const spreadMode = estimateStudioRun({
    sources: [{ tokens: 20_000, summary: staleSummary }],
    overview: false,
    topic: '',
    thinking: 'low',
    provider: { id: 'l', name: 'Local', location: 'local', category: 'local' },
    model: 'auto',
  });
  assert.equal(spreadMode.mode, 'spread');
  assert.ok(spreadMode.warnings.some((w) => w.includes('Auto cannot run Studio')));
  assert.ok(spreadMode.warnings.some((w) => w.includes('Preparing summaries first')));
});
