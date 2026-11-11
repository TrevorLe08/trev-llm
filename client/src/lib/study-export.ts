import type { Cited, StudioPoint, StudioQuestion, StudioSection } from '@/types.ts';

// What a Studio output becomes as a file. Plain text builders; the download itself is in components/notebooks/StudyViews.tsx.

// CSV with every cell quoted; the BOM lets Excel read accents.
export const csv = (rows: string[][]) => '﻿' + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n');

// Where a passage came from, as text: "Source: file, page 3", marked when the quote was not found in the source.
export const sourceLine = (c: Cited) => `${c.source}${c.page ? `, page ${c.page}` : ''}${c.verified ? '' : ' (quote not found in the source)'}`;

// A study guide's questions, as Markdown.
const checksMarkdown = (s: StudioSection) => (s.checks?.length ? `\n\n**Test yourself**\n\n${s.checks.map((c) => `**Q:** ${c.question}\n\n**A:** ${c.answer}`).join('\n\n')}` : '');

// A report as Markdown: each section followed by its source and quote as a block quote.
export const reportMarkdown = (title: string, sections: StudioSection[]) =>
  [`# ${title}`, ...sections.map((s) => `## ${s.heading}\n\n${s.body}${checksMarkdown(s)}\n\n> Source: ${sourceLine(s)}\n> “${s.quote.replace(/\s+/g, ' ')}”`)].join('\n\n') + '\n';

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
  rows.map((r, i) => `| ${r.map((c) => c.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()).join(' | ')} |${i ? '' : `\n|${r.map(() => '---').join('|')}|`}`).join('\n');

// Word, Excel or PDF built by the server from Markdown, the way the AI's files are.
export async function downloadOffice(name: string, markdown: string) {
  const res = await fetch('/api/uploads/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, markdown }) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Error ${res.status}`);
  downloadBlob(name, await res.blob());
}

// Saves a file made in the page.
export function downloadBlob(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]+/g, ' ').trim();
  a.click();
  URL.revokeObjectURL(a.href);
}

// A finished quiz's results, sent to the chat it shows in: an agent then notes the mistakes (agent/notebooks.ts).
export function resultsPrompt(questions: Pick<StudioQuestion, 'question' | 'options' | 'answer'>[], picked: (number | undefined)[]) {
  const right = questions.filter((q, i) => picked[i] === q.answer).length;
  const lines = questions.map((q, i) => {
    const p = picked[i];
    const said = p === undefined ? 'bỏ qua' : p === q.answer ? `✓ ${q.options[p]}` : `✗ ${q.options[p]} (đúng: ${q.options[q.answer]})`;
    return `${i + 1}. ${q.question}\n→ ${said}`;
  });
  return `Kết quả bài quiz: đúng ${right}/${questions.length}.\n\n${lines.join('\n\n')}`;
}

// What "Explain" sends to the notebook's chat about a quiz question: the question, the answer picked and, when it was
// wrong, the right one.
export function explainPrompt(q: Pick<StudioQuestion, 'question' | 'options' | 'answer'>, chose: number) {
  const asked = `Tôi đang làm một bài kiểm tra về tài liệu này và nhận được câu hỏi: "${q.question}"\n\nTôi đã chọn câu trả lời: "${q.options[chose]}"\n\n`;
  return chose === q.answer
    ? `${asked}Câu trả lời đó đúng. Hãy giải thích vì sao nó đúng và vì sao các câu trả lời còn lại không đúng.`
    : `${asked}Câu trả lời đó không đúng. Câu trả lời đúng là "${q.options[q.answer]}"\n\nHãy giúp tôi hiểu vì sao câu trả lời của tôi không đúng.`;
}

// Where the person is in a quiz, kept in this browser: closing the dialog or asking Explain unmounts it. The options were
// shuffled once on the server, so a saved pick stays the same option.
export function savedQuiz(key: string, total: number): { at: number; picked: (number | undefined)[]; done: boolean } {
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? '{}') as { at?: number; picked?: (number | null)[]; done?: boolean };
    return { at: s.at !== undefined && s.at >= 0 && s.at < total ? s.at : 0, picked: (s.picked ?? []).map((p) => p ?? undefined), done: !!s.done }; // JSON makes a skipped question null
  } catch {
    return { at: 0, picked: [], done: false };
  }
}
