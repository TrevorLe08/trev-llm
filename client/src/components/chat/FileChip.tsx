import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fileIconUrl } from '@/lib/file-icons.ts';
import ZoomImage from '@/components/chat/ZoomImage.tsx';

// Keep in sync with server/src/routes/uploads.ts (the server re-checks; this only gives instant feedback).
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const TEXT_EXTS = 'txt md markdown csv tsv json jsonl ipynb xml html htm css scss js jsx ts tsx mjs cjs py java kt c h cpp hpp cs go rs rb php swift sh ps1 bat sql yaml yml toml ini cfg conf properties env log tex bib rst srt vtt lua r dart scala vue svelte'.split(' ');
const OFFICE_EXTS = ['docx', 'pptx', 'xlsx']; // the server reads their text
const DOC_EXTS = ['txt', 'md', 'markdown', 'csv', 'tsv']; // plain documents a chat takes; other text (code, config) goes in a project
const TEXT_EXT = new RegExp(`\\.(${TEXT_EXTS.join('|')})$`, 'i');
const OFFICE_EXT = new RegExp(`\\.(${OFFICE_EXTS.join('|')})$`, 'i');
const DOC_EXT = new RegExp(`\\.(${DOC_EXTS.join('|')})$`, 'i');
const MB = 1024 * 1024;
// A chat takes files up to 20 MB (their text goes into the chat); a project or a notebook takes PDFs up to 500 MB, the rest up to 50.
const maxSize = (f: File, chat: boolean) => (chat ? 20 : f.type === 'application/pdf' || /\.pdf$/i.test(f.name) ? 500 : 50) * MB;

// A project takes all of these; a chat only pictures and documents.
export const ACCEPT = [...IMAGE_TYPES, 'application/pdf', 'text/*', ...OFFICE_EXTS.map((e) => `.${e}`), ...TEXT_EXTS.map((e) => `.${e}`)].join(',');
export const CHAT_ACCEPT = [...IMAGE_TYPES, 'application/pdf', ...[...OFFICE_EXTS, ...DOC_EXTS].map((e) => `.${e}`)].join(',');

export function rejectReason(f: File, chat = false): string | null {
  if (f.size > maxSize(f, chat)) return `${f.name} is larger than ${maxSize(f, chat) / MB} MB`;
  if (IMAGE_TYPES.includes(f.type) || f.type === 'application/pdf' || OFFICE_EXT.test(f.name) || DOC_EXT.test(f.name)) return null;
  if (f.type.startsWith('text/') || TEXT_EXT.test(f.name)) return chat ? `${f.name}: code and other text files go in a Trev` : null;
  return /\.(doc|xls|ppt)$/i.test(f.name) ? `${f.name}: old Office format, save it as .docx, .xlsx or .pptx first` : `Unsupported file type: ${f.name}`;
}

// The icon of a file by its type (Material Icon Theme, see lib/file-icons.ts).
export function FileIcon({ name, className }: { name: string; className?: string }) {
  return <img src={fileIconUrl(name)} alt="" draggable={false} className={cn('size-5 shrink-0', className)} />;
}

const ext = (name: string) => /\.([^.]+)$/.exec(name)?.[1]?.toUpperCase() ?? 'FILE';

// Card-style chip for an attachment: thumbnail or type icon, name, extension, optional status/warning, optional action (remove button).
export function FileChip({ name, thumb, busy, status, warn, children }: { name: string; thumb?: string; busy?: boolean; status?: string; warn?: string; children?: ReactNode }) {
  return (
    <div className={cn('relative flex max-w-56 items-center gap-2 rounded-lg border bg-muted/50 p-1.5', children && 'pr-7', busy && 'opacity-60')} title={warn}>
      {thumb ? (
        <ZoomImage src={thumb} alt={name} className="size-9 rounded-md object-cover" />
      ) : (
        <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-background">
          <FileIcon name={name} />
        </div>
      )}
      <div className="min-w-0">
        <div className="truncate text-xs font-medium" title={name}>
          {name}
        </div>
        <div className="flex items-center gap-1 text-[0.625rem] text-muted-foreground">
          {warn && <AlertTriangle className="size-3 shrink-0 text-amber-500" />}
          <span className="truncate">{busy ? 'Uploading…' : status || ext(name)}</span>
        </div>
      </div>
      {children}
    </div>
  );
}
