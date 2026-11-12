import { forwardRef, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { DynamicIcon, type IconName } from 'lucide-react/dynamic';
import type { StudioSlide } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Tex } from '@/components/ui-intelligent/Tex.tsx';

// A slide of a deck drawn as HTML, so its maths shows as KaTeX draws it (the server's images and .pptx can only give it
// as text). Sizes are in em of a font that is a share of the slide's width (cqw), so a thumbnail is the same slide smaller.
export interface Theme {
  bg: string;
  ink: string;
  body: string;
  accent: string;
  deep: string;
  soft: string;
  faint: string;
  onAccent: string;
}
// the same list, in the same order, as the server's THEMES (chat/slides.ts): a deck without a theme gets the same one there
export const THEMES: Record<string, Theme> = {
  ocean: { bg: '#FFFFFF', ink: '#0F172A', body: '#334155', accent: '#2563EB', deep: '#1E3A8A', soft: '#EFF6FF', faint: '#93C5FD', onAccent: '#FFFFFF' },
  forest: { bg: '#FFFFFF', ink: '#052E16', body: '#374151', accent: '#047857', deep: '#064E3B', soft: '#ECFDF5', faint: '#6EE7B7', onAccent: '#FFFFFF' },
  sunset: { bg: '#FFFBF5', ink: '#1C1917', body: '#44403C', accent: '#C2410C', deep: '#7C2D12', soft: '#FFEDD5', faint: '#FDBA74', onAccent: '#FFFFFF' },
  midnight: { bg: '#0F172A', ink: '#F8FAFC', body: '#CBD5E1', accent: '#38BDF8', deep: '#020617', soft: '#1E293B', faint: '#7DD3FC', onAccent: '#0F172A' },
  grape: { bg: '#FAF5FF', ink: '#2E1065', body: '#4B5563', accent: '#7C3AED', deep: '#4C1D95', soft: '#F3E8FF', faint: '#C4B5FD', onAccent: '#FFFFFF' },
  coral: { bg: '#FFF7F5', ink: '#1F2937', body: '#4B5563', accent: '#BE123C', deep: '#881337', soft: '#FFE4E6', faint: '#FDA4AF', onAccent: '#FFFFFF' },
  paper: { bg: '#FAFAF9', ink: '#1C1917', body: '#44403C', accent: '#1C1917', deep: '#0C0A09', soft: '#F0EFEC', faint: '#A8A29E', onAccent: '#FAFAF9' },
  aurora: { bg: '#042F2E', ink: '#F0FDFA', body: '#99F6E4', accent: '#2DD4BF', deep: '#022C22', soft: '#134E4A', faint: '#5EEAD4', onAccent: '#042F2E' },
};
export const themeOf = (name: string | undefined, title: string) => {
  const names = Object.keys(THEMES);
  return THEMES[name ?? ''] ?? THEMES[names[[...title].reduce((n, ch) => n + ch.charCodeAt(0), 0) % names.length]];
};

export interface DeckView {
  title: string;
  subtitle?: string;
  theme?: string;
  slides: StudioSlide[];
  pictures?: string; // where its drawn pictures are: <pictures>/picture/<slide index> (a Studio output's API path)
}

// Text with its maths, and ==key words== marked like a highlighter (the colour: --mark, set by the slide).
const T = ({ children }: { children: string }) => (
  <>
    {children.split(/==([^=\n]+)==/).map((part, i) =>
      i % 2 ? (
        <mark key={i} className="rounded-[0.15em] px-[0.12em] [box-decoration-break:clone]" style={{ background: 'var(--mark)', color: 'inherit' }}>
          <Tex text={part} />
        </mark>
      ) : (
        part && <Tex key={i} text={part} />
      ),
    )}
  </>
);
const num = (n: number) => String(n).padStart(2, '0');
// a light theme marks with yellow, a dark one with its accent
const markOf = (th: Theme) => (th.bg.toLowerCase() < '#5' ? `${th.accent}55` : '#FDE68A');
const isQuestion = (s: StudioSlide) => !s.body && !s.bullets.length && /\?\s*$/.test(s.title);

// The slides of a content slide, by its layout; 2 to 4 short bullets become cards, as on the server.
function Body({ s, th, variant, narrow }: { s: StudioSlide; th: Theme; variant: number; narrow?: boolean }) {
  const b = s.body;
  if (b?.k === 'steps')
    return (
      <ol className="flex flex-1 items-center gap-[1.2em]">
        {b.items.map((x, i) => (
          <li key={i} className="flex flex-1 flex-col gap-[0.6em]">
            <span className="flex size-[2.4em] items-center justify-center rounded-full text-[1.1em] font-bold" style={{ background: th.accent, color: th.onAccent }}>
              {i + 1}
            </span>
            <span className="h-[0.15em] w-full rounded-full" style={{ background: th.soft }} />
            <span className="text-[1.15em] leading-snug" style={{ color: th.ink }}>
              <T>{x}</T>
            </span>
          </li>
        ))}
      </ol>
    );
  if (b?.k === 'quote')
    return (
      <figure className="flex flex-1 flex-col justify-center px-[6%]">
        <span className="text-[6em] leading-[0.6] font-bold" style={{ color: th.faint }}>
          “
        </span>
        <blockquote className="text-[2em] leading-snug font-medium italic" style={{ color: th.ink }}>
          <T>{b.text}</T>
        </blockquote>
        {b.by && <figcaption className="mt-[0.8em] text-[1.1em]" style={{ color: th.body }}>— {b.by}</figcaption>}
      </figure>
    );
  if (b?.k === 'stats')
    return (
      <div className="grid flex-1 content-center gap-[1.2em]" style={{ gridTemplateColumns: `repeat(${Math.min(4, b.items.length)}, 1fr)` }}>
        {b.items.map((x, i) => (
          <div key={i} className="rounded-[0.8em] p-[1em]" style={{ background: th.soft }}>
            <div className="text-[3.2em] leading-none font-extrabold" style={{ color: th.accent }}>
              <T>{x.value}</T>
            </div>
            <div className="mt-[0.5em] text-[1.05em] leading-snug" style={{ color: th.body }}>
              <T>{x.label}</T>
            </div>
          </div>
        ))}
      </div>
    );
  if (b?.k === 'columns')
    return (
      <div className="grid flex-1 grid-cols-2 gap-[1.5em]">
        {b.cols.map((c, i) => (
          <div key={i} className="rounded-[0.8em] border-t-[0.25em] p-[1em]" style={{ background: th.soft, borderColor: i ? th.faint : th.accent }}>
            <h3 className="mb-[0.6em] text-[1.4em] font-bold" style={{ color: th.ink }}>
              <T>{c.heading}</T>
            </h3>
            <ul className="space-y-[0.4em] text-[1.1em]" style={{ color: th.body }}>
              {c.items.map((x, k) => (
                <li key={k} className="flex gap-[0.5em]">
                  <span style={{ color: th.accent }}>▸</span>
                  <span>
                    <T>{x}</T>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    );
  if (b?.k === 'table')
    return (
      <div className="flex-1 overflow-hidden rounded-[0.6em] border" style={{ borderColor: th.soft }}>
        <table className="w-full text-left text-[1em]">
          <thead style={{ background: th.accent, color: th.onAccent }}>
            <tr>
              {b.rows[0]?.map((c, i) => (
                <th key={i} className="px-[0.8em] py-[0.5em] font-semibold">
                  <T>{c}</T>
                </th>
              ))}
            </tr>
          </thead>
          <tbody style={{ color: th.ink }}>
            {b.rows.slice(1).map((r, k) => (
              <tr key={k} style={{ background: k % 2 ? th.soft : 'transparent' }}>
                {r.map((c, i) => (
                  <td key={i} className="px-[0.8em] py-[0.45em]">
                    <T>{c}</T>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  if (b?.k === 'code') {
    const lines = b.text.split('\n');
    return (
      <pre
        className="flex-1 overflow-hidden rounded-[0.8em] p-[1.2em] font-mono leading-[1.45] whitespace-pre"
        style={{ background: '#0F172A',color: '#E2E8F0', border: `0.08em solid ${th.faint}55`, fontSize: `${Math.min(1.4, 15 / Math.max(lines.length, 1), 60 / Math.max(...lines.map((l) => l.length), 1))}em` }}
      >
        {b.text}
      </pre>
    );
  }
  // one sentence alone: a statement, big
  if (s.bullets.length === 1)
    return (
      <p className="flex flex-1 items-center text-[2.3em] leading-snug font-semibold" style={{ color: th.ink }}>
        <span>
          <T>{s.bullets[0]}</T>
        </span>
      </p>
    );
  if (s.bullets.length >= 2 && s.bullets.length <= 4 && s.bullets.every((x) => x.length <= 110))
    return (
      <div className="grid flex-1 content-center gap-[1em]" style={{ gridTemplateColumns: `repeat(${narrow ? 1 : s.bullets.length === 4 && variant % 2 ? 2 : s.bullets.length}, 1fr)` }}>
        {s.bullets.map((x, i) => (
          <div key={i} className="flex flex-col gap-[0.5em] rounded-[0.8em] p-[1em]" style={{ background: th.soft, borderTop: `0.2em solid ${th.accent}` }}>
            <span className="text-[1em] font-bold" style={{ color: th.accent }}>
              {num(i + 1)}
            </span>
            <span className="text-[1.25em] leading-snug" style={{ color: th.ink }}>
              <T>{x}</T>
            </span>
          </div>
        ))}
      </div>
    );
  return (
    <ul className="flex flex-1 flex-col justify-center gap-[0.7em]">
      {s.bullets.map((x, i) => (
        <li key={i} className="flex items-baseline gap-[0.7em] text-[1.3em] leading-snug" style={{ color: th.ink }}>
          <span className="size-[0.45em] shrink-0 translate-y-[-0.15em] rounded-full" style={{ background: th.accent }} />
          <span>
            <T>{x}</T>
          </span>
        </li>
      ))}
    </ul>
  );
}

// A box at the slide's foot: a hint, the usual mistake, or a question to think about. Light whatever the theme.
const CALLOUT = {
  tip: { icon: 'lightbulb', bg: '#E0E7FF', dot: '#1E40AF' },
  warning: { icon: 'triangle-alert', bg: '#FEE2E2', dot: '#B91C1C' },
  think: { icon: 'circle-help', bg: '#F3E8FF', dot: '#6D28D9' },
} as const;
function Callout({ k, text }: { k: keyof typeof CALLOUT; text: string }) {
  const c = CALLOUT[k] ?? CALLOUT.tip;
  return (
    <div className="flex items-center gap-[0.7em] rounded-[0.5em] px-[0.8em] py-[0.45em] text-[1.05em] leading-snug" style={{ background: c.bg, color: '#1F2937' }}>
      <span className="flex size-[1.9em] shrink-0 items-center justify-center rounded-full text-white" style={{ background: c.dot }}>
        <DynamicIcon name={c.icon} className="size-[1.1em]" />
      </span>
      <span className="min-w-0">
        <T>{text}</T>
      </span>
    </div>
  );
}

// The content of a slide, its text made smaller until it fits (a long table or sentence would run off the slide).
function Fit({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const over = (x: Element) => x.scrollHeight > x.clientHeight + 1 || x.scrollWidth > x.clientWidth + 1;
      let size = 1;
      el.style.fontSize = '1em';
      while (size > 0.5 && [el, ...el.children].some(over)) el.style.fontSize = `${(size -= 0.05)}em`;
    };
    fit();
    void document.fonts.ready.then(fit); // KaTeX's fonts change the sizes once loaded
  });
  return (
    <div ref={box} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {children}
    </div>
  );
}

const frame = (th: Theme, bg: string, children: ReactNode, style?: CSSProperties) => (
  <div className="relative flex size-full flex-col overflow-hidden" style={{ background: bg, color: th.ink, ...style }}>
    {children}
  </div>
);

// Slide n of the deck: 0 is the cover, made from the deck's title. The ref is the slide's own box (for a picture of it).
export const HtmlSlide = forwardRef<HTMLDivElement, { deck: DeckView; n: number; className?: string; style?: CSSProperties }>(function HtmlSlide({ deck, n, className, style }, ref) {
  const th = themeOf(deck.theme, deck.title);
  const s = n ? deck.slides[n - 1] : null;
  // which divider number a section slide is (a big question is not one)
  const isDivider = (x: StudioSlide) => !x.body && !x.bullets.length && !isQuestion(x);
  const section = s && isDivider(s) ? deck.slides.slice(0, n).filter(isDivider).length : 0;
  const variant = n % 3; // where the decoration goes, so slides of one deck do not all look alike
  const picture = s?.picture && deck.pictures ? `${deck.pictures}/picture/${n - 1}` : null;
  const img = picture && (
    <img src={picture} alt="" className="aspect-[4/3] w-[40%] shrink-0 self-center rounded-[0.8em] bg-white object-contain shadow-sm" style={{ order: variant === 1 ? -1 : 1 }} />
  );

  let inner: ReactNode;
  if (!s)
    inner = frame(
      th,
      th.deep,
      <>
        <span className="absolute -top-[25%] -right-[10%] aspect-square w-[55%] rounded-full" style={{ background: th.accent, opacity: 0.9 }} />
        <span className="absolute -right-[4%] -bottom-[18%] aspect-square w-[28%] rounded-full" style={{ background: th.faint, opacity: 0.5 }} />
        <div className="relative z-10 flex h-full max-w-[62%] flex-col justify-center px-[6%]">
          <span className="mb-[1em] h-[0.3em] w-[3em] rounded-full" style={{ background: th.accent }} />
          <h1 className="text-[3.4em] leading-[1.1] font-extrabold text-white">
            <T>{deck.title}</T>
          </h1>
          {deck.subtitle && (
            <p className="mt-[0.8em] text-[1.4em]" style={{ color: th.faint }}>
              <T>{deck.subtitle}</T>
            </p>
          )}
        </div>
      </>,
    );
  else if (isQuestion(s))
    inner = frame(
      th,
      th.bg,
      <>
        <span className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-[22em] leading-none font-black select-none" style={{ color: th.soft }}>
          ?
        </span>
        <div className="relative z-10 flex h-full items-center gap-[4%] px-[8%]">
          <h2 className="flex-1 text-[3.2em] leading-tight font-bold" style={{ color: th.ink, textAlign: picture ? 'left' : 'center' }}>
            <T>{s.title}</T>
          </h2>
          {img}
        </div>
      </>,
    );
  else if (section && section % 2)
    // a big outlined number on the accent, the title on a card
    inner = frame(
      th,
      th.accent,
      <div className="flex h-full items-center gap-[3%] pl-[5%]">
        <span className="text-[13em] leading-none font-black" style={{ color: 'transparent', WebkitTextStroke: `0.06em ${th.onAccent}` }}>
          {section}
        </span>
        <div className="flex h-[58%] flex-1 flex-col justify-center rounded-l-[2em] px-[5%]" style={{ background: th.bg }}>
          <h2 className="text-[2.8em] leading-tight font-bold" style={{ color: th.ink }}>
            <T>{s.title}</T>
          </h2>
          {s.icon && <DynamicIcon name={s.icon as IconName} className="mt-[0.6em] size-[2.4em]" style={{ color: th.accent }} />}
        </div>
      </div>,
    );
  else if (section)
    inner = frame(
      th,
      th.deep,
      <div className="flex h-full flex-col justify-center px-[6%]" style={{ color: '#FFFFFF' }}>
        <span className="text-[6em] leading-none font-black" style={{ color: th.faint }}>
          {num(section)}
        </span>
        <span className="my-[0.8em] h-[0.25em] w-[4em] rounded-full" style={{ background: '#FFFFFF99' }} />
        <h2 className="text-[3em] leading-tight font-bold">
          <T>{s.title}</T>
        </h2>
      </div>,
    );
  else
    inner = frame(
      th,
      th.bg,
      <>
        {variant === 0 && <span className="absolute -top-[30%] -right-[12%] aspect-square w-[45%] rounded-full" style={{ background: th.soft }} />}
        {variant === 1 && <span className="absolute inset-y-0 left-0 w-[1.2%]" style={{ background: th.accent }} />}
        {variant === 2 && <span className="absolute -bottom-[35%] -left-[10%] aspect-square w-[40%] rounded-full" style={{ background: th.soft }} />}
        <div className="relative z-10 flex h-full flex-col px-[6%] pt-[4.5%] pb-[3%]">
          <div className="mb-[1.2em] flex items-center gap-[0.7em]">
            {s.icon && (
              <span className="flex size-[2.2em] shrink-0 items-center justify-center rounded-[0.5em]" style={{ background: th.soft, color: th.accent }}>
                <DynamicIcon name={s.icon as IconName} className="size-[1.3em]" />
              </span>
            )}
            <div>
              <h2 className="text-[2.1em] leading-tight font-bold" style={{ color: th.ink }}>
                <T>{s.title}</T>
              </h2>
              <span className="mt-[0.35em] block h-[0.2em] w-[3em] rounded-full" style={{ background: th.accent }} />
            </div>
          </div>
          <div className="flex min-h-0 flex-1 gap-[4%]">
            <Fit>
              <Body s={s} th={th} variant={variant} narrow={!!img} />
              {!!s.callouts?.length && (
                <div className="mt-[0.8em] flex shrink-0 flex-col gap-[0.4em]">
                  {s.callouts.map((c, k) => (
                    <Callout key={k} {...c} />
                  ))}
                </div>
              )}
            </Fit>
            {img}
          </div>
          <div className="mt-[1em] flex justify-between text-[0.75em]" style={{ color: th.body }}>
            <span className="truncate">{deck.title}</span>
            <span>{n + 1}</span>
          </div>
        </div>
      </>,
    );

  return (
    <div ref={ref} className={cn('select-none', className)} style={{ containerType: 'inline-size', aspectRatio: '16 / 9', overflow: 'hidden', ['--mark' as string]: markOf(th), ...style }}>
      <div className="size-full" style={{ fontSize: '1.9cqw' }}>
        {inner}
      </div>
    </div>
  );
});
