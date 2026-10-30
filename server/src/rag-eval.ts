// Scores notebook search on questions with known answers (beta/notebooklm-rag.md, 6.11): for each question, were the
// passages a chat reply would be sent the right ones, how high, and how many tokens. Searches the notebook's ticked
// sources the way a reply does (keywords, meaning and a reranker when picked; without the model's rewrite of the
// question). Reads the app's data; may index or embed sources that were not yet.
//   pnpm --filter server rag-eval rag-eval/cntt.json [--show]
//
// A set: { "notebook": name or id, "questions": [{ "q": "…", "expect": [{ "source"?: part of its name, "page"?: 3,
// "text"?: words the passage holds }] }] }. A question is found when every expect is met by one of the passages sent;
// "none": true marks a question the sources do not answer (only listed: the model is the one that should say so).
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

if (import.meta.main) {
  const [file, flag] = process.argv.slice(2);
  if (!file) {
    console.error('Usage: pnpm --filter server rag-eval <set.json> [--show]');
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

  let asked = 0;
  let found = 0;
  let rr = 0; // sum of 1 / rank of the first right passage
  let tokens = 0;
  for (const [i, x] of set.questions.entries()) {
    const cites: Cite[] = [];
    const plan = await notebookContext(nb.id, fileBudget(), [x.q], cites);
    const sent = plan.sources ?? { tokens: 0, passages: 0 };
    tokens += sent.tokens;
    let line: string;
    if (x.none) line = `  –  ${x.q}  (not in the sources; ${sent.passages} passages sent)`;
    else {
      asked++;
      const ranks = (x.expect ?? []).map((e) => rankOf(e, cites, textOf, pagesOf));
      const ok = ranks.length > 0 && ranks.every((r) => r >= 0);
      if (ok) {
        found++;
        rr += 1 / (Math.min(...ranks) + 1);
      }
      line = `${ok ? '  ✓' : '  ✗'}  ${x.q}  (${ranks.map((r) => (r < 0 ? 'missing' : `#${r + 1}`)).join(', ')} of ${sent.passages})`;
    }
    console.log(`${String(i + 1).padStart(3)}${line}`);
    if (flag === '--show') for (const [k, c] of cites.entries()) console.log(`        #${k + 1} ${c.name}${pagesOf(c) ? ` p.${pagesOf(c)!.join('-')}` : ''}: ${textOf(c).slice(0, 90).replace(/\s+/g, ' ')}`);
  }
  const n = set.questions.length;
  console.log(
    `\n${nb.name}: found ${found} of ${asked} (${asked ? Math.round((100 * found) / asked) : 0}%), MRR ${asked ? (rr / asked).toFixed(2) : '-'}, ${Math.round(tokens / Math.max(n, 1))} tokens of passages per question`,
  );
  process.exit(0); // embedding started in the background is left for the app
}
