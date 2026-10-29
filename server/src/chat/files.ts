import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run, UPLOAD_DIR } from '../core/db.ts';
import type { Entry } from '../tools/index.ts';
import { buildFile, FORMATS } from './office.ts';
import { fn } from './projects.ts';

// A file the AI makes in an ordinary chat. It is kept with the reply (listed under it, deleted with the chat).
export function createFileTool(): [string, Entry] {
  return [
    'create_file',
    {
      def: fn(
        'create_file',
        `Create a file for the user to download, when they ask for one (a report, a document, a spreadsheet, slides, code). Text or code files, Word, Excel, PowerPoint or PDF. ${FORMATS} Write the complete content.`,
        { name: { type: 'string', description: 'File name with extension, e.g. report.docx' }, content: { type: 'string', description: 'The whole file' } },
        ['name', 'content'],
      ),
      approvalKey: () => null, // only adds a file
      run: async (a) => {
        const name = String(a.name ?? '').split(/[\\/]/).pop()!.replace(/[:*?"<>|\u0000-\u001f]+/g, ' ').trim();
        if (!name || /^\.+$/.test(name)) throw new Error('Give the file a name with an extension, e.g. report.docx');
        const content = String(a.content ?? '');
        const { bytes, mime } = await buildFile(name, content);
        const id = randomUUID();
        writeFileSync(join(UPLOAD_DIR, id), bytes);
        run('INSERT INTO attachments VALUES (?, ?, ?, ?, ?, ?)', id, name, mime, bytes.length, content, Date.now());
        return { ok: true, text: `Created ${name}: the user can download it under your reply.`, file: { id, path: name } };
      },
    },
  ];
}
