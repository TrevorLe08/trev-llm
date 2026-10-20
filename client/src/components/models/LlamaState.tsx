import type { ModelInfo } from '@/types.ts';
import { Badge } from '@/components/ui/badge';

// Load state of a llama.cpp model, with live progress while it loads or downloads.
export default function LlamaState({ m, pct }: { m: ModelInfo; pct?: number }) {
  const s = m.state ?? 'unloaded';
  if (s === 'loaded') return <Badge variant="success">Loaded{m.loaded[0]?.contextLength ? ` · ctx ${m.loaded[0].contextLength.toLocaleString()}` : ''}</Badge>;
  if (s === 'loading') return <Badge variant="warning">Loading{pct !== undefined ? ` ${pct}%` : '…'}</Badge>;
  if (s === 'downloading') return <Badge variant="warning">Downloading{pct !== undefined ? ` ${pct}%` : '…'}</Badge>;
  if (s === 'failed') return <Badge variant="destructive" title="See the llama-server log in the panel above">Load failed</Badge>;
  if (s === 'sleeping') return <Badge variant="secondary">Sleeping</Badge>;
  if (s === 'incomplete') return <Badge variant="outline">Incomplete</Badge>;
  return <span className="text-xs text-muted-foreground">Not loaded</span>;
}
