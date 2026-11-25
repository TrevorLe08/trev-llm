import { modelLabel } from './model-name.ts';
import type { ModelInfo } from '../types.ts';

export interface ModelOption {
  id: string;
  name?: string;
  label?: string;
  icon?: string | null;
  starred?: boolean;
  vision?: boolean;
  loaded?: boolean;
  params?: string | null;
  quant?: string | null;
  error?: ModelInfo['error'];
}

export function fromModelInfo(m: ModelInfo): ModelOption {
  return {
    id: m.id,
    name: m.name,
    icon: m.icon,
    starred: m.starred,
    vision: m.vision,
    loaded: m.loaded.length > 0,
    params: m.params,
    quant: m.quant,
    error: m.error,
  };
}

export const optionLabel = (m: Pick<ModelOption, 'id' | 'name' | 'label'>) => m.label ?? modelLabel(m.id, m.name);

// Enriches string model IDs (from /settings/:tab/models) with metadata from the provider's model list,
// optionally filtering hidden models (keeping the currently picked one) and sorting starred models first.
export function buildModelOptions(
  ids: string[],
  meta: ModelInfo[],
  opts?: { filterHidden?: boolean; keep?: string },
): ModelOption[] {
  const byId = new Map(meta.map((m) => [m.id, m]));
  const visible = opts?.filterHidden ? ids.filter((id) => !byId.get(id)?.hidden || id === opts.keep) : ids;
  const mapped: ModelOption[] = visible.map((id) => {
    const m = byId.get(id);
    return {
      ...(m ? fromModelInfo(m) : { id }),
      ...(id === 'edge-tts' && { label: 'edge-tts (free)' }),
    };
  });
  return [...mapped].sort((a, b) => +!!b.starred - +!!a.starred);
}

export function filterModelOptions(options: ModelOption[], rawQuery: string): ModelOption[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return options;
  return options.filter((m) =>
    `${m.id} ${m.name ?? ''} ${m.label ?? ''} ${modelLabel(m.id, m.name)}`.toLowerCase().includes(q),
  );
}
