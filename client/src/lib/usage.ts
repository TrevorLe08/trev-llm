import type { UsageSums } from '@/types.ts';

// Up to 9,999 in full, then 321K, 63.2M, 1.23B, 4.5T: a few characters however big the count grows. English letters on
// purpose: the Vietnamese ones ("Tr", "T") read as other units.
export const compact = (v: number) => (Math.abs(v) < 1e4 ? v.toLocaleString() : v.toLocaleString('en-US', { notation: 'compact', maximumSignificantDigits: 3 }));

// The model a call used, whichever provider served it: the id's last part, any case. "nous/openai/gpt-6-luna" and
// "coarena/gpt-6-luna" are one model; "gpt-6-luna:free" stays apart (another price).
export const modelKey = (model: string) => (model.split('/').pop() ?? model).toLowerCase();

type Row = UsageSums & { providerId: string; model: string; last: number };
export interface ModelGroup {
  key: string;
  name: string; // the last part as one of its ids writes it
  rows: (Row & { cost?: number })[]; // per provider and id, most tokens first
  requests: number;
  input: number;
  cached: number;
  output: number;
  cost?: number; // of the rows with a price; none when no row has one
  last: number;
}

// The rows of the Usage page's table: one per model, its providers inside.
export function groupModels(rows: Row[], costOf: (r: Row) => number | undefined): ModelGroup[] {
  const groups = new Map<string, ModelGroup>();
  for (const r of rows) {
    const key = modelKey(r.model);
    const g = groups.get(key) ?? { key, name: r.model.split('/').pop() || r.model, rows: [], requests: 0, input: 0, cached: 0, output: 0, last: 0 };
    const cost = costOf(r);
    g.rows.push({ ...r, cost });
    g.requests += r.requests;
    g.input += r.input ?? 0;
    g.cached += r.cached ?? 0;
    g.output += r.output ?? 0;
    if (cost !== undefined) g.cost = (g.cost ?? 0) + cost;
    g.last = Math.max(g.last, r.last);
    groups.set(key, g);
  }
  for (const g of groups.values()) g.rows.sort((a, b) => (b.input ?? 0) + (b.output ?? 0) - ((a.input ?? 0) + (a.output ?? 0)));
  return [...groups.values()];
}
