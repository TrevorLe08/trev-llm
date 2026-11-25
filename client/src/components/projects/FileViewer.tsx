import { Spinner } from '@/components/loaders/Spinner.tsx';
import type { MouseEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileInput } from 'lucide-react';
import { api } from '@/api/client.ts';
import { fileToSource } from '@/state/projects.ts';
import type { ProjectView, StudioSlide } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import Markdown, { MarkdownFile } from '@/components/chat/Markdown.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import { SlideDeck } from '@/components/notebooks/SlideDeck.tsx';

type ProjectFile = ProjectView['files'][number];

// Files that run when opened or started: an AI-written one may be harmful (a mistake, or a prompt injection in a source).
const RUNNABLE = /\.(bat|cmd|ps1|sh|py|js|mjs|cjs|ts|html?|php|rb|lua)$/i;

// A download link's click: for such a file, asks first and then downloads.
export async function askRunnable(e: MouseEvent<HTMLAnchorElement>, name: string, advice: string) {
  if (!RUNNABLE.test(name)) return;
  e.preventDefault();
  const href = e.currentTarget.href;
  const ok = await ask({
    title: 'Download a script the AI wrote?',
    description: `${name} was written by the AI and can run on your computer. ${advice}: a script can delete files, change settings or send data out.`,
    confirm: 'Download',
  });
  if (ok === null) return;
  const link = document.createElement('a');
  link.href = href;
  link.download = '';
  link.click();
}

// A fence longer than any run of backticks inside, so the file shows as one code block whatever it holds.
const asCode = (path: string, text: string) => {
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  const lang = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? 'text';
  return `${fence}${lang}\n${text}\n${fence}`;
};

// Word, Excel and PDF files the AI wrote are previewed as the Markdown they were built from (its PowerPoint files: as slides).
const WRITTEN = /\.(docx|xlsx|pdf)$/i;

export const fileNote = (file: ProjectFile) =>
  !file.ai ? 'A source of this Trev.' : /\.(docx|xlsx|pptx|pdf)$/i.test(file.path) ? 'Created by the AI. Below is a preview of what it wrote; download the real file.' : 'Created by the AI in a chat of this Trev.';

// Shows a project file in a dialog: Markdown rendered, anything else as highlighted code (PDF and Office files: their text).
export default function FileViewer({ projectId, file, onClose }: { projectId: string; file: ProjectFile; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-3 sm:max-w-4xl">
        <DialogHeader className="pr-8">
          <DialogTitle className="truncate text-base" title={file.path}>
            {file.path}
          </DialogTitle>
          <DialogDescription>{fileNote(file)}</DialogDescription>
        </DialogHeader>
        <FileBody projectId={projectId} file={file} onGone={onClose} />
      </DialogContent>
    </Dialog>
  );
}

// A project file's buttons and content, in the dialog above or in a Trev chat's panel (TrevPanel.tsx).
// onGone: the file stopped being one the AI created (made a source).
export function FileBody({ projectId, file, onGone }: { projectId: string; file: ProjectFile; onGone: () => void }) {
  const image = file.mime.startsWith('image/'); // shown as the picture (as in the chat), not as its text
  const { data, error } = useQuery({
    queryKey: ['project-file', projectId, file.id],
    queryFn: () => api<{ path: string; text: string | null; deck?: { title: string; slides: StudioSlide[] } }>(`/projects/${projectId}/files/${file.id}/text`),
    enabled: !image,
  });
  const md = /\.(md|markdown)$/i.test(file.path) || (file.ai && WRITTEN.test(file.path));
  return (
    <>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <a
              href={`/api/projects/${projectId}/files/${file.id}/download`}
              download
              onClick={(e) => file.ai && askRunnable(e, file.path, 'Read it below before running it')}
            >
              <Download /> Download
            </a>
          </Button>
          {file.ai && (
            <Button
              variant="outline"
              size="sm"
              title="The AI then gets its whole text in every chat, like your other sources"
              onClick={async () => (await fileToSource(projectId, file.id)) && onGone()}
            >
              <FileInput /> Use as a source
            </Button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {image ? (
            <img src={`/api/uploads/${file.id}`} alt={file.path} className="mx-auto max-h-[70vh] max-w-full rounded-lg border object-contain" />
          ) : error ? (
            <p className="text-sm text-muted-foreground">{error.message}</p>
          ) : !data ? (
            <Spinner className="mx-auto size-5 text-muted-foreground" />
          ) : data.deck ? (
            <SlideDeck deck={data.deck} />
          ) : md ? (
            <MarkdownFile text={data.text ?? ''} />
          ) : (
            <Markdown text={asCode(file.path, data.text ?? '')} />
          )}
        </div>
    </>
  );
}
