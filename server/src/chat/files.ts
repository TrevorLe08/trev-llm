import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run, UPLOAD_DIR } from '../core/db.ts';
import type { Entry } from '../tools/index.ts';
import type { Cite } from './notebooks.ts';
import { buildFile, FORMATS } from './office.ts';
import { fn } from './projects.ts';

// The passages a notebook file cites as [n], listed at its end (as a sheet for xlsx, which only keeps tables).
export function withSources(name: string, content: string, cites: Cite[]) {
  const used = [...new Set([...content.matchAll(/\[(\d+)\]/g)].map((m) => +m[1]))].filter((n) => cites[n - 1]).sort((a, b) => a - b);
  if (!used.length) return content;
  const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ');
  const at = (c: Cite) => `${c.name}${c.page ? `, p. ${c.page}` : ''}`;
  const list = /\.xlsx$/i.test(name)
    ? ['| # | Source |', '|---|---|', ...used.map((n) => `| [${n}] | ${cell(at(cites[n - 1]))} |`)]
    : used.map((n) => `- [${n}] ${at(cites[n - 1])}`);
  return `${content.trimEnd()}\n\n## Sources\n\n${list.join('\n')}\n`;
}

// A file the AI makes in an ordinary or notebook chat. It is kept with the reply (listed under it, deleted with the chat).
// cites: a notebook chat's passages, so its [n] are named at the end of the file.
export function createFileTool(cites?: Cite[]): [string, Entry] {
  return [
    'create_file',
    {
      def: fn(
        'create_file',
        `Create a file for the user to download, when they ask for one (a report, a document, a spreadsheet, slides, code). Text or code files, Word, Excel, PowerPoint or PDF. ${FORMATS} Write the complete content.${cites ? ' Cite sources as [n] like in your answers: they are listed at the end of the file.' : ''}`,
        { name: { type: 'string', description: 'File name with extension, e.g. report.docx' }, content: { type: 'string', description: 'The whole file' } },
        ['name', 'content'],
      ),
      approvalKey: () => null, // only adds a file
      run: async (a) => {
        const name = String(a.name ?? '').split(/[\\/]/).pop()!.replace(/[:*?"<>|\u0000-\u001f]+/g, ' ').trim();
        if (!name || /^\.+$/.test(name)) throw new Error('Give the file a name with an extension, e.g. report.docx');
        const content = cites ? withSources(name, String(a.content ?? ''), cites) : String(a.content ?? '');
        const { bytes, mime } = await buildFile(name, content);
        const id = randomUUID();
        writeFileSync(join(UPLOAD_DIR, id), bytes);
        run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, name, mime, bytes.length, content, Date.now());
        return { ok: true, text: `Created ${name}: the user can download it under your reply.`, file: { id, path: name } };
      },
    },
  ];
}
