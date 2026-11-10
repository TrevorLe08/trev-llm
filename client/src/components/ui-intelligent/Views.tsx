import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Banknote,
  BarChart3,
  BookOpen,
  Bot,
  Brain,
  Calendar,
  Check,
  CircleCheck,
  Clock,
  Code,
  ExternalLink,
  Eye,
  Flag,
  Globe,
  Heart,
  Home,
  Lightbulb,
  MapPin,
  Minus,
  Plus,
  Rocket,
  ShoppingCart,
  Star,
  Target,
  TrendingDown,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  Zap,
  ArrowUpRight,
  Bug,
  ChevronRight,
  Compass,
  Database,
  FileText,
  GitBranch,
  GraduationCap,
  Image as ImageIcon,
  Kanban,
  Layers,
  LayoutDashboard,
  ListChecks,
  Map as MapIcon,
  MessageSquare,
  Monitor,
  Palette,
  PenTool,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Timer,
  WandSparkles,
  Workflow,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { MindMap as StudioMindMap } from '@/components/notebooks/MindMap.tsx';
import { cn } from '@/lib/utils';
import { numOf, type Block } from './parse.ts';
import { Rich, Tex } from './Tex.tsx';
import { OLD_TITLE, useCompose } from './compose.ts';
import { toast } from 'sonner';

type Of<T extends Block['type']> = Extract<Block, { type: T }>;

// The names the AI is told it may use (server/src/chat/ui-blocks.ts), the same as ICON_NAMES in parse.ts, which turns
// other names into these.
const ICONS: Record<string, LucideIcon> = {
  wallet: Wallet,
  money: Banknote,
  target: Target,
  calendar: Calendar,
  chart: BarChart3,
  users: Users,
  clock: Clock,
  star: Star,
  check: CircleCheck,
  alert: AlertTriangle,
  trending: TrendingUp,
  pin: MapPin,
  book: BookOpen,
  heart: Heart,
  zap: Zap,
  cart: ShoppingCart,
  home: Home,
  globe: Globe,
  brain: Brain,
  bot: Bot,
  code: Code,
  idea: Lightbulb,
  rocket: Rocket,
  flag: Flag,
  dashboard: LayoutDashboard,
  search: Search,
  tool: Wrench,
  palette: Palette,
  school: GraduationCap,
  database: Database,
  monitor: Monitor,
  phone: Smartphone,
  bug: Bug,
  workflow: Workflow,
  image: ImageIcon,
  pen: PenTool,
  wand: WandSparkles,
  file: FileText,
  shield: ShieldCheck,
  tasks: ListChecks,
  kanban: Kanban,
  timer: Timer,
  compass: Compass,
  sparkles: Sparkles,
  map: MapIcon,
  chat: MessageSquare,
  layers: Layers,
  branch: GitBranch,
};

// Columns that divide the cards evenly (4 cards: 2 × 2, or 4 in a row when the reply is wide enough), by the width of
// the reply rather than the window. Written out whole so Tailwind finds the classes.
const STAT_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-1 @md:grid-cols-3',
  4: 'grid-cols-2 @2xl:grid-cols-4',
  5: 'grid-cols-2 @xl:grid-cols-3',
  6: 'grid-cols-2 @xl:grid-cols-3',
};

// Each card spans four rows of the grid (label, value, caption, bar) through a subgrid, so the cards of one row line up
// part by part even when a label wraps.
export function Stats({ items }: Of<'stats'>) {
  return (
    <div className={cn('grid gap-3', STAT_COLS[items.length] ?? 'grid-cols-2 @2xl:grid-cols-4')}>
      {items.map((s, i) => {
        const Icon = s.icon ? ICONS[s.icon.toLowerCase()] : undefined;
        const Trend = s.trend === 'up' ? TrendingUp : s.trend === 'down' ? TrendingDown : null;
        return (
          <div key={i} className="row-span-4 grid min-w-0 grid-rows-subgrid gap-y-1 rounded-lg border px-4 py-3">
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              {Icon && <Icon className="size-4 shrink-0" />}
              <Tex text={s.label} />
            </p>
            <p className="flex flex-wrap items-baseline gap-x-1.5 text-2xl font-semibold tabular-nums">
              <span><Tex text={s.value} /></span>
              {s.unit && <span className="text-sm font-normal text-muted-foreground">{s.unit}</span>}
              {Trend && <Trend className={cn('size-4 self-center', s.trend === 'up' ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive')} />}
            </p>
            {s.caption ? <p className="text-xs text-muted-foreground"><Tex text={s.caption} /></p> : <span />}
            {s.progress !== undefined ? (
              <div className="mt-1 h-1.5 self-end overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={s.progress} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${s.progress}%` }} />
              </div>
            ) : (
              <span />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function DataTable({ columns, rows }: Of<'table'>) {
  const [sort, setSort] = useState<{ k: number; dir: 1 | -1 } | null>(null);
  const [q, setQ] = useState('');
  const numeric = useMemo(() => columns.map((_, k) => rows.every((r) => !r[k] || numOf(r[k]) !== null)), [columns, rows]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = needle ? rows.filter((r) => r.some((c) => c.toLowerCase().includes(needle))) : rows;
    if (!sort) return list;
    const { k, dir } = sort;
    return [...list].sort((a, b) => dir * (numeric[k] ? (numOf(a[k]) ?? -Infinity) - (numOf(b[k]) ?? -Infinity) : a[k].localeCompare(b[k])));
  }, [rows, q, sort, numeric]);

  return (
    <div className="space-y-2">
      {rows.length > 8 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter rows…" className="h-8 w-full max-w-60 rounded-md border bg-transparent px-2.5 text-sm" />}
      <div className="max-h-[28rem] overflow-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted">
            <tr>
              {columns.map((c, k) => {
                const Arrow = sort?.k !== k ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
                return (
                  <th key={k} className="px-3 py-2 text-left font-medium" aria-sort={sort?.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                    <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort(sort?.k === k ? (sort.dir === 1 ? { k, dir: -1 } : null) : { k, dir: 1 })}>
                      <Tex text={c} />
                      <Arrow className={cn('size-3.5', sort?.k !== k && 'opacity-40')} />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i} className="border-t align-top">
                {r.map((c, k) => (
                  <td key={k} className={cn('px-3 py-2', numeric[k] && 'tabular-nums')}>
                    <Tex text={c} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {q && <p className="text-xs text-muted-foreground">{shown.length} of {rows.length} rows</p>}
    </div>
  );
}

// A to-do list, or with `ordered` the steps of a task done in turn: numbered and joined by a line, the next one picked
// out. An item may open a hint (Markdown: code, maths). The bar fills as items are ticked; the user can add and remove them.
export function Checklist({ ordered, groups }: Of<'checklist'>) {
  const [g, setG] = useState(0);
  // each item keeps its key when others are added or removed
  const [lists, setLists] = useState(() => groups.map((x, gi) => x.items.map((it, i) => ({ key: `${gi}.${i}`, ...it, done: false }))));
  const [hint, setHint] = useState<string | null>(null); // the item whose hint is open
  const [draft, setDraft] = useState<string | null>(null); // null: the add box is closed
  const items = lists[g];
  const n = items.filter((x) => x.done).length;
  const finished = items.length > 0 && n === items.length;
  const next = ordered ? items.find((x) => !x.done)?.key : undefined;
  const edit = (f: (list: typeof items) => typeof items) => setLists((all) => all.map((l, i) => (i === g ? f(l) : l)));
  const add = () => {
    const text = draft?.trim();
    if (text) edit((l) => [...l, { key: crypto.randomUUID(), text, done: false }]);
    setDraft(null);
  };
  const noun = ordered ? 'step' : 'task';
  return (
    <div className="space-y-3">
      {groups.length > 1 && (
        <div role="radiogroup" className="flex flex-wrap gap-2">
          {groups.map((x, i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={g === i}
              onClick={() => setG(i)}
              className={cn('rounded-full border px-3 py-1 text-sm transition-colors hover:bg-accent', g === i && 'border-foreground bg-foreground text-background hover:bg-foreground/90')}
            >
              {x.name || `List ${i + 1}`}
            </button>
          ))}
        </div>
      )}
      <div className="rounded-lg border">
        <div className="space-y-2 border-b px-4 py-3">
          <div className="flex items-center gap-2 text-sm">
            {finished ? <CircleCheck className="size-4 text-emerald-500" /> : <ListChecks className="size-4 text-muted-foreground" />}
            <span className="flex-1 font-medium">{finished ? 'All done' : groups[g].name || (ordered ? 'Steps' : 'To do')}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {n}/{items.length} · {items.length ? Math.round((n / items.length) * 100) : 0}%
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-300" style={{ width: `${items.length ? (n / items.length) * 100 : 0}%` }} />
          </div>
        </div>
        <ul className="p-2">
          {items.map((x, i) => {
            const isNext = x.key === next;
            const toggle = () => edit((l) => l.map((y) => (y.key === x.key ? { ...y, done: !y.done } : y)));
            return (
              <li key={x.key} className={cn('group relative rounded-md px-2 py-2', isNext && 'bg-primary/5')}>
                {ordered && i < items.length - 1 && (
                  <span aria-hidden className={cn('absolute top-9 -bottom-2 left-[1.1875rem] w-px', x.done ? 'bg-emerald-500/60' : 'bg-border')} />
                )}
                <div className="flex items-start gap-1">
                  <button type="button" role="checkbox" aria-checked={x.done} onClick={toggle} className="flex flex-1 items-start gap-3 text-left text-sm">
                    <span className="flex flex-col items-center self-stretch">
                      <span
                        className={cn(
                          'relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full border bg-card text-xs font-medium tabular-nums transition-colors',
                          x.done ? 'border-emerald-500 bg-emerald-500 text-white' : isNext ? 'border-primary text-primary ring-3 ring-primary/15' : 'border-muted-foreground/40 text-muted-foreground group-hover:border-foreground/60',
                        )}
                      >
                        {x.done ? <Check className="size-3.5" /> : ordered ? i + 1 : null}
                      </span>
                      {/* an open hint's branch starts under the circle, however many lines the step takes */}
                      {x.hint && hint === x.key && <span aria-hidden className="relative z-10 w-0.5 flex-1 bg-amber-500/60" />}
                    </span>
                    <span className={cn('min-w-0 pt-0.5', x.done && 'text-muted-foreground line-through', isNext && 'font-medium')}>
                      <Tex text={x.text} />
                      {isNext && <span className="ml-2 rounded-full bg-primary/10 px-1.5 py-0.5 text-[0.6875rem] font-medium text-primary no-underline">Next</span>}
                    </span>
                  </button>
                  {x.hint && (
                    <button
                      type="button"
                      aria-expanded={hint === x.key}
                      aria-label={`Hint for ${x.text}`}
                      title="Hint"
                      onClick={() => setHint(hint === x.key ? null : x.key)}
                      className={cn('rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-amber-500', hint === x.key && 'text-amber-500')}
                    >
                      <Lightbulb className="size-3.5" />
                    </button>
                  )}
                  {/* shown on hover; always on touch screens, which have none */}
                  <button
                    type="button"
                    aria-label={`Remove ${x.text}`}
                    onClick={() => edit((l) => l.filter((y) => y.key !== x.key))}
                    className="rounded-md p-1.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
                {x.hint && hint === x.key && (
                  // a branch growing out of the step: down from its circle, then across into the hint
                  <div className="relative mt-2 ml-9">
                    <span aria-hidden className="absolute -top-2 -left-[calc(1.5rem+1px)] z-10 h-[1.625rem] w-[calc(1.5rem+1px)] rounded-bl-xl border-b-2 border-l-2 border-amber-500/60" />
                    <div className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm">
                      <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
                      <Rich text={x.hint} className="min-w-0 flex-1" />
                    </div>
                  </div>
                )}
              </li>
            );
          })}
          {!items.length && <li className="px-2 py-2 text-sm text-muted-foreground">Nothing here yet.</li>}
        </ul>
        <div className="border-t px-2 py-1.5">
          {draft === null ? (
            <button type="button" onClick={() => setDraft('')} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
              <Plus className="size-4" /> Add a {noun}
            </button>
          ) : (
            <form
              className="flex gap-2 p-1"
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
            >
              <Input
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setDraft(null)}
                onBlur={() => !draft.trim() && setDraft(null)}
                placeholder={`New ${noun}…`}
                className="h-8"
                maxLength={200}
              />
              <Button type="submit" size="sm" disabled={!draft.trim()}>
                Add
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

// Practice problems, one card each: its hint and answer stay closed until asked for, right under that problem, and a
// tick marks it done; the bar counts the ticks.
export function Exercises({ items }: Of<'exercises'>) {
  const [open, setOpen] = useState<Record<string, boolean>>({}); // `${i}.hint` / `${i}.answer`
  const [done, setDone] = useState<boolean[]>(() => items.map(() => false));
  const n = done.filter(Boolean).length;
  const flip = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const chip = (on: boolean) => cn('h-7 rounded-full text-xs', on && 'border-foreground/40 bg-accent');
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-300" style={{ width: `${(n / items.length) * 100}%` }} />
        </div>
        <span className="tabular-nums">
          {n}/{items.length} done
        </span>
      </div>
      <ol className="space-y-3">
        {items.map((e, i) => (
          <li key={i} className={cn('rounded-lg border p-4 transition-colors', done[i] && 'border-emerald-500/40 bg-emerald-500/5')}>
            <div className="flex items-start gap-3">
              <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums', done[i] ? 'bg-emerald-500 text-white' : 'bg-muted')}>
                {done[i] ? <Check className="size-3.5" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                {e.title && <p className="text-[0.9375rem] font-semibold"><Tex text={e.title} /></p>}
                <Rich text={e.question} />
              </div>
            </div>
            <div className="mt-3 ml-9 flex flex-wrap gap-2">
              {e.hint && (
                <Button variant="outline" size="sm" className={chip(!!open[`${i}.hint`])} aria-expanded={!!open[`${i}.hint`]} onClick={() => flip(`${i}.hint`)}>
                  <Lightbulb className="text-amber-500" /> Hint
                </Button>
              )}
              <Button variant="outline" size="sm" className={chip(!!open[`${i}.answer`])} aria-expanded={!!open[`${i}.answer`]} onClick={() => flip(`${i}.answer`)}>
                <Eye /> Answer
              </Button>
              <Button
                variant="outline"
                size="sm"
                className={cn(chip(false), done[i] && 'border-emerald-500/50 text-emerald-600 dark:text-emerald-400')}
                aria-pressed={done[i]}
                onClick={() => setDone((d) => d.map((x, k) => (k === i ? !x : x)))}
              >
                <Check /> {done[i] ? 'Done' : 'Mark done'}
              </Button>
            </div>
            {e.hint && open[`${i}.hint`] && (
              <div className="mt-3 ml-9 flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm">
                <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
                <div className="min-w-0 flex-1"><Rich text={e.hint} /></div>
              </div>
            )}
            {open[`${i}.answer`] && (
              <div className="mt-3 ml-9 space-y-1 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-sm">
                <p className="text-[0.6875rem] font-medium tracking-wide text-emerald-600 uppercase dark:text-emerald-400">Answer</p>
                <Rich text={e.answer} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Timeline({ items }: Of<'timeline'>) {
  return (
    <ol>
      {items.map((t, i) => {
        const Icon = t.icon ? ICONS[t.icon.toLowerCase()] : undefined;
        return (
          <li key={i} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-medium', t.done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-muted-foreground/30 bg-muted text-muted-foreground')}>
                {t.done ? <Check className="size-4" /> : Icon ? <Icon className="size-4" /> : i + 1}
              </span>
              {i < items.length - 1 && <span className="my-1 w-px flex-1 bg-muted-foreground/30" />}
            </div>
            <div className="min-w-0 pb-4">
              {t.time && <p className="text-xs font-medium text-muted-foreground">{t.time}</p>}
              <p className="text-sm font-medium"><Tex text={t.title} /></p>
              {t.text && <Rich text={t.text} className="mt-0.5 text-sm text-muted-foreground" />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const ASPECTS = [
  { key: 'points', label: 'Key points', tone: 'text-muted-foreground' },
  { key: 'pros', label: 'Pros', tone: 'text-emerald-600 dark:text-emerald-400' },
  { key: 'cons', label: 'Cons', tone: 'text-destructive' },
] as const;
type Aspect = (typeof ASPECTS)[number]['key'];

// Options side by side, their key points, pros and cons each under its own label. When the lists are long, a switch
// shows one kind at a time across every option, so the cards stay short and the same kind lines up. A badge picks out
// an option only when one option has it; when every one has one it is just a label.
export function Compare({ options }: Of<'compare'>) {
  const kinds = ASPECTS.filter((a) => options.some((o) => o[a.key].length));
  const total = options.reduce((n, o) => n + o.points.length + o.pros.length + o.cons.length, 0);
  const tabbed = kinds.length > 1 && total > 12;
  const [at, setAt] = useState<Aspect>(kinds[0]?.key ?? 'points');
  const shown = tabbed ? kinds.filter((a) => a.key === at) : kinds;
  const picked = options.filter((o) => o.badge).length === 1;
  return (
    <div className="space-y-3">
      {tabbed && (
        <div role="radiogroup" aria-label="Show" className="inline-flex rounded-lg bg-muted p-0.5">
          {kinds.map((a) => (
            <button
              key={a.key}
              type="button"
              role="radio"
              aria-checked={at === a.key}
              onClick={() => setAt(a.key)}
              className={cn('rounded-md px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground', at === a.key && 'bg-background text-foreground shadow-xs')}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3">
        {options.map((o, i) => (
          <div key={i} className={cn('flex flex-col gap-3 rounded-lg border p-4', picked && o.badge && 'border-primary/60 ring-1 ring-primary/20')}>
            <div className="space-y-1">
              {/* wraps: a long badge goes under the name rather than squeezing it into a column of syllables */}
              <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                <p className="font-medium"><Tex text={o.name} /></p>
                {o.badge && <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{o.badge}</span>}
              </div>
              {o.text && <Rich text={o.text} className="text-sm text-muted-foreground" />}
            </div>
            {shown.map((a) =>
              o[a.key].length ? (
                <div key={a.key} className="space-y-1.5 border-t pt-3">
                  {!tabbed && <p className={cn('text-[0.6875rem] font-medium tracking-wide uppercase', a.tone)}>{a.label}</p>}
                  <ul className="space-y-1">
                    {o[a.key].map((p, k) => (
                      <li key={k} className="flex items-start gap-2 text-sm">
                        {a.key === 'pros' ? (
                          <Plus className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        ) : a.key === 'cons' ? (
                          <Minus className="mt-0.5 size-4 shrink-0 text-destructive" />
                        ) : (
                          <span className="mx-1.5 mt-2 size-1 shrink-0 rounded-full bg-muted-foreground" />
                        )}
                        <span className="min-w-0"><Tex text={p} /></span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                tabbed && <p key={a.key} className="border-t pt-3 text-sm text-muted-foreground">None</p>
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// No map is drawn (that would load tiles from another site); each place opens in OpenStreetMap when clicked.
export function Places({ places }: Of<'places'>) {
  const href = (p: Of<'places'>['places'][number]) =>
    p.lat !== undefined ? `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=16/${p.lat}/${p.lng}` : `https://www.openstreetmap.org/search?query=${encodeURIComponent([p.name, p.address].filter(Boolean).join(', '))}`;
  return (
    <ol className="space-y-2">
      {places.map((p, i) => (
        <li key={i} className="flex items-start gap-3 rounded-lg border px-3 py-2.5">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{p.name}</p>
            {p.address && <p className="text-xs text-muted-foreground">{p.address}</p>}
            {p.note && <Rich text={p.note} className="mt-0.5 text-sm" />}
          </div>
          <a href={href(p)} target="_blank" rel="noopener noreferrer" className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground" title="Open in OpenStreetMap">
            <MapPin className="size-3.5" /> Map <ExternalLink className="size-3" />
          </a>
        </li>
      ))}
    </ol>
  );
}

// Tiles to explore: each one with a prompt is a button that puts it in the chat box. Tags give filter chips, a long
// set a search box.
export function Cards({ layout, items }: Of<'cards'>) {
  const send = useCompose();
  const [tag, setTag] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const tags = [...new Set(items.flatMap((t) => (t.tag ? [t.tag] : [])))];
  const needle = q.trim().toLowerCase();
  const shown = items.filter((t) => (!tag || t.tag === tag) && (!needle || `${t.title} ${t.text ?? ''}`.toLowerCase().includes(needle)));
  const chip = (label: string, on: boolean, pick: () => void) => (
    <button
      key={label}
      type="button"
      role="radio"
      aria-checked={on}
      onClick={pick}
      className={cn('rounded-full border px-3 py-1 text-sm transition-colors hover:bg-accent', on && 'border-foreground bg-foreground text-background hover:bg-foreground/90')}
    >
      {label}
    </button>
  );
  const list = layout === 'list';
  return (
    <div className="space-y-3">
      {items.length > 6 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="h-9 rounded-full" />}
      {tags.length > 1 && (
        <div role="radiogroup" className="flex flex-wrap gap-2">
          {chip('All', !tag, () => setTag(null))}
          {tags.map((t) => chip(t, tag === t, () => setTag(t)))}
        </div>
      )}
      <div className={cn('grid gap-3', list ? 'grid-cols-1' : 'grid-cols-1 @md:grid-cols-2')}>
        {shown.map((t, i) => {
          const Icon = t.icon ? ICONS[t.icon.toLowerCase()] : undefined;
          const inner = (
            <>
              {Icon && <Icon className={cn('size-5 shrink-0', list ? 'mt-0.5' : 'mb-1')} />}
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                  <Tex text={t.title} />
                  {t.badge && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-normal text-primary">{t.badge}</span>}
                </p>
                {t.text && <Rich text={t.text} className="mt-0.5 text-sm text-muted-foreground" />}
                {t.prompt && send && !list && (
                  <p className="mt-2 flex items-center gap-1 text-xs font-medium">
                    Explore <ArrowUpRight className="size-3.5" />
                  </p>
                )}
              </div>
              {t.prompt && send && list && <ChevronRight className="size-4 shrink-0 self-center text-muted-foreground" />}
            </>
          );
          const box = cn('flex gap-3 rounded-lg border p-4 text-left', !list && 'flex-col gap-1');
          return t.prompt && send ? (
            <button key={i} type="button" title={t.prompt} onClick={() => send(t.prompt!)} className={cn(box, 'transition-colors hover:bg-accent/50')}>
              {inner}
            </button>
          ) : (
            <div key={i} className={box}>
              {inner}
            </div>
          );
        })}
        {!shown.length && <p className="text-sm text-muted-foreground">Nothing matches.</p>}
      </div>
    </div>
  );
}

export function MindMap({ title, root }: Of<'mindmap'>) {
  const send = useCompose();
  return <StudioMindMap title={title ?? root.label} root={root} onAsk={send ?? (() => toast(OLD_TITLE))} />;
}
