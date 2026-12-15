import type { ModelInfo, ModelPrice, NotebookView, Provider } from '@/types.ts';
import { fmtUsd } from './cost.ts';

export const STUDIO_ROOM_CLOUD = 12_000;
export const OVERVIEW_ROOM_CLOUD = 30_000;
export const STUDIO_ROOM_LOCAL = 6_000;
export const OVERVIEW_ROOM_LOCAL = 10_000;
export const BIG_SOURCE = 8_000;
export const DEFAULT_BUDGET = 32_000;
export const MAX_BUDGET = 100_000;
export const PROMPT_OVERHEAD = 800;

export type StudioThinking = 'none' | 'low' | 'medium' | 'high';
export type SamplingMode = 'full' | 'topic' | 'summaries' | 'spread';

export interface StudioEstimateInput {
  sources: Pick<NotebookView['sources'][number], 'tokens' | 'summary'>[];
  overview: boolean;
  topic: string;
  thinking: StudioThinking;
  provider?: Pick<Provider, 'id' | 'name' | 'location' | 'category'>;
  model?: string;
  modelInfo?: Pick<ModelInfo, 'id' | 'name' | 'maxContext' | 'loaded'>;
  prices?: ModelPrice[];
}

export interface StudioEstimate {
  budget: number;
  sourceTokens: number;
  sentSourceTokens: number;
  estInputTokens: number;
  mode: SamplingMode;
  modeLabel: string;
  estInputUsd?: number;
  warnings: string[];
}

const fmtShort = (n: number) =>
  n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(n >= 1e5 ? 0 : 1)}k` : String(Math.round(n));

export function estimateStudioRun({
  sources,
  overview,
  topic,
  thinking,
  provider,
  model,
  modelInfo,
  prices = [],
}: StudioEstimateInput): StudioEstimate {
  const local = provider?.location === 'local';
  const unsummarised = sources.some((s) => s.tokens > BIG_SOURCE && (!s.summary || s.summary.status !== 'done' || s.summary.stale));
  const tierCap = overview && unsummarised ? (local ? OVERVIEW_ROOM_LOCAL : OVERVIEW_ROOM_CLOUD) : local ? STUDIO_ROOM_LOCAL : STUDIO_ROOM_CLOUD;
  const ctx = modelInfo?.loaded?.[0]?.contextLength ?? modelInfo?.maxContext ?? undefined;
  const fileCap = Math.min(MAX_BUDGET, ctx ? Math.floor(ctx / 2) : DEFAULT_BUDGET);
  const budget = Math.min(fileCap, tierCap);

  const sourceTokens = sources.reduce((n, s) => n + s.tokens, 0);
  const sentSourceTokens = Math.min(sourceTokens, budget);
  const estInputTokens = sourceTokens > 0 ? sentSourceTokens + PROMPT_OVERHEAD : 0;

  let mode: SamplingMode = 'full';
  let modeLabel = 'Full sources';
  if (sourceTokens > budget) {
    if (topic.trim()) {
      mode = 'topic';
      modeLabel = 'Topic-matched excerpts';
    } else if (sources.some((s) => s.tokens > BIG_SOURCE && s.summary?.status === 'done' && !s.summary.stale)) {
      mode = 'summaries';
      modeLabel = 'Summaries + excerpts';
    } else {
      mode = 'spread';
      modeLabel = 'Spread excerpts';
    }
  }

  const price = provider && model ? prices.find((p) => p.providerId === provider.id && p.model === model) : undefined;
  const estInputUsd = price && estInputTokens > 0 ? (estInputTokens * price.input) / 1e6 : undefined;

  const warnings: string[] = [];
  if (model === 'auto') {
    warnings.push('Pick a specific model in the top bar (Auto cannot run Studio).');
  }
  if (provider?.category === 'paid' && (thinking === 'medium' || thinking === 'high')) {
    const outRate = price?.output !== undefined ? ` (${fmtUsd(price.output)}/1M output)` : '';
    warnings.push(`Thinking ${thinking} bills reasoning tokens at the output rate${outRate}; Low is usually enough for Studio.`);
  }
  if (local && sourceTokens > budget) {
    warnings.push(`Local model cap is ${fmtShort(budget)} source tokens to keep KV cache within GPU VRAM.`);
  }
  if (mode === 'spread' && unsummarised) {
    warnings.push('Preparing summaries first improves coverage of large sources.');
  }

  return {
    budget,
    sourceTokens,
    sentSourceTokens,
    estInputTokens,
    mode,
    modeLabel,
    estInputUsd,
    warnings,
  };
}
