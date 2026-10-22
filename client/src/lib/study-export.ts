import type { Cited, StudioSection } from '@/types.ts';

// What a Studio output becomes as a file. Plain text builders; the download itself is in components/notebooks/StudyViews.tsx.

// CSV with every cell quoted; the BOM lets Excel read accents.
export const csv = (rows: string[][]) => '﻿' + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n');

// Where a passage came from, as text: "Source: file, page 3", marked when the quote was not found in the source.
export const sourceLine = (c: Cited) => `${c.source}${c.page ? `, page ${c.page}` : ''}${c.verified ? '' : ' (quote not found in the source)'}`;

// A report as Markdown: each section followed by its source and quote as a block quote.
export const reportMarkdown = (title: string, sections: StudioSection[]) =>
  [`# ${title}`, ...sections.map((s) => `## ${s.heading}\n\n${s.body}\n\n> Source: ${sourceLine(s)}\n> “${s.quote.replace(/\s+/g, ' ')}”`)].join('\n\n') + '\n';
