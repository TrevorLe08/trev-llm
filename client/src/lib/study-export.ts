import type { Cited, StudioPoint, StudioQuestion, StudioSection } from '@/types.ts';
import { parseUi, type Block, type MindNode } from '@/components/ui-intelligent/parse.ts';
import { noteLocked } from '@/api/client.ts';

// What a Studio output becomes as a file. Plain text builders; the download itself is in components/notebooks/StudyViews.tsx.

// CSV with every cell quoted; the BOM lets Excel read accents and leading formula characters are neutralized.
const safeCsvCell = (c: string) => (/^[\t\r ]*[=+\-@]|^[\t\r]/.test(c) ? `'${c}` : c);
export const csv = (rows: string[][]) => '﻿' + rows.map((r) => r.map((c) => `"${safeCsvCell(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');

// Where a passage came from, as text: "Source: file, page 3", marked when the quote was not found in the source.
export const sourceLine = (c: Cited) => `${c.source}${c.page ? `, page ${c.page}` : ''}${c.verified ? '' : ' (quote not found in the source)'}`;

// A study guide's questions, as Markdown.
const checksMarkdown = (s: StudioSection) => (s.checks?.length ? `\n\n**Test yourself**\n\n${s.checks.map((c) => `**Q:** ${c.question}\n\n**A:** ${c.answer}`).join('\n\n')}` : '');

// A ```ui block as Markdown for a file, which cannot draw it: its numbers, rows and items as text; what only works on
// screen (a form, a calculator) is left out.
function uiMarkdown(b: Block): string {
  const list = (items: string[]) => items.map((t) => `- ${t}`).join('\n');
  const walk = (n: MindNode, d: number): string[] => [`${'  '.repeat(d)}- ${n.label}`, ...(n.children ?? []).flatMap((c) => walk(c, d + 1))];
  const body = (() => {
    switch (b.type) {
      case 'stats':
        return list(b.items.map((s) => `**${s.label}:** ${s.value}${s.unit ? ` ${s.unit}` : ''}${s.caption ? ` (${s.caption})` : ''}`));
      case 'chart':
        return mdTable([['', ...b.series.map((s) => s.name)], ...b.labels.map((l, i) => [l, ...b.series.map((s) => String(s.values[i] ?? ''))])]);
      case 'table':
        return mdTable([b.columns, ...b.rows]);
      case 'cards':
        return list(b.items.map((t) => `**${t.title}**${t.text ? `: ${t.text}` : ''}`));
      case 'checklist':
        return b.groups.map((g) => `${g.name ? `**${g.name}**\n\n` : ''}${g.items.map((it, i) => `${b.ordered ? `${i + 1}.` : '-'} ${it.text}`).join('\n')}`).join('\n\n');
      case 'text':
        return b.text;
      case 'exercises':
        return b.items.map((e, i) => `**${e.title ?? `${i + 1}.`}**\n\n${e.question}\n\n→ ${e.answer}`).join('\n\n');
      case 'timeline':
        return list(b.items.map((t) => `${t.time ? `**${t.time}** ` : ''}${t.title}${t.text ? `: ${t.text}` : ''}`));
      case 'compare':
        return b.options.map((o) => `**${o.name}**${o.text ? `: ${o.text}` : ''}\n\n${list([...o.points, ...o.pros.map((p) => `+ ${p}`), ...o.cons.map((c) => `− ${c}`)])}`).join('\n\n');
      case 'places':
        return list(b.places.map((p) => `**${p.name}**${p.address ? `, ${p.address}` : ''}${p.note ? `: ${p.note}` : ''}`));
      case 'mindmap':
        return walk(b.root, 0).join('\n');
      case 'study':
        return list(b.levels.flatMap((l) => l.cards.map((c) => `**${c.front}**: ${c.back}`)));
      case 'tabs':
        return b.tabs.map((t) => `**${t.label}**\n\n${t.blocks.map(uiMarkdown).join('\n\n')}`).join('\n\n');
      case 'section':
        return b.blocks.map(uiMarkdown).join('\n\n');
      default:
        return ''; // a form, a calculator
    }
  })();
  return body && `${b.title ? `**${b.title}**\n\n` : ''}${body}${b.note ? `\n\n${b.note}` : ''}`;
}
// A section's text for a file: its ```ui blocks as Markdown (one that does not read is left out, as the app shows it as code).
export const fileBody = (md: string) =>
  md.replace(/```ui\s*\n([\s\S]*?)```/g, (_, json: string) => {
    const r = parseUi(json);
    return 'block' in r ? uiMarkdown(r.block) : '';
  });

// A report as Markdown: each section followed by its source and quote as a block quote.
export const reportMarkdown = (title: string, sections: StudioSection[]) =>
  [`# ${title}`, ...sections.map((s) => `## ${s.heading}\n\n${fileBody(s.body)}${checksMarkdown(s)}\n\n> Source: ${sourceLine(s)}\n> “${s.quote.replace(/\s+/g, ' ')}”`)].join('\n\n') + '\n';

// What "Ask about this" sends to the notebook's chat about a branch of a mind map: the labels from the root down to it.
export function branchPrompt(path: string[]) {
  const name = (p: string[]) => `«${p.join(' › ')}»`;
  return path.length > 1
    ? `Dựa trên các tài liệu này, hãy giải thích ${name(path)}: nó là gì và nó liên quan thế nào đến ${name(path.slice(0, -1))}.`
    : `Dựa trên các tài liệu này, hãy giải thích ${name(path)}: nó là gì và gồm những ý chính nào.`;
}

// What the "ask" buttons of key points, summaries, FAQs and study guides send to the notebook's chat.
export const pointPrompt = (point: string) => `Dựa trên các tài liệu này, hãy giải thích kỹ hơn ý chính sau và cho một ví dụ: "${point}"`;
export const sectionPrompt = (heading: string) => `Dựa trên các tài liệu này, hãy giải thích kỹ hơn phần «${heading}» và cho ví dụ.`;
export const quizPrompt = (heading: string) => `Dựa trên các tài liệu này, cho tôi 3 câu hỏi ngắn để tự kiểm tra phần «${heading}», đáp án để ở cuối.`;
// A key point: a plain string in the ones made before they were cited.
export const pointText = (p: string | StudioPoint) => (typeof p === 'string' ? p : p.text);
export const pointsMarkdown = (title: string, points: (string | StudioPoint)[]) => `# ${title}\n\n${points.map((p, i) => `${i + 1}. ${pointText(p)}${typeof p === 'string' ? '' : ` *(${sourceLine(p)})*`}`).join('\n')}\n`;

// Rows as a Markdown table (the first is the header), for the Word/Excel/PDF exports.
export const mdTable = (rows: string[][]) =>
  // a cell starting with = is text (a flashcard "=5+3"), not an Excel formula: \= (server chat/office.ts)
  rows.map((r, i) => `| ${r.map((c) => c.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim().replace(/^=/, '\\=')).join(' | ')} |${i ? '' : `\n|${r.map(() => '---').join('|')}|`}`).join('\n');

// Word, Excel or PDF built by the server from Markdown, the way the AI's files are.
export async function downloadOffice(name: string, markdown: string) {
  const res = await fetch('/api/uploads/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, markdown }) });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    noteLocked(res.status, data); // the app lock shows the lock screen, as api() does
    throw new Error(data.error ?? `Error ${res.status}`);
  }
  downloadBlob(name, await res.blob());
}

// Saves a file made in the page. Its object URL is let go a minute later: revoked at once, a slow browser may not have
// read it yet and save nothing.
export function downloadBlob(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]+/g, ' ').trim();
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

// A quiz answer: the option picked (single, as saved before types came), the options ticked (multi), the piece put in
// each blank (cloze) or the option joined to each left item (match).
export type QuizPick = number | number[];
type Asked = Pick<StudioQuestion, 'question' | 'options' | 'answer'> & Partial<Pick<StudioQuestion, 'type' | 'answers' | 'left'>>;
const BLANK = /_{3,}/g;
const asList = (q: Asked, p: QuizPick) => (typeof p === 'number' ? [p] : q.type === 'multi' ? [...p].sort((a, b) => a - b) : p);
// A multi question's answers in any order (a model may write [2, 0]); a cloze or match keeps its order, one per blank or row.
export const rightPick = (q: Asked): number[] => (q.answers ? (q.type === 'multi' ? [...q.answers].sort((a, b) => a - b) : q.answers) : [q.answer ?? -1]);
export const isRight = (q: Asked, p: QuizPick | undefined) => p !== undefined && asList(q, p).join() === rightPick(q).join();
// The answer in words: the options, the sentence with its blanks filled ([piece]), or the pairs joined (a → b).
export function pickText(q: Asked, p: QuizPick) {
  const list = asList(q, p);
  if (q.type === 'match') return (q.left ?? []).map((l, i) => `${l} → ${q.options[list[i]] ?? '?'}`).join('; ');
  if (q.type !== 'cloze') return list.map((k) => q.options[k]).join('; ');
  let i = 0;
  return q.question.replace(BLANK, () => `[${q.options[list[i++]] ?? '___'}]`);
}

// A finished quiz's results, sent to the chat it shows in: an agent then notes the mistakes (agent/notebooks.ts).
export function resultsPrompt(questions: Asked[], picked: (QuizPick | undefined)[]) {
  const right = questions.filter((q, i) => isRight(q, picked[i])).length;
  const lines = questions.map((q, i) => {
    const p = picked[i];
    const said = p === undefined ? 'bỏ qua' : isRight(q, p) ? `✓ ${pickText(q, p)}` : `✗ ${pickText(q, p)} (đúng: ${pickText(q, rightPick(q))})`;
    return `${i + 1}. ${q.question}\n→ ${said}`;
  });
  return `Kết quả bài quiz: đúng ${right}/${questions.length}.\n\n${lines.join('\n\n')}`;
}

// What "Explain" sends to the notebook's chat about a quiz question: the question, the answer picked and, when it was
// wrong, the right one.
export function explainPrompt(q: Asked, chose: QuizPick) {
  const asked = `Tôi đang làm một bài kiểm tra về tài liệu này và nhận được câu hỏi: "${q.question}"\n\nTôi đã chọn câu trả lời: "${pickText(q, chose)}"\n\n`;
  return isRight(q, chose)
    ? `${asked}Câu trả lời đó đúng. Hãy giải thích vì sao nó đúng và vì sao các câu trả lời còn lại không đúng.`
    : `${asked}Câu trả lời đó không đúng. Câu trả lời đúng là "${pickText(q, rightPick(q))}"\n\nHãy giúp tôi hiểu vì sao câu trả lời của tôi không đúng.`;
}

// Where the person is in a quiz, kept in this browser: closing the dialog or asking Explain unmounts it. The options were
// shuffled once on the server, so a saved pick stays the same option. `order`: the questions being taken, as indexes
// (all of them, shuffled on Start over, or only the ones to retry); `at` is a place in it, `picked` is by question.
export function savedQuiz(key: string, total: number): { at: number; picked: (QuizPick | undefined)[]; done: boolean; order: number[] } {
  const all = Array.from({ length: total }, (_, i) => i);
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? '{}') as { at?: number; picked?: (QuizPick | null)[]; done?: boolean; order?: unknown };
    const o = s.order;
    const order = Array.isArray(o) && o.length && o.every((i) => Number.isInteger(i) && i >= 0 && i < total) && new Set(o).size === o.length ? (o as number[]) : all;
    const at = Number.isInteger(s.at) && s.at! >= 0 && s.at! < order.length ? s.at! : 0; // null, "2" or 1.5 from a broken save: the start
    return { at, picked: Array.isArray(s.picked) ? s.picked.map((p) => p ?? undefined) : [], done: !!s.done, order }; // JSON makes a skipped question null
  } catch {
    return { at: 0, picked: [], done: false, order: all };
  }
}

// A copy in random order (Fisher-Yates).
export function shuffle<T>(list: T[], random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// The questions to take again: the wrong and the skipped ones of `order`, in its order.
export const toRetry = (questions: Parameters<typeof isRight>[0][], picked: (QuizPick | undefined)[], order: number[]) => order.filter((i) => !isRight(questions[i], picked[i]));
