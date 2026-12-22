import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Popover } from 'radix-ui';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Copy, FileText, FolderOpen, Info, ListChecks, MessageSquare, Sparkles, Table2, WandSparkles, type LucideIcon } from 'lucide-react';
import type { NotebookView, PosterAspect, PosterStyle, StudioExtra, StudioOptions, StudioOutput } from '@/types.ts';
import { fmtUsd } from '@/lib/cost.ts';
import { posterStyle, STYLES as POSTERS } from '@/lib/infographic.ts';
import { modelLabel } from '@/lib/model-name.ts';
import { estimateStudioRun } from '@/lib/studio-estimate.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';
import { FileIcon } from '@/components/chat/FileChip.tsx';
import { voiceLabel, voiceQuery, voicesQuery } from '@/components/models/VoicePanel.tsx';
import { imageQuery } from '@/components/models/ImagePanel.tsx';
import { LOOKS, lookName, type Look } from '@/components/notebooks/HtmlSlide.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { AUTO, usePrices, useSelectedModel } from '@/state/models.ts';
import { useDestination } from '@/state/privacy.ts';
import { useStore } from '@/state/store.ts';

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
  types?: boolean; // a quiz: asks the kinds of question (QUESTION_TYPES)
  reads?: number; // tokens of sources it reads while a big one has no summaries (server chat/studio.ts: Kind.room)
  extras?: boolean; // offers parts made in the same call (the study guide)
  hidden?: boolean; // no tile: now a part of the study guide, kept for what was made before
  podcast?: boolean; // asks the style, the speakers, the length in minutes and the voices
  narrator?: boolean; // a video: asks the voice that reads it
  length?: boolean; // a video: asks its length in minutes (VIDEO_LENGTHS), not a number of slides
  detail?: boolean; // an infographic: asks how much it holds (DETAIL), not a number of points
  topic: { label: string; hints: string[] };
}

// The language names go to the model as they are ("Write in Vietnamese").
export const LANGUAGES = [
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
// a podcast's length (server chat/studio.ts KINDS.podcast counts: words for it, as its voices read)
const LENGTHS = { fewer: 'Short, ~3 min', standard: 'Medium, ~6 min', more: 'Long, ~11 min' } as const;
// a video's length (server chat/studio.ts KINDS.video counts: slides and words of narration for it)
const VIDEO_LENGTHS = { brief: 'Brief, ~1 min', fewer: 'Short, ~3–4 min', standard: 'Standard, ~5 min', more: 'Long, ~8–9 min' } as const;
// an infographic's detail (server chat/studio.ts KINDS.infographic askFor)
const DETAIL = { fewer: 'Concise', standard: 'Standard', more: 'Detailed' } as const;
const ASPECT_LABELS: Record<PosterAspect, string> = { portrait: 'Portrait', landscape: 'Landscape (16:9)', square: 'Square (1:1)' };
// a podcast's formats (server chat/studio.ts PODCAST_FORMATS): how many may speak, the first being the default
const FORMATS = {
  talk: { label: 'Deep Dive', text: 'A lively conversation between hosts, unpacking and connecting the topics in your sources', speakers: [2, 4] },
  brief: { label: 'Brief', text: 'A bite-sized overview by one host, to grasp the core ideas quickly', speakers: [1, 1] },
  critique: { label: 'Critique', text: 'An expert review of your sources, with constructive feedback to improve them', speakers: [2, 3] },
  debate: { label: 'Debate', text: 'A thoughtful debate, hosts arguing different sides of what your sources raise', speakers: [2, 4] },
  talkshow: { label: 'Talk Show', text: 'An energetic show about the topic, with banter and surprising facts', speakers: [2, 4] },
  lesson: { label: 'Lesson', text: 'One or two teachers teach it step by step, with questions for you', speakers: [1, 2] },
} as const;
type Format = keyof typeof FORMATS;
const speakerOptions = (f: Format) => {
  const [min, max] = FORMATS[f].speakers;
  const noun = (n: number) => (f === 'lesson' ? (n > 1 ? 'teachers' : 'teacher') : n > 1 ? 'people' : 'person');
  return Object.fromEntries(Array.from({ length: max - min + 1 }, (_, i) => [String(min + i), `${min + i} ${noun(min + i)}`]));
};
const PICTURES = { default: 'Default', more: 'More' } as const;
// a slide deck's format (server chat/studio.ts FORMAT_ASK); standard: none asked
const DECK_FORMATS = { standard: 'Standard', presenter: 'Presenter', detailed: 'Detailed' } as const;
const AUTO_VOICE = '\u0000auto';
const LEVELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;
const THINKING = { none: 'Off', low: 'Low', medium: 'Medium', high: 'High' } as const;
// a study guide's parts, with the icons and colours they had as tiles of their own (Studio.tsx)
const EXTRAS: Record<StudioExtra, { label: string; icon: LucideIcon; text: string }> = {
  summary: { label: 'Summary', icon: FileText, text: 'text-emerald-500' },
  keypoints: { label: 'Key points', icon: ListChecks, text: 'text-amber-500' },
  faq: { label: 'FAQ', icon: MessageSquare, text: 'text-teal-500' },
  table: { label: 'Data table', icon: Table2, text: 'text-orange-500' },
};
// a quiz's kinds of question (server chat/studio.ts TYPE_ASK); none asked = single, as quizzes were before
type QuestionType = NonNullable<StudioOptions['questionTypes']>[number];
const QUESTION_TYPES: Record<QuestionType, string> = { single: 'Single answer', multi: 'Multiple answers', cloze: 'Fill in with pieces', match: 'Match pairs' };
const DEFAULT_TYPES: QuestionType[] = ['single', 'multi'];

// A row of choices joined into one pill; the chosen one has a tick.
function Choice<T extends string>({ value, options, onChange, label, def }: { value: T; options: Record<T, string>; onChange: (v: T) => void; label: string; def: T }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex w-fit max-w-full overflow-x-auto rounded-full border">
      {(Object.keys(options) as T[]).map((k, i) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          onClick={() => onChange(k)}
          className={cn('flex shrink-0 cursor-pointer items-center gap-1.5 px-3 py-1.5 text-sm whitespace-nowrap hover:bg-accent', i > 0 && 'border-l', value === k && 'bg-accent font-medium')}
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
export function SourcePicker({ sources, picked, onChange }: { sources: NotebookView['sources']; picked: string[]; onChange: (ids: string[]) => void }) {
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
// topic: what the box starts with (a research report's suggestion)
export function CreateDialog({ k, sources, topic: start = '', onCreate, onClose }: { k: StudioKind; sources: NotebookView['sources']; topic?: string; onCreate: (o: StudioOptions) => Promise<boolean>; onClose: () => void }) {
  const [count, setCount] = useState<keyof typeof VIDEO_LENGTHS>('standard');
  const three = count === 'brief' ? 'standard' : count; // brief is a video's only
  const [difficulty, setDifficulty] = useState<keyof typeof LEVELS>('medium');
  const [language, setLanguage] = useState('auto');
  const [thinking, setThinking] = useState<keyof typeof THINKING>('low');
  const [extend, setExtend] = useState(false);
  const [types, setTypes] = useState(DEFAULT_TYPES);
  const [extras, setExtras] = useState<StudioExtra[]>([]);
  const [topic, setTopic] = useState(start);
  const [picked, setPicked] = useState(() => sources.filter((s) => s.selected).map((s) => s.id));
  const [busy, setBusy] = useState(false);
  const [style, setStyle] = useState<Format>('talk');
  const [look, setLook] = useState<'auto' | Look>('auto');
  const [poster, setPoster] = useState<'auto' | PosterStyle>('auto');
  const [aspect, setAspect] = useState<PosterAspect>('portrait');
  const [pictures, setPictures] = useState<keyof typeof PICTURES>('default');
  const [review, setReview] = useState(false);
  const [format, setFormat] = useState<keyof typeof DECK_FORMATS>('standard');
  const deck = k.kind === 'slides' || k.kind === 'video';
  const { data: image } = useQuery({ ...imageQuery, enabled: deck });
  const [speakers, setSpeakers] = useState(2);
  const [voices, setVoices] = useState<string[]>([]);
  const { data: voice } = useQuery({ ...voiceQuery, enabled: !!(k.podcast || k.narrator) });
  const { data: voiceList = [] } = useQuery({ ...voicesQuery(voice?.choice?.model ?? ''), enabled: !!(k.podcast || k.narrator) && !!voice?.choice });
  const model = useStore((s) => s.model);
  const { provider } = useDestination();
  const modelInfo = useSelectedModel();
  const prices = usePrices();
  const chosen = sources.filter((s) => picked.includes(s.id));
  const hasVisualSources = chosen.some((s) => s.mime === 'application/pdf' || s.mime.startsWith('image/') || /\.(docx|pptx)$/i.test(s.name));
  const est = estimateStudioRun({
    sources: chosen,
    overview: !!k.reads,
    topic,
    thinking,
    provider,
    model,
    modelInfo,
    prices,
  });
  const tierLabel = provider?.category === 'paid' ? 'Paid' : provider?.location === 'local' ? 'Local' : 'Cloud';
  const modelText = !model ? 'No model' : model === AUTO ? 'Auto' : modelLabel(model, modelInfo?.name);

  const create = async () => {
    setBusy(true);
    const o: StudioOptions = { sources: picked };
    if (k.length) o.count = count;
    else if (k.count || k.podcast || k.detail) o.count = three;
    if (k.kind === 'infographic' && poster !== 'auto') o.poster = poster;
    if (k.kind === 'infographic' && aspect !== 'portrait') o.aspect = aspect;
    if (deck) {
      if (look !== 'auto') o.look = look;
      if (pictures !== 'default') o.pictures = pictures;
      if (review) o.review = true;
      if (k.kind === 'slides' && format !== 'standard') o.deckFormat = format;
    }
    if (k.podcast) {
      o.style = style;
      o.speakers = speakers;
      const chosen = voices.slice(0, speakers);
      if (chosen.some(Boolean)) o.voices = Array.from({ length: speakers }, (_, i) => chosen[i] ?? ''); // '': the default voice
    }
    if (k.narrator && voices[0]) o.voices = [voices[0]];
    if (k.difficulty) o.difficulty = difficulty;
    if (language !== 'auto') o.language = language;
    if (thinking !== 'low') o.thinking = thinking;
    if (extend) o.extend = true;
    if (k.types) o.questionTypes = types;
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
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="studio-topic" className="text-sm font-medium">
              {k.topic.label} <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <SourcePicker sources={sources} picked={picked} onChange={setPicked} />
          </div>
          <textarea
            id="studio-topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            maxLength={2000}
            rows={4}
            placeholder={['Things to try', ...k.topic.hints.map((h) => `   • ${h}`)].join('\n')}
            className="w-full resize-none rounded-lg border bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
        </div>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {k.podcast && (
            <>
              <div className="space-y-2 sm:col-span-2">
                <p className="text-sm font-medium">Format</p>
                <div role="radiogroup" aria-label="Format" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(Object.keys(FORMATS) as Format[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={style === f}
                      onClick={() => (setStyle(f), setSpeakers(FORMATS[f].speakers[0]))}
                      className={cn('rounded-xl border p-3 text-left transition-colors hover:bg-accent', style === f && 'border-primary bg-primary/10')}
                    >
                      <span className="flex items-center justify-between gap-2 text-sm font-medium">
                        {FORMATS[f].label}
                        {style === f && <Check className="size-4 text-primary" />}
                      </span>
                      <span className="mt-1 block text-xs leading-snug text-muted-foreground">{FORMATS[f].text}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <p className="text-sm font-medium">Length</p>
                <Choice label="Length" value={three} options={LENGTHS} onChange={setCount} def="standard" />
              </div>
            </>
          )}
          {k.kind === 'infographic' && (
            <>
              <div className="space-y-2 sm:col-span-2">
                <p className="text-sm font-medium">Poster style</p>
                <div role="radiogroup" aria-label="Poster style" className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pt-1 pb-2">
                  {(['auto', ...(Object.keys(POSTERS) as PosterStyle[])] as const).map((p) => {
                    const v = POSTERS[p === 'auto' ? 'fresh' : p];
                    const c = v.colors;
                    return (
                      <button
                        key={p}
                        type="button"
                        role="radio"
                        aria-checked={poster === p}
                        onClick={() => setPoster(p)}
                        title={p === 'auto' ? 'The AI picks the style that fits the subject' : v.hint}
                        className={cn('w-40 shrink-0 snap-start overflow-hidden rounded-xl border text-left transition-colors hover:border-primary/60', poster === p && 'border-primary ring-2 ring-primary/40')}
                      >
                        {/* a tiny poster in that style: its title and four panels, as that style draws them */}
                        <span
                          className="grid aspect-video grid-cols-2 content-start gap-1 p-2"
                          style={{ backgroundColor: c.bg, backgroundImage: v.chrome === 'insights' && p !== 'auto' ? `linear-gradient(${c.line} 1px, transparent 1px), linear-gradient(90deg, ${c.line} 1px, transparent 1px)` : undefined, backgroundSize: '8px 8px' }}
                        >
                          {p === 'auto' ? (
                            <Sparkles className="col-span-2 mx-auto mt-3 size-5 text-primary" />
                          ) : (
                            <>
                              <span className={cn('col-span-2 h-1.5 rounded-full', v.chrome === 'report' ? 'w-3/4' : 'w-2/3 justify-self-center')} style={{ background: c.ink }} />
                              {v.palette.slice(0, 4).map((col, i) => (
                                <span key={i} className="flex h-4 items-end gap-0.5 rounded-sm p-0.5" style={v.chrome === 'insights' ? { borderTop: `1px solid ${c.ink}` } : { background: c.panel, outline: `1px solid ${c.line}` }}>
                                  <span className="w-1 rounded-sm" style={{ height: `${40 + i * 15}%`, background: col }} />
                                  <span className="w-1 rounded-sm" style={{ height: `${90 - i * 15}%`, background: v.palette[(i + 1) % v.palette.length] }} />
                                </span>
                              ))}
                            </>
                          )}
                        </span>
                        <span className="flex items-center gap-1 px-2.5 py-2 text-sm font-medium">
                          {poster === p && <Check className="size-3.5 text-primary" />}
                          {p === 'auto' ? 'Auto' : v.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <p className="text-sm font-medium">Aspect ratio</p>
                <Choice label="Aspect ratio" value={aspect} options={ASPECT_LABELS} onChange={setAspect} def="portrait" />
              </div>
            </>
          )}
          {deck && (
              <div className="space-y-2 sm:col-span-2">
                <p className="text-sm font-medium">Visual style</p>
                <div role="radiogroup" aria-label="Visual style" className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pt-1 pb-2">
                  {(['auto', ...(Object.keys(LOOKS) as Look[])] as const).map((l) => {
                    const v = l === 'auto' ? null : LOOKS[l];
                    return (
                      <button
                        key={l}
                        type="button"
                        role="radio"
                        aria-checked={look === l}
                        onClick={() => setLook(l)}
                        title={v ? v.hint : 'The AI picks the style that fits the subject'}
                        className={cn('w-40 shrink-0 snap-start overflow-hidden rounded-xl border text-left transition-colors hover:border-primary/60', look === l && 'border-primary ring-2 ring-primary/40')}
                      >
                        {/* a tiny slide in that look */}
                        <span data-look={l === 'auto' ? 'fresh' : l} className="ds block" style={{ aspectRatio: '16 / 9' }}>
                          <span className="s" style={{ fontSize: '9cqw', padding: '.5em .6em', justifyContent: 'center', gap: '.25em' }}>
                            <span className="paper" />
                            {l === 'auto' ? (
                              <Sparkles className="mx-auto size-5 text-primary" />
                            ) : (
                              <>
                                <span className="title" style={{ fontSize: '1.4em' }}>
                                  Aa
                                </span>
                                <span className="under" style={{ marginTop: 0 }} />
                                <span className="card" style={{ height: '1em', width: '4.5em' }} />
                              </>
                            )}
                          </span>
                        </span>
                        <span className="flex items-center gap-1 px-2.5 py-2 text-sm font-medium">
                          {look === l && <Check className="size-3.5 text-primary" />}
                          {v ? v.label : 'Auto'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
          )}
          {k.count && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Number of {k.count}</p>
              <Choice label={`Number of ${k.count}`} value={three} options={COUNTS} onChange={setCount} def="standard" />
              {k.most && <p className="text-xs text-muted-foreground">At most {k.most}, also when you ask for a number below.</p>}
            </div>
          )}
          {k.length && (
            <div className="space-y-2 sm:col-span-2">
              <p className="text-sm font-medium">Length</p>
              <Choice label="Length" value={count} options={VIDEO_LENGTHS} onChange={setCount} def="standard" />
            </div>
          )}
          {k.detail && (
            <div className="space-y-2 sm:col-span-2">
              <p className="text-sm font-medium">Detail level</p>
              <Choice label="Detail level" value={three} options={DETAIL} onChange={setCount} def="standard" />
              <p className="text-xs text-muted-foreground">{three === 'fewer' ? 'A few short points, read at a glance.' : three === 'more' ? 'More panels, steps and comparisons, to study from.' : 'The main ideas with a few panels around them.'}</p>
            </div>
          )}
          {k.types && (
            <div className="space-y-2 sm:col-span-2">
              <p className="text-sm font-medium">Question types</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(QUESTION_TYPES) as QuestionType[]).map((t) => (
                  <label key={t} className={cn('flex cursor-pointer items-center gap-2 rounded-full border py-1.5 pr-3.5 pl-2.5 text-sm transition-colors hover:bg-accent', types.includes(t) && 'border-primary/60 bg-accent')}>
                    {/* the last one ticked stays: a quiz needs a kind of question */}
                    <Checkbox checked={types.includes(t)} disabled={types.length === 1 && types[0] === t} onCheckedChange={(v) => setTypes(v === true ? (Object.keys(QUESTION_TYPES) as QuestionType[]).filter((x) => x === t || types.includes(x)) : types.filter((x) => x !== t))} />
                    {QUESTION_TYPES[t]}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Mixed about evenly. Fill in with pieces: a sentence with 2 to 4 blanks and the pieces to put in them, two of which fit nowhere.</p>
            </div>
          )}
          {k.difficulty && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Difficulty</p>
              <Choice label="Difficulty" value={difficulty} options={LEVELS} onChange={setDifficulty} def="medium" />
            </div>
          )}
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
        </div>
        <MoreOptions summary={[LANGUAGES.find(([v]) => v === language)?.[1], `Thinking: ${THINKING[thinking]}`].join(' · ')}>
          {k.podcast && (
            <>
              {FORMATS[style].speakers[0] !== FORMATS[style].speakers[1] && (
                <div className="space-y-2 sm:col-span-2">
                  <p className="text-sm font-medium">{style === 'lesson' ? 'Teachers' : 'People'}</p>
                  <Choice label={style === 'lesson' ? 'Teachers' : 'People'} value={String(speakers)} options={speakerOptions(style)} onChange={(v) => setSpeakers(Number(v))} def={String(FORMATS[style].speakers[0])} />
                </div>
              )}
              <div className="space-y-2 sm:col-span-2">
                <p className="text-sm font-medium">Voices</p>
                {voice?.choice ? (
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: speakers }, (_, i) => (
                      <Select key={i} value={voices[i] || AUTO_VOICE} onValueChange={(v) => setVoices(Object.assign([...voices], { [i]: v === AUTO_VOICE ? '' : v }))}>
                        <SelectTrigger className="w-52" aria-label={`Voice of speaker ${i + 1}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={AUTO_VOICE}>Speaker {i + 1}: automatic</SelectItem>
                          {voiceList.map((v) => (
                            <SelectItem key={v.id} value={v.id}>
                              Speaker {i + 1}: {voiceLabel(v)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-amber-600">No voice model yet: the script is written, and read aloud once you pick one on Models, Voice tab (then Record again).</p>
                )}
                <p className="text-xs text-muted-foreground">Automatic takes turns female and male, in the podcast&apos;s language. Read with {voice?.choice?.model ?? 'the Voice tab\'s model'}.</p>
              </div>
            </>
          )}
          {deck && (
            <>
              {k.kind === 'slides' && (
                <div className="space-y-2 sm:col-span-2">
                  <p className="text-sm font-medium">Format</p>
                  <Choice label="Format" value={format} options={DECK_FORMATS} onChange={setFormat} def="standard" />
                  <p className="text-xs text-muted-foreground">{format === 'presenter' ? 'Few words on the slides, the explanation in the speaker notes: for a talk.' : format === 'detailed' ? 'Full sentences on the slides, to read on your own or send to others.' : 'Short points on the slides, more in the speaker notes.'}</p>
                </div>
              )}
              <div className="space-y-2 sm:col-span-2">
                <p className="text-sm font-medium">Pictures</p>
                <Choice label="Pictures" value={pictures} options={PICTURES} onChange={setPictures} def="default" />
                <p className="text-xs text-muted-foreground">
                  {image?.choice
                    ? `${hasVisualSources ? 'Embeds source figures/PDF diagrams and draws' : 'Drawn by'} ${image.choice.model}: up to 6 slides by default, up to 12 with More (AI illustrations may cost money).`
                    : hasVisualSources
                      ? 'No image model picked: slides will still embed real figures and PDF diagrams from your sources. Pick an image model on Roles → Image to also draw custom illustrations.'
                      : 'No image model yet: the slides come without pictures. Pick one on Models, Image tab.'}
                </p>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <label className="flex w-fit cursor-pointer items-center gap-2 text-sm font-medium">
                  <Switch checked={review} onCheckedChange={setReview} />
                  Review the slides first
                </label>
                <p className="text-xs text-muted-foreground">
                  Stops once the slides are written, so you can read and change them{k.kind === 'video' ? ', narration included,' : ''} before {k.kind === 'video' ? 'the pictures and the voice are made' : 'the pictures are drawn'}: a wrong outline costs nothing more.
                </p>
              </div>
            </>
          )}
          {k.narrator && (
            <div className="space-y-2 sm:col-span-2">
              <p className="text-sm font-medium">Narrator</p>
              {voice?.choice ? (
                <Select value={voices[0] || AUTO_VOICE} onValueChange={(v) => setVoices([v === AUTO_VOICE ? '' : v])}>
                  <SelectTrigger className="w-64" aria-label="Narrator voice">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AUTO_VOICE}>Automatic</SelectItem>
                    {voiceList.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {voiceLabel(v)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-xs text-amber-600">No voice model yet: the slides are made, and read aloud once you pick one on Models, Voice tab (then Record again).</p>
              )}
              <p className="text-xs text-muted-foreground">Each slide shows while its notes are read aloud; Automatic picks a voice in the video&apos;s language. Read with {voice?.choice?.model ?? "the Voice tab's model"}.</p>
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
          <div className="space-y-2 sm:col-span-2">
            <p className="text-sm font-medium">Thinking</p>
            <Choice label="Thinking" value={thinking} options={THINKING} onChange={setThinking} def="low" />
            <p className="text-xs text-muted-foreground">
              How long a reasoning model may think first. Low is enough for most; Medium or High checks hard questions and answers more carefully but can cost several times the
              tokens. Models on this computer (llama.cpp) only switch it off.
            </p>
          </div>
        </MoreOptions>
        <div className="space-y-1.5 rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-foreground">
              {modelText}
              {provider && (
                <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground">{tierLabel}</span>
              )}
            </span>
            <span className="text-muted-foreground">Thinking: {THINKING[thinking]}</span>
            {picked.length > 0 && (
              <span className="ml-auto text-muted-foreground tabular-nums">
                ~{fmtTokens(est.estInputTokens)} input tokens · {est.modeLabel}
                {est.sourceTokens > est.budget && ` (of ${fmtTokens(est.sourceTokens)} total)`}
                {est.estInputUsd !== undefined && ` · ~${fmtUsd(est.estInputUsd)} input`}
              </span>
            )}
          </div>
          {!picked.length ? (
            <p className="text-muted-foreground">Pick at least one source.</p>
          ) : (
            est.warnings.map((w) => (
              <p key={w} className="flex items-start gap-1.5 text-amber-600 dark:text-amber-400">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{w}</span>
              </p>
            ))
          )}
        </div>
        <DialogFooter className="items-center border-t pt-4 sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {picked.length > 0 && `Using ${picked.length} of ${sources.length} source${sources.length === 1 ? '' : 's'}.`}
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
  const choices = [
    options.style && FORMATS[options.style]?.label,
    options.style && options.speakers && speakerOptions(options.style)[options.speakers],
    options.look && options.look !== 'auto' && `${LOOKS[lookName(options.look)].label} style`,
    options.poster && options.poster !== 'auto' && `${POSTERS[posterStyle(options.poster)].label} poster`,
    options.pictures === 'more' && 'More pictures',
    options.deckFormat && `${DECK_FORMATS[options.deckFormat]} format`,
    k.podcast && options.count && LENGTHS[options.count as keyof typeof LENGTHS],
    k.length && options.count && VIDEO_LENGTHS[options.count],
    k.detail && options.count && `${DETAIL[options.count as keyof typeof DETAIL]} detail`,
    k.count && options.count && `${COUNTS[options.count as keyof typeof COUNTS]} ${k.count}`, k.difficulty && options.difficulty && LEVELS[options.difficulty], options.language && `In ${languageName(options.language)}`, options.thinking && `Thinking: ${THINKING[options.thinking]}`, options.extend && 'Extend mode', options.review && 'Reviewed before pictures and voice', options.questionTypes && options.questionTypes.map((t) => QUESTION_TYPES[t]).join(' + '), ...(options.extras ?? []).map((e) => `+ ${EXTRAS[e].label}`)].filter(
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

// A "Suggest …" button: nothing is asked of the model until it is clicked (`get` checks the model and asks before a
// cloud send, and answers null when it may not go); then what it suggests, each a chip that `onPick` puts to use.
export function Suggest({ label, title, get, onPick }: { label: string; title: string; get: () => Promise<string[] | null | undefined>; onPick: (s: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<string[]>([]);
  const run = async () => {
    setBusy(true);
    const got = await get();
    setBusy(false);
    if (got) setList(got);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label={label}>
      <Button variant="outline" size="sm" className="h-7 rounded-full px-2.5 text-xs" disabled={busy} onClick={() => void run()} title={title}>
        {busy ? <Spinner kind="make" className="size-3.5" /> : <Sparkles className="size-3.5 text-violet-500" />} {list.length ? 'Suggest again' : label}
      </Button>
      {list.map((x) => (
        <button key={x} type="button" onClick={() => onPick(x)} className="cursor-pointer rounded-full border px-2.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
          {x}
        </button>
      ))}
    </div>
  );
}

// The choices most people leave as they are, folded under the main ones; the line beside it says what they are set to.
export function MoreOptions({ summary, children }: { summary: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-xl border px-3 py-2.5">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 shrink-0 transition-transform group-open:rotate-90" /> More options
        <span className="ml-auto truncate text-xs font-normal text-muted-foreground">{summary}</span>
      </summary>
      <div className="grid gap-x-8 gap-y-5 pt-4 sm:grid-cols-2">{children}</div>
    </details>
  );
}
