import { useState } from 'react';
import { Popover } from 'radix-ui';
import { Check, ChevronDown, Copy, FileText, FolderOpen, Info, ListChecks, MessageSquare, Table2, WandSparkles, type LucideIcon } from 'lucide-react';
import type { NotebookView, StudioExtra, StudioOptions, StudioOutput } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { FileIcon } from '@/components/chat/FileChip.tsx';

// One thing Studio makes, as its tile shows it, and what its dialog asks (components/notebooks/Studio.tsx).
// count: the noun for "Number of …" when it can be fewer or more; difficulty: asks how hard; topic: the label of the
// text box and the ideas shown in it before anything is typed; extend: offers Extend mode.
export interface StudioKind {
  kind: string;
  label: string;
  icon: LucideIcon;
  bg: string;
  text: string;
  count?: string;
  most?: number; // the most it can make (server chat/studio.ts: Kind.most)
  difficulty?: boolean;
  extend?: boolean;
  reads?: number; // tokens of sources it reads while a big one has no summaries (server chat/studio.ts: Kind.room)
  extras?: boolean; // offers parts made in the same call (the study guide)
  hidden?: boolean; // no tile: now a part of the study guide, kept for what was made before
  topic: { label: string; hints: string[] };
}

// The language names go to the model as they are ("Write in Vietnamese").
const LANGUAGES = [
  ['auto', 'Same as the sources'],
  ['Vietnamese', 'Tiếng Việt'],
  ['English', 'English'],
  ['Chinese', '中文'],
  ['Japanese', '日本語'],
  ['Korean', '한국어'],
  ['French', 'Français'],
  ['German', 'Deutsch'],
  ['Spanish', 'Español'],
] as const;
const languageName = (v?: string) => LANGUAGES.find(([k]) => k === v)?.[1] ?? v;
const COUNTS = { fewer: 'Fewer', standard: 'Standard', more: 'More' } as const;
const LEVELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;
const THINKING = { none: 'Off', low: 'Low', medium: 'Medium', high: 'High' } as const;
// a study guide's parts, with the icons and colours they had as tiles of their own (Studio.tsx)
const EXTRAS: Record<StudioExtra, { label: string; icon: LucideIcon; text: string }> = {
  summary: { label: 'Summary', icon: FileText, text: 'text-emerald-500' },
  keypoints: { label: 'Key points', icon: ListChecks, text: 'text-amber-500' },
  faq: { label: 'FAQ', icon: MessageSquare, text: 'text-teal-500' },
  table: { label: 'Data table', icon: Table2, text: 'text-orange-500' },
};
const READS = 12_000; // tokens of sources Studio sends at most (server chat/studio.ts: STUDIO_ROOM)
const BIG = 8000; // tokens: a source above this gets summaries (the server's MIN_SOURCE)

// A row of choices joined into one pill; the chosen one has a tick.
function Choice<T extends string>({ value, options, onChange, label, def }: { value: T; options: Record<T, string>; onChange: (v: T) => void; label: string; def: T }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex w-fit overflow-hidden rounded-full border">
      {(Object.keys(options) as T[]).map((k, i) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          onClick={() => onChange(k)}
          className={cn('flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-sm hover:bg-accent', i > 0 && 'border-l', value === k && 'bg-accent font-medium')}
        >
          {value === k && <Check className="size-4" />}
          {options[k]}
          {k === def ? ' (default)' : ''}
        </button>
      ))}
    </div>
  );
}

// The sources to make it from: the ticked ones at first; any of the notebook's can be added or left out here.
function SourcePicker({ sources, picked, onChange }: { sources: NotebookView['sources']; picked: string[]; onChange: (ids: string[]) => void }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="outline" className="rounded-full">
          {picked.length} source{picked.length === 1 ? '' : 's'} <ChevronDown />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className="z-50 max-h-72 w-72 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
          <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent">
            <span className="flex-1">Select all</span>
            <Checkbox checked={picked.length === sources.length} onCheckedChange={(v) => onChange(v === true ? sources.map((s) => s.id) : [])} aria-label="Select all sources" />
          </label>
          {sources.map((s) => (
            <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent">
              <FileIcon name={s.note ? 'note.md' : s.name} className="size-4" />
              <span className="min-w-0 flex-1 truncate" title={s.name}>
                {s.name}
              </span>
              <Checkbox checked={picked.includes(s.id)} onCheckedChange={(v) => onChange(v === true ? [...picked, s.id] : picked.filter((id) => id !== s.id))} aria-label={`Use ${s.name}`} />
            </label>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

// What to make it from and how, then Create. Only the questions this kind has are asked. onCreate resolves true when
// it started (the dialog then closes).
export function CreateDialog({ k, sources, onCreate, onClose }: { k: StudioKind; sources: NotebookView['sources']; onCreate: (o: StudioOptions) => Promise<boolean>; onClose: () => void }) {
  const [count, setCount] = useState<keyof typeof COUNTS>('standard');
  const [difficulty, setDifficulty] = useState<keyof typeof LEVELS>('medium');
  const [language, setLanguage] = useState('auto');
  const [thinking, setThinking] = useState<keyof typeof THINKING>('low');
  const [extend, setExtend] = useState(false);
  const [extras, setExtras] = useState<StudioExtra[]>([]);
  const [topic, setTopic] = useState('');
  const [picked, setPicked] = useState(() => sources.filter((s) => s.selected).map((s) => s.id));
  const [busy, setBusy] = useState(false);
  const chosen = sources.filter((s) => picked.includes(s.id));
  const tokens = chosen.reduce((n, s) => n + s.tokens, 0);
  const reads = k.reads && chosen.some((s) => s.tokens > BIG && (s.summary?.status !== 'done' || s.summary.stale)) ? k.reads : READS;

  const create = async () => {
    setBusy(true);
    const o: StudioOptions = { sources: picked };
    if (k.count) o.count = count;
    if (k.difficulty) o.difficulty = difficulty;
    if (language !== 'auto') o.language = language;
    if (thinking !== 'low') o.thinking = thinking;
    if (extend) o.extend = true;
    if (extras.length) o.extras = extras;
    if (topic.trim()) o.topic = topic.trim();
    if (await onCreate(o)) onClose();
    else setBusy(false);
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="gap-5 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className={cn('flex size-7 items-center justify-center rounded-lg', k.bg, k.text)}>
              <k.icon className="size-4" />
            </span>
            {k.label}
          </DialogTitle>
        </DialogHeader>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {k.count && (
            <div className="space-y-2">
              <p className="text-sm font-medium">
                Number of {k.count}
                {k.most && <span className="font-normal text-muted-foreground"> (at most {k.most}, also when you ask for a number below)</span>}
              </p>
              <Choice label={`Number of ${k.count}`} value={count} options={COUNTS} onChange={setCount} def="standard" />
            </div>
          )}
          {k.difficulty && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Difficulty</p>
              <Choice label="Difficulty" value={difficulty} options={LEVELS} onChange={setDifficulty} def="medium" />
            </div>
          )}
          <div className="space-y-2">
            <p className="text-sm font-medium">Language</p>
            <Select value={language} onValueChange={setLanguage}>
              <SelectTrigger className="w-56" aria-label="Language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LANGUAGES.map(([v, label]) => (
                  <SelectItem key={v} value={v}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {k.extend && (
            <div className="space-y-2 sm:col-span-2">
              <label className="flex w-fit cursor-pointer items-center gap-2 text-sm font-medium">
                {/* new problems take working out: Thinking follows, and can still be changed below */}
                <Switch checked={extend} onCheckedChange={(v) => (setExtend(v), setThinking(v ? 'medium' : 'low'))} />
                Extend mode
              </label>
              <p className="text-xs text-muted-foreground">New problems developed from the sources and linking them, answered from the sources, leaving out side parts like an appendix. Costs more tokens than a plain quiz.</p>
            </div>
          )}
          {k.extras && (
            <div className="space-y-2 sm:col-span-2">
              <p className="text-sm font-medium">Also add</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(EXTRAS) as StudioExtra[]).map((e) => {
                  const { label, icon: Icon, text } = EXTRAS[e];
                  return (
                    <label key={e} className={cn('flex cursor-pointer items-center gap-2 rounded-full border py-1.5 pr-3.5 pl-2.5 text-sm transition-colors hover:bg-accent', extras.includes(e) && 'border-primary/60 bg-accent')}>
                      <Checkbox checked={extras.includes(e)} onCheckedChange={(v) => setExtras(v === true ? [...extras, e] : extras.filter((x) => x !== e))} />
                      <Icon className={cn('size-4', text)} />
                      {label}
                    </label>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">Made in the same call, so the sources are read once: each part adds about 2k tokens of writing instead of another ~16k-token item. Shown as tabs in the guide.</p>
            </div>
          )}
          <div className="space-y-2 sm:col-span-2">
            <p className="text-sm font-medium">Thinking</p>
            <Choice label="Thinking" value={thinking} options={THINKING} onChange={setThinking} def="low" />
            <p className="text-xs text-muted-foreground">
              How long a reasoning model may think first. Low is enough for most; Medium or High checks hard questions and answers more carefully but can cost several times the
              tokens. Models on this computer (llama.cpp) only switch it off.
            </p>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Sources</p>
            <SourcePicker sources={sources} picked={picked} onChange={setPicked} />
          </div>
        </div>
        <div className="space-y-2">
          <label htmlFor="studio-topic" className="text-sm font-medium">
            {k.topic.label}
          </label>
          <textarea
            id="studio-topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            maxLength={2000}
            rows={5}
            placeholder={['Things to try', ...k.topic.hints.map((h) => `   • ${h}`)].join('\n')}
            className="w-full resize-none rounded-lg border bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
        </div>
        <DialogFooter className="items-center border-t pt-4 sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {!picked.length
              ? 'Pick at least one source.'
              : tokens <= reads
                ? `Reads all of them, ~${fmtTokens(tokens)} tokens`
                : `~${fmtTokens(tokens)} tokens of sources: reads about ${fmtTokens(reads)} of them, ${topic.trim() ? 'the passages most about what you typed' : 'passages spread over each'}`}
          </p>
          <Button onClick={() => void create()} disabled={busy || !picked.length}>
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// What an output was made from: the request as typed (and the choices), and the sources it read.
export function PromptDialog({ o, k, onClose }: { o: StudioOutput; k: StudioKind; onClose: () => void }) {
  const { options } = o;
  const [copied, setCopied] = useState(false);
  const choices = [k.count && options.count && `${COUNTS[options.count]} ${k.count}`, k.difficulty && options.difficulty && LEVELS[options.difficulty], options.language && `In ${languageName(options.language)}`, options.thinking && `Thinking: ${THINKING[options.thinking]}`, options.extend && 'Extend mode', ...(options.extras ?? []).map((e) => `+ ${EXTRAS[e].label}`)].filter(
    (c): c is string => !!c,
  );
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-5 sm:max-w-2xl" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Info className="size-5" /> Prompt and sources
          </DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto">
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium">
              <WandSparkles className="size-4" /> Prompt
              {options.topic && (
                <Button variant="ghost" size="icon-xs" className="ml-auto" aria-label="Copy the prompt" title="Copy the prompt" onClick={() => void navigator.clipboard.writeText(options.topic!).then(() => setCopied(true))}>
                  {copied ? <Check /> : <Copy />}
                </Button>
              )}
            </div>
            <p className={cn('text-sm whitespace-pre-wrap', !options.topic && 'text-muted-foreground')}>{options.topic || `${k.label} with the default request: nothing was typed.`}</p>
            {choices.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {choices.map((c) => (
                  <span key={c} className="rounded-full bg-muted px-2.5 py-0.5 text-xs">
                    {c}
                  </span>
                ))}
              </div>
            )}
          </section>
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium">
              <FolderOpen className="size-4" /> Sources
            </div>
            {o.sources.length ? (
              <div className="flex flex-wrap gap-2">
                {o.sources.map((s) => (
                  <span
                    key={s.id}
                    className="flex max-w-60 items-center gap-1.5 rounded-full border px-3 py-1 text-sm"
                    title={s.part === 'all' ? s.name : `${s.name}: ${s.part === 'part' ? 'only excerpts were read' : 'not read (too long for the model)'}`}
                  >
                    <FileIcon name={s.name} className="size-4" />
                    <span className={cn('truncate', s.part === 'none' && 'text-muted-foreground line-through')}>{s.name}</span>
                    {s.part === 'part' && <span className="text-xs text-amber-600 dark:text-amber-400">part</span>}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{o.status === 'running' ? 'Not known yet: still starting.' : 'None.'}</p>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
