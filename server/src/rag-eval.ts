// Scores notebook search on questions with known answers (.agent/notebooklm-rag.md): for each question, were the
// passages a chat reply would be sent the right ones, how high, and how many tokens. Searches the notebook's ticked
// sources the way a reply does (keywords, meaning and a reranker when picked; without the model's rewrite of the
// question). Reads the app's data; may index or embed sources that were not yet.
//   pnpm --filter server rag-eval rag-eval/cntt.json [--show] [--budget 2000]
//
// A set: { "notebook": name or id, "questions": [{ "q": "…", "expect": [{ "source"?: part of its name, "page"?: 3,
// "text"?: words the passage holds }] }] }. A question is found when every expect is met by one of the passages sent;
// "none": true marks a question the sources do not answer (counted apart: see tally).
import { readFileSync } from 'node:fs';
import { all, get } from './core/db.ts';
import { notebookContext, type Cite } from './chat/notebooks.ts';
import { fileBudget } from './chat/projects.ts';
import { pageAt } from './core/documents.ts';
import { pageStarts } from './routes/uploads.ts';

interface Expect {
  source?: string;
  page?: number;
  text?: string;
}
interface Question {
  q: string;
  expect?: Expect[];
  none?: boolean;
}

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/\s+/g, ' ');

// The first passage (0-based) meeting `e`, or -1. A passage may run over several pages: `pagesOf` gives the first and last.
export function rankOf(e: Expect, cites: Cite[], textOf: (c: Cite) => string, pagesOf: (c: Cite) => [number, number] | null): number {
  return cites.findIndex((c) => {
    const pages = e.page ? pagesOf(c) : null;
    return (
      (!e.source || norm(c.name).includes(norm(e.source))) &&
      (!e.page || (!!pages && pages[0] <= e.page && e.page <= pages[1])) &&
      (!e.text || norm(textOf(c)).includes(norm(e.text)))
    );
  });
}

// The score of a set. A question is found when every expect is met; its rank is the worst of them (the answer needs all
// its passages), so MRR does not reward finding one part early. A "none" question that still got passages is a false
// alarm: searching always returns something, and the model is then left to see that it does not answer.
export function tally(rows: { none?: boolean; ranks: number[]; passages: number }[]) {
  const asked = rows.filter((r) => !r.none);
  const found = asked.filter((r) => r.ranks.length > 0 && r.ranks.every((k) => k >= 0));
  const rr = found.reduce((s, r) => s + 1 / (Math.max(...r.ranks) + 1), 0);
  const nones = rows.filter((r) => r.none);
  return { asked: asked.length, found: found.length, mrr: asked.length ? rr / asked.length : null, nones: nones.length, falseAlarms: nones.filter((r) => r.passages > 0).length };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--budget');
  const show = args.includes('--show');
  // --budget <tokens>: the room for passages, small enough that a source is not sent whole (by default a chat's own)
  const budget = args.includes('--budget') ? Number(args[args.indexOf('--budget') + 1]) : fileBudget();
  if (!file || !(budget > 0)) {
    console.error('Usage: pnpm --filter server rag-eval <set.json> [--show] [--budget <tokens>]');
    process.exit(1);
  }
  const set = JSON.parse(readFileSync(file, 'utf8')) as { notebook: string; questions: Question[] };
  const nb = get<{ id: string; name: string }>('SELECT id, name FROM notebooks WHERE id = ? OR name = ?', set.notebook, set.notebook);
  if (!nb) throw new Error(`No notebook "${set.notebook}"`);
  const texts = new Map(all<{ id: string; text: string | null }>('SELECT id, text FROM attachments').map((a) => [a.id, a.text ?? '']));
  const textOf = (c: Cite) => texts.get(c.attachment_id)!.slice(c.start, c.start + c.length);
  const starts = new Map<string, number[] | null>();
  for (const id of texts.keys()) starts.set(id, await pageStarts(id));
  const pagesOf = (c: Cite): [number, number] | null => {
    const s = starts.get(c.attachment_id);
    return s ? [pageAt(s, c.start), pageAt(s, c.start + c.length - 1)] : null;
  };

  let tokens = 0;
  const rows: Parameters<typeof tally>[0] = [];
  for (const [i, x] of set.questions.entries()) {
    const cites: Cite[] = [];
    const plan = await notebookContext(nb.id, budget, [x.q], cites);
    const sent = plan.sources ?? { tokens: 0, passages: 0 };
    tokens += sent.tokens;
    const ranks = x.none ? [] : (x.expect ?? []).map((e) => rankOf(e, cites, textOf, pagesOf));
    rows.push({ none: x.none, ranks, passages: sent.passages });
    const ok = ranks.length > 0 && ranks.every((r) => r >= 0);
    const line = x.none
      ? `${sent.passages ? '  !' : '  –'}  ${x.q}  (not in the sources; ${sent.passages} passages sent)`
      : `${ok ? '  ✓' : '  ✗'}  ${x.q}  (${ranks.map((r) => (r < 0 ? 'missing' : `#${r + 1}`)).join(', ')} of ${sent.passages})`;
    console.log(`${String(i + 1).padStart(3)}${line}`);
    if (show) for (const [k, c] of cites.entries()) console.log(`        #${k + 1} ${c.name}${pagesOf(c) ? ` p.${pagesOf(c)!.join('-')}` : ''}: ${textOf(c).slice(0, 90).replace(/\s+/g, ' ')}`);
  }
  const n = set.questions.length;
  const t = tally(rows);
  console.log(
    `\n${nb.name}: found ${t.found} of ${t.asked} (${t.asked ? Math.round((100 * t.found) / t.asked) : 0}%), MRR ${t.mrr === null ? '-' : t.mrr.toFixed(2)} (worst passage of each), ${Math.round(tokens / Math.max(n, 1))} tokens of passages per question` +
      (t.nones ? `; not in the sources: ${t.falseAlarms} of ${t.nones} still sent passages` : ''),
  );
  process.exit(0); // embedding started in the background is left for the app
}
