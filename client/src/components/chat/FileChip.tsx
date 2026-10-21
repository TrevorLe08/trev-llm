import type { ReactNode } from 'react';
import { File, FileCode, FileImage, FileJson, FileSpreadsheet, FileText, Presentation, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import ZoomImage from '@/components/chat/ZoomImage.tsx';

// Keep in sync with server/src/routes/uploads.ts (the server re-checks; this only gives instant feedback).
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const TEXT_EXTS = 'txt md markdown csv tsv json jsonl ipynb xml html htm css scss js jsx ts tsx mjs cjs py java kt c h cpp hpp cs go rs rb php swift sh ps1 bat sql yaml yml toml ini cfg conf properties env log tex bib rst srt vtt lua r dart scala vue svelte'.split(' ');
const OFFICE_EXTS = ['docx', 'pptx', 'xlsx']; // the server reads their text
const DOC_EXTS = ['txt', 'md', 'markdown', 'csv', 'tsv']; // plain documents a chat takes; other text (code, config) goes in a project
const TEXT_EXT = new RegExp(`\\.(${TEXT_EXTS.join('|')})$`, 'i');
const OFFICE_EXT = new RegExp(`\\.(${OFFICE_EXTS.join('|')})$`, 'i');
const DOC_EXT = new RegExp(`\\.(${DOC_EXTS.join('|')})$`, 'i');
const MAX_SIZE = 20 * 1024 * 1024;

// A project takes all of these; a chat only pictures and documents.
export const ACCEPT = [...IMAGE_TYPES, 'application/pdf', 'text/*', ...OFFICE_EXTS.map((e) => `.${e}`), ...TEXT_EXTS.map((e) => `.${e}`)].join(',');
export const CHAT_ACCEPT = [...IMAGE_TYPES, 'application/pdf', ...[...OFFICE_EXTS, ...DOC_EXTS].map((e) => `.${e}`)].join(',');

export function rejectReason(f: File, chat = false): string | null {
  if (f.size > MAX_SIZE) return `${f.name} is larger than 20 MB`;
  if (IMAGE_TYPES.includes(f.type) || f.type === 'application/pdf' || OFFICE_EXT.test(f.name) || DOC_EXT.test(f.name)) return null;
  if (f.type.startsWith('text/') || TEXT_EXT.test(f.name)) return chat ? `${f.name}: code and other text files go in a project` : null;
  return /\.(doc|xls|ppt)$/i.test(f.name) ? `${f.name}: old Office format, save it as .docx, .xlsx or .pptx first` : `Unsupported file type: ${f.name}`;
}

const KINDS: [RegExp, LucideIcon, string][] = [
  [/\.(png|jpe?g|webp|gif)$/i, FileImage, 'text-violet-500'],
  [/\.pdf$/i, FileText, 'text-red-500'],
  [/\.(csv|tsv|xlsx)$/i, FileSpreadsheet, 'text-emerald-500'],
  [/\.pptx$/i, Presentation, 'text-orange-500'],
  [/\.docx$/i, FileText, 'text-blue-500'],
  [/\.(json|jsonl|ya?ml|toml|ini|env|xml)$/i, FileJson, 'text-amber-500'],
  [/\.(md|markdown|txt|log)$/i, FileText, 'text-sky-500'],
  [/\.(jsx?|tsx?|mjs|cjs|py|java|kt|c|h|cpp|hpp|cs|go|rs|rb|php|swift|sh|ps1|bat|sql|html?|s?css|vue|svelte)$/i, FileCode, 'text-blue-500'],
];

export function FileIcon({ name, className }: { name: string; className?: string }) {
  const [, Icon, color] = KINDS.find(([re]) => re.test(name)) ?? [null, File, 'text-muted-foreground'];
  return <Icon className={cn('size-5 shrink-0', color, className)} aria-hidden />;
}

const ext = (name: string) => /\.([^.]+)$/.exec(name)?.[1]?.toUpperCase() ?? 'FILE';

// Card-style chip for an attachment: thumbnail or type icon, name, extension, optional action (remove button).
export function FileChip({ name, thumb, busy, children }: { name: string; thumb?: string; busy?: boolean; children?: ReactNode }) {
  return (
    <div className={cn('relative flex max-w-56 items-center gap-2 rounded-lg border bg-muted/50 p-1.5', children && 'pr-7', busy && 'opacity-60')}>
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
        <div className="text-[10px] text-muted-foreground">{busy ? 'Uploading…' : ext(name)}</div>
      </div>
      {children}
    </div>
  );
}
