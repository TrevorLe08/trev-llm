import type { Cited, StudioQuestion, StudioSection } from '@/types.ts';

// What a Studio output becomes as a file. Plain text builders; the download itself is in components/notebooks/StudyViews.tsx.

// CSV with every cell quoted; the BOM lets Excel read accents.
export const csv = (rows: string[][]) => '﻿' + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n');

// Where a passage came from, as text: "Source: file, page 3", marked when the quote was not found in the source.
export const sourceLine = (c: Cited) => `${c.source}${c.page ? `, page ${c.page}` : ''}${c.verified ? '' : ' (quote not found in the source)'}`;

// A report as Markdown: each section followed by its source and quote as a block quote.
export const reportMarkdown = (title: string, sections: StudioSection[]) =>
  [`# ${title}`, ...sections.map((s) => `## ${s.heading}\n\n${s.body}\n\n> Source: ${sourceLine(s)}\n> “${s.quote.replace(/\s+/g, ' ')}”`)].join('\n\n') + '\n';

// What "Explain" sends to the notebook's chat about a quiz question: the question, the answer picked and, when it was
// wrong, the right one.
export function explainPrompt(q: Pick<StudioQuestion, 'question' | 'options' | 'answer'>, chose: number) {
  const asked = `Tôi đang làm một bài kiểm tra về tài liệu này và nhận được câu hỏi: "${q.question}"\n\nTôi đã chọn câu trả lời: "${q.options[chose]}"\n\n`;
  return chose === q.answer
    ? `${asked}Câu trả lời đó đúng. Hãy giải thích vì sao nó đúng và vì sao các câu trả lời còn lại không đúng.`
    : `${asked}Câu trả lời đó không đúng. Câu trả lời đúng là "${q.options[q.answer]}"\n\nHãy giúp tôi hiểu vì sao câu trả lời của tôi không đúng.`;
}
