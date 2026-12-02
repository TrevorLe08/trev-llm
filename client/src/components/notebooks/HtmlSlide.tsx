import { forwardRef, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { DynamicIcon, iconNames, type IconName } from 'lucide-react/dynamic';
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
// A deck's look (server chat/slides.ts LOOKS): its own colours and type; classic keeps the deck's theme. The rest of a
// look (cards, background, glow) is CSS on [data-look] (index.css).
export const LOOKS = {
  classic: { label: 'Classic', hint: 'Clean and calm', theme: null, font: '', head: '', mark: '' },
  whiteboard: {
    label: 'Whiteboard',
    hint: 'Hand-drawn, like a teacher at a board',
    theme: { bg: '#FCFCFA', ink: '#1F2937', body: '#374151', accent: '#1D4ED8', deep: '#1E3A8A', soft: '#FFFFFF', faint: '#93C5FD', onAccent: '#FFFFFF' },
    font: "'Patrick Hand', 'Segoe Print', cursive",
    head: "'Patrick Hand', 'Segoe Print', cursive",
    mark: '#FDE68A',
  },
  neon: {
    label: 'Neon',
    hint: 'Dark and techy, glowing lines',
    theme: { bg: '#0B0B1A', ink: '#F5F3FF', body: '#C4B5FD', accent: '#22D3EE', deep: '#05050F', soft: '#16162E', faint: '#A78BFA', onAccent: '#0B0B1A' },
    font: "'Space Grotesk', system-ui, sans-serif",
    head: "'Space Grotesk', system-ui, sans-serif",
    mark: '#22D3EE55',
  },
  editorial: {
    label: 'Editorial',
    hint: 'A magazine, with serif type',
    theme: { bg: '#F7F3EA', ink: '#1C1917', body: '#44403C', accent: '#9F1239', deep: '#1C1917', soft: '#EFE7D6', faint: '#C9B79C', onAccent: '#FFFFFF' },
    font: "Lora, Georgia, serif",
    head: "'Playfair Display', Georgia, serif",
    mark: '#FDE68A',
  },
  pop: {
    label: 'Pop',
    hint: 'Bold outlines and bright colours',
    theme: { bg: '#FFF4CC', ink: '#111111', body: '#262626', accent: '#D6246E', deep: '#111111', soft: '#FFFFFF', faint: '#FFC83D', onAccent: '#FFFFFF' },
    font: "Lexend, system-ui, sans-serif",
    head: "Lexend, system-ui, sans-serif",
    mark: '#67E8F9',
  },
  chalkboard: {
    label: 'Chalkboard',
    hint: 'Chalk on a green board, like a classroom',
    theme: { bg: '#1F3A2E', ink: '#F7F7F2', body: '#D6E2D9', accent: '#FDE68A', deep: '#13261D', soft: '#2A4A3B', faint: '#A7C4B5', onAccent: '#1F3A2E' },
    font: "'Patrick Hand', 'Segoe Print', cursive",
    head: "'Patrick Hand', 'Segoe Print', cursive",
    mark: '#FDE68A55',
  },
  blueprint: {
    label: 'Blueprint',
    hint: "White lines on blueprint blue, like an engineer's drawing",
    theme: { bg: '#0F3B7A', ink: '#FFFFFF', body: '#D6E4FA', accent: '#7DD3FC', deep: '#0A2A57', soft: '#164A93', faint: '#93C5FD', onAccent: '#0F3B7A' },
    font: "'Be Vietnam Pro', system-ui, sans-serif",
    head: "'JetBrains Mono', ui-monospace, monospace",
    mark: '#7DD3FC55',
  },
  notebook: {
    label: 'Notebook',
    hint: 'Lined school paper with a red margin',
    theme: { bg: '#FFFEF7', ink: '#1E293B', body: '#334155', accent: '#B91C1C', deep: '#7F1D1D', soft: '#FFFFFF', faint: '#FCA5A5', onAccent: '#FFFFFF' },
    font: "Itim, 'Segoe Print', cursive",
    head: "Itim, 'Segoe Print', cursive",
    mark: '#FDE68A',
  },
  minimal: {
    label: 'Minimal',
    hint: 'Black on white, big type and one red',
    theme: { bg: '#FFFFFF', ink: '#0A0A0A', body: '#404040', accent: '#C81E1E', deep: '#0A0A0A', soft: '#F5F5F5', faint: '#A3A3A3', onAccent: '#FFFFFF' },
    font: 'Inter, system-ui, sans-serif',
    head: 'Inter, system-ui, sans-serif',
    mark: '#FDE68A',
  },
  glass: {
    label: 'Glass',
    hint: 'Soft colour glows behind frosted cards',
    theme: { bg: '#F5F3FF', ink: '#1E1B4B', body: '#3F3D62', accent: '#4F46E5', deep: '#312E81', soft: 'rgba(255, 255, 255, 0.78)', faint: '#A5B4FC', onAccent: '#FFFFFF' },
    font: 'Nunito, system-ui, sans-serif',
    head: 'Nunito, system-ui, sans-serif',
    mark: '#C7D2FE',
  },
} as const satisfies Record<string, { label: string; hint: string; theme: Theme | null; font: string; head: string; mark: string }>;
export type Look = keyof typeof LOOKS;
const lookOf = (deck: { style?: string }) => LOOKS[(deck.style ?? 'classic') as Look] ?? LOOKS.classic;
// the looks' fonts, from Google Fonts once a deck needs them (offline: the fallbacks in each look)
const FONTS = 'https://fonts.googleapis.com/css2?family=Patrick+Hand&family=Space+Grotesk:wght@400;600;700&family=Playfair+Display:wght@700;800&family=Lora:wght@400;600&family=Lexend:wght@400;600;800&family=Be+Vietnam+Pro:wght@400;600&family=JetBrains+Mono:wght@700&family=Itim&family=Inter:wght@400;600;800&family=Nunito:wght@400;700;800&display=swap';
const loadFonts = () => {
  if (typeof document === 'undefined' || document.querySelector(`link[href="${FONTS}"]`)) return;
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: FONTS, crossOrigin: 'anonymous' }));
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
  style?: string; // its look (LOOKS); none: classic
  pictures?: string; // where its drawn pictures are: <pictures>/picture/<slide index> (a Studio output's API path)
  icons?: string[]; // lucide icons on its subject (the Markdown's Icons: line), drawn faintly around the slides
}

// Text with its maths, and ==key words== marked like a highlighter (the colour: --mark, set by the slide). A mark hugs
// its words: the == operator of code ("use == for C strings? No: strcmp == 0") has spaces round it and is left as text.
const MARK = /(?<![=!<>])==(?=[^\s=])([^=\n]*?[^\s=])==(?!=)/;
const T = ({ children }: { children: string }) => (
  <>
    {children.split(MARK).map((part, i) =>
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
  if (b?.k === 'steps') {
    // across in cards with arrows between; down a line when there are many or they are long, and on every other slide
    const down = narrow || b.items.length > 4 || b.items.some((x) => x.length > 60) || variant === 1;
    if (down)
      return (
        <div className="flex flex-1 items-center">
          <ol className="relative w-full space-y-[0.9em]">
            <span className="absolute top-[1.2em] bottom-[1.2em] left-[1.15em] w-[0.15em] rounded-full" style={{ background: th.soft }} />
            {b.items.map((x, i) => (
              <li key={i} className="relative flex items-center gap-[1em]">
                <span className="flex size-[2.4em] shrink-0 items-center justify-center rounded-full text-[1em] font-bold" style={{ background: th.accent, color: th.onAccent }}>
                  {i + 1}
                </span>
                <span className="text-[1.2em] leading-snug" style={{ color: th.ink }}>
                  <T>{x}</T>
                </span>
              </li>
            ))}
          </ol>
        </div>
      );
    return (
      <div className="flex flex-1 items-center">
        <ol className="grid w-full items-stretch gap-x-[1.6em]" style={{ gridTemplateColumns: `repeat(${b.items.length}, 1fr)` }}>
          {b.items.map((x, i) => (
            <li key={i} className="slide-card relative flex flex-col gap-[0.8em] rounded-[0.8em] p-[1em]" style={{ background: th.soft }}>
              <span className="flex size-[2.4em] items-center justify-center rounded-full text-[1.05em] font-bold" style={{ background: th.accent, color: th.onAccent }}>
                {i + 1}
              </span>
              <span className="text-[1.15em] leading-snug" style={{ color: th.ink }}>
                <T>{x}</T>
              </span>
              {i < b.items.length - 1 && (
                <ChevronRight className="absolute top-1/2 -right-[1.45em] size-[1.3em] -translate-y-1/2" style={{ color: th.accent }} aria-hidden />
              )}
            </li>
          ))}
        </ol>
      </div>
    );
  }
  if (b?.k === 'quote') {
    // a formula alone is shown as one, upright and centred, not as a quotation
    if (/\$/.test(b.text) && b.text.replace(/\$\$?[^$]+\$\$?/g, '').replace(/[\s=+\-−,.:;]/g, '').length < 6)
      return (
        <div className="flex flex-1 items-center justify-center">
          <div className="slide-card rounded-[1em] border-l-[0.3em] px-[2em] py-[1.4em] text-[2em] whitespace-nowrap" style={{ background: th.soft, borderColor: th.accent, color: th.ink }}>
            <T>{b.text}</T>
          </div>
        </div>
      );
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
  }
  if (b?.k === 'stats') {
    // one figure: as big as the slide allows; more: cards, the figure never broken over lines
    if (b.items.length === 1)
      return (
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <div className="text-[7em] leading-none font-black whitespace-nowrap" style={{ color: th.accent }}>
            <T>{b.items[0].value}</T>
          </div>
          <div className="mt-[0.4em] max-w-[80%] text-[1.6em] leading-snug" style={{ color: th.ink }}>
            <T>{b.items[0].label}</T>
          </div>
        </div>
      );
    const size = (v: string) => (v.length <= 4 ? 3.2 : v.length <= 7 ? 2.4 : 1.8);
    return (
      <div className="grid flex-1 content-center gap-[1.2em]" style={{ gridTemplateColumns: `repeat(${narrow ? Math.min(2, b.items.length) : Math.min(4, b.items.length)}, 1fr)` }}>
        {b.items.map((x, i) => (
          <div key={i} className="slide-card rounded-[0.8em] p-[1em]" style={{ background: th.soft }}>
            <div className="leading-none font-extrabold whitespace-nowrap" style={{ color: th.accent, fontSize: `${size(x.value)}em` }}>
              <T>{x.value}</T>
            </div>
            <div className="mt-[0.5em] text-[1.05em] leading-snug" style={{ color: th.body }}>
              <T>{x.label}</T>
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (b?.k === 'columns')
    return (
      // the gap wider than the VS badge, so it sits between the cards, not on them
      <div className="relative grid flex-1 grid-cols-2 content-center gap-[4em]">
        {b.cols.map((c, i) => (
          <div key={i} className="slide-card rounded-[0.8em] border-t-[0.25em] p-[1em]" style={{ background: th.soft, borderColor: i ? th.faint : th.accent }}>
            <h3 className="slide-head mb-[0.6em] text-[1.4em] font-bold" style={{ color: th.ink }}>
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
        {/* the two set side by side */}
        <span className="absolute top-1/2 left-1/2 flex size-[2.6em] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-[0.2em] text-[0.9em] font-black" style={{ background: th.accent, color: th.onAccent, borderColor: th.bg }}>
          VS
        </span>
      </div>
    );
  if (b?.k === 'table')
    return (
      <div className="flex flex-1 items-center">
        {/* solid: the look's dots or grid behind would run through the rows' text */}
        <div className="slide-card w-full overflow-hidden rounded-[0.6em] border" style={{ borderColor: th.soft, background: th.bg }}>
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
          <div key={i} className="slide-card flex flex-col gap-[0.5em] rounded-[0.8em] p-[1em]" style={{ background: th.soft, borderTop: `0.2em solid ${th.accent}` }}>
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
    <div className="slide-card flex items-center gap-[0.7em] rounded-[0.5em] px-[0.8em] py-[0.45em] text-[1.05em] leading-snug" style={{ background: c.bg, color: '#1F2937' }}>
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
    let live = true;
    void document.fonts.ready.then(() => live && fit()); // KaTeX's fonts change the sizes once loaded
    return () => {
      live = false; // rendered again or gone: this run's late fit would size an old layout
    };
  });
  return (
    <div ref={box} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {children}
    </div>
  );
}

const LUCIDE = new Set<string>(iconNames);
const known = (x?: string): x is IconName => !!x && LUCIDE.has(x); // a name the model made up is left out, not an error

// Where the faint icons go on each kind of slide (em of the slide's font; clear of the title and most of the content).
type Spot = { top?: string; bottom?: string; left?: string; right?: string; size: number; rot: number };
const SPOTS: Record<'content' | 'cover' | 'question' | 'section', Spot[][]> = {
  content: [
    [{ top: '4%', right: '3%', size: 4.4, rot: -12 }, { bottom: '9%', right: '2.5%', size: 2.6, rot: 14 }],
    [{ top: '5%', right: '4%', size: 3.4, rot: 10 }, { top: '6%', right: '14%', size: 2, rot: -8 }],
    [{ top: '4%', right: '3%', size: 3.8, rot: 8 }, { bottom: '10%', right: '3%', size: 3, rot: -14 }],
  ],
  cover: [[{ top: '12%', right: '8%', size: 7, rot: -10 }, { bottom: '14%', right: '30%', size: 4, rot: 12 }, { top: '48%', right: '4%', size: 3.4, rot: 6 }]],
  question: [[{ top: '10%', left: '8%', size: 4, rot: -14 }, { bottom: '12%', right: '9%', size: 4.4, rot: 12 }, { top: '14%', right: '14%', size: 2.6, rot: 8 }, { bottom: '16%', left: '16%', size: 2.4, rot: -6 }]],
  section: [[{ top: '10%', right: '6%', size: 5, rot: 10 }, { bottom: '12%', right: '18%', size: 3, rot: -12 }]],
};
function Decor({ pool, n, at, color, opacity }: { pool: IconName[]; n: number; at: keyof typeof SPOTS; color: string; opacity: number }) {
  if (!pool.length) return null;
  const spots = SPOTS[at][n % SPOTS[at].length];
  return (
    <>
      {spots.map((p, k) => (
        <DynamicIcon
          key={k}
          name={pool[(n * 2 + k) % pool.length]}
          aria-hidden
          strokeWidth={1.6}
          className="pointer-events-none absolute"
          style={{ top: p.top, bottom: p.bottom, left: p.left, right: p.right, width: `${p.size}em`, height: `${p.size}em`, transform: `rotate(${p.rot}deg)`, color, opacity }}
        />
      ))}
    </>
  );
}

const frame = (th: Theme, bg: string, children: ReactNode, style?: CSSProperties) => (
  <div className="slide-bg relative flex size-full flex-col overflow-hidden" style={{ backgroundColor: bg, color: th.ink, ...style }}>
    {children}
  </div>
);

// Slide n of the deck: 0 is the cover, made from the deck's title. The ref is the slide's own box (for a picture of it).
// brand: a video's slide, marked Trev LLM in its bottom corner (not the cover), where a content slide has its number.
export const HtmlSlide = forwardRef<HTMLDivElement, { deck: DeckView; n: number; className?: string; style?: CSSProperties; brand?: boolean }>(function HtmlSlide({ deck, n, className, style, brand }, ref) {
  const look = lookOf(deck);
  const th = look.theme ?? themeOf(deck.theme, deck.title);
  if (look.font) loadFonts();
  const s = n ? deck.slides[n - 1] : null;
  // which divider number a section slide is (a big question is not one)
  const isDivider = (x: StudioSlide) => !x.body && !x.bullets.length && !isQuestion(x);
  const section = s && isDivider(s) ? deck.slides.slice(0, n).filter(isDivider).length : 0;
  const classic = !deck.style || deck.style === 'classic';
  const variant = n % 3; // where the decoration goes, so slides of one deck do not all look alike
  const picture = s?.picture && deck.pictures ? `${deck.pictures}/picture/${n - 1}` : null;
  // the deck's own icons first, then those of its slides
  const own = [...new Set([...(deck.icons ?? []), ...deck.slides.map((x) => x.icon)])].filter(known);
  const pool: IconName[] = own.length ? own : ['sparkles', 'lightbulb', 'star', 'pencil-line']; // a deck made before Icons: still gets a few
  const icon = known(s?.icon) ? s.icon : undefined;
  const img = picture && (
    <img src={picture} alt="" className="slide-card aspect-[4/3] w-[40%] shrink-0 self-center rounded-[0.8em] object-contain shadow-sm" style={{ order: variant === 1 ? -1 : 1, background: th.bg }} />
  );

  let inner: ReactNode;
  if (!s)
    inner = frame(
      th,
      th.deep,
      <>
        <span className="absolute -top-[25%] -right-[10%] aspect-square w-[55%] rounded-full" style={{ background: th.accent, opacity: 0.9 }} />
        <span className="absolute -right-[4%] -bottom-[18%] aspect-square w-[28%] rounded-full" style={{ background: th.faint, opacity: 0.5 }} />
        <Decor pool={pool} n={n} at="cover" color="#FFFFFF" opacity={0.28} />
        <div className="relative z-10 flex h-full max-w-[62%] flex-col justify-center px-[6%]">
          <span className="mb-[1em] h-[0.3em] w-[3em] rounded-full" style={{ background: th.accent }} />
          <h1 className="slide-head text-[3.4em] leading-[1.1] font-extrabold text-white">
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
        <span className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-[22em] leading-none font-black select-none" style={{ color: th.faint, opacity: 0.35 }}>
          ?
        </span>
        <Decor pool={pool} n={n} at="question" color={th.accent} opacity={0.22} />
        <div className="relative z-10 flex h-full items-center gap-[4%] px-[8%]">
          <h2 className="slide-head flex-1 text-[3.2em] leading-tight font-bold" style={{ color: th.ink, textAlign: picture ? 'left' : 'center' }}>
            <T>{s.title}</T>
          </h2>
          {img}
        </div>
      </>,
    );
  // one kind of divider for the whole deck, picked by its title (not the theme's pick): the same each time it is drawn
  else if (section && [...deck.title].reduce((h, ch, i) => h + ch.charCodeAt(0) * (i + 1), 0) % 2)
    // a big solid number on the accent, the title on a card (an outline showed the font's overlapping strokes)
    inner = frame(
      th,
      th.accent,
      <div className="flex h-full items-center gap-[3%] pl-[5%]">
        <span className="text-[13em] leading-none font-black" style={{ color: th.onAccent }}>
          {section}
        </span>
        <div className="flex h-[58%] flex-1 flex-col justify-center rounded-l-[2em] px-[5%]" style={{ background: th.bg }}>
          <h2 className="slide-head text-[2.8em] leading-tight font-bold" style={{ color: th.ink }}>
            <T>{s.title}</T>
          </h2>
          {icon && <DynamicIcon name={icon} className="mt-[0.6em] size-[2.4em]" style={{ color: th.accent }} />}
        </div>
      </div>,
    );
  else if (section)
    inner = frame(
      th,
      th.deep,
      <div className="relative flex h-full flex-col justify-center px-[6%]" style={{ color: '#FFFFFF' }}>
        <Decor pool={pool} n={n} at="section" color={th.faint} opacity={0.3} />
        <span className="text-[6em] leading-none font-black" style={{ color: th.faint }}>
          {num(section)}
        </span>
        <span className="my-[0.8em] h-[0.25em] w-[4em] rounded-full" style={{ background: '#FFFFFF99' }} />
        <h2 className="slide-head text-[3em] leading-tight font-bold">
          <T>{s.title}</T>
        </h2>
      </div>,
    );
  else
    inner = frame(
      th,
      th.bg,
      <>
        {/* the two circles are classic's; the other looks have their own background (lines, grid, dots, chalk, glow: index.css) */}
        {variant === 0 && classic && <span className="absolute -top-[30%] -right-[12%] aspect-square w-[45%] rounded-full" style={{ background: th.soft }} />}
        {variant === 1 && deck.style !== 'notebook' && deck.style !== 'chalkboard' && <span className="absolute inset-y-0 left-0 w-[1.2%]" style={{ background: th.accent }} />}
        {variant === 2 && classic && <span className="absolute -bottom-[35%] -left-[10%] aspect-square w-[40%] rounded-full" style={{ background: th.soft }} />}
        <Decor pool={pool} n={n} at="content" color={th.accent} opacity={0.16} />
        <div className="relative z-10 flex h-full flex-col px-[6%] pt-[4.5%] pb-[3%]">
          <div className="mb-[1.2em] flex items-center gap-[0.7em]">
            {icon && (
              <span className="flex size-[2.2em] shrink-0 items-center justify-center rounded-[0.5em]" style={{ background: th.soft, color: th.accent }}>
                <DynamicIcon name={icon} className="size-[1.3em]" />
              </span>
            )}
            <div>
              <h2 className="slide-head text-[2.1em] leading-tight font-bold" style={{ color: th.ink }}>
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
            {!brand && <span>{n + 1}</span>}
          </div>
        </div>
      </>,
    );

  return (
    <div ref={ref} className={cn('select-none', className)} data-look={deck.style ?? 'classic'}
      style={{ containerType: 'inline-size', aspectRatio: '16 / 9', overflow: 'hidden', ['--mark' as string]: look.mark || markOf(th), ['--accent' as string]: th.accent, ['--ink' as string]: th.ink, ['--slide-head' as string]: look.head || 'inherit', ...style }}
    >
      <div className="relative size-full" style={{ fontSize: '1.9cqw', fontFamily: look.font || undefined }}>
        {inner}
        {brand && n > 0 && (
          // a light pill, to read on any slide's colours
          <span className="absolute right-[5.5%] bottom-[2.4%] z-30 flex items-center gap-[0.35em] rounded-full bg-white/85 py-[0.2em] pr-[0.7em] pl-[0.25em] text-[0.7em] font-semibold text-[#1f2937] shadow-sm">
            <img src="/logo/logo.png" alt="" className="size-[1.7em]" />
            Trev LLM
          </span>
        )}
      </div>
    </div>
  );
});

// A video's last scene (client pages/VideoFramesPage.tsx), in the deck's colours: the logo pops in, "Trev LLM" rises
// letter by letter under it, sparks fly. Its CSS animations (index.css: outro-*) run on one clock from 0, which the
// server's headless browser steps through frame by frame (server chat/video-render.ts), so it is made, not recorded.
export function VideoOutro({ deck }: { deck: DeckView }) {
  const look = lookOf(deck);
  const th = look.theme ?? themeOf(deck.theme, deck.title);
  const word = 'Trev LLM';
  const sparks = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * 2 * Math.PI;
    return { dx: `${Math.cos(a) * 9}em`, dy: `${Math.sin(a) * 7}em`, delay: 0.55 + (i % 3) * 0.05 };
  });
  const anim = (name: string, s: number, d: number, extra = '') => ({ animation: `${name} ${s}s cubic-bezier(.2,.8,.2,1) ${d}s both ${extra}` });
  return (
    <div className="select-none" style={{ containerType: 'inline-size', aspectRatio: '16 / 9', overflow: 'hidden' }}>
      <div className="relative flex size-full flex-col items-center justify-center" style={{ fontSize: '1.9cqw', background: `radial-gradient(circle at 50% 42%, ${th.soft}, ${th.bg} 70%)`, fontFamily: look.head || look.font || undefined }}>
        {/* rings that spread from the logo as it lands */}
        {[0.5, 0.75].map((d) => (
          <span key={d} className="absolute top-[38%] left-1/2 size-[12em] rounded-full border-[0.25em]" style={{ borderColor: th.accent, ...anim('outro-ring', 1.3, d) }} />
        ))}
        {sparks.map((p, i) => (
          <span key={i} className="absolute top-[38%] left-1/2 text-[1.6em]" style={{ color: i % 2 ? th.accent : '#F5B800', ['--dx' as string]: p.dx, ['--dy' as string]: p.dy, ...anim('outro-spark', 1.1, p.delay) }}>
            ✦
          </span>
        ))}
        <div style={anim('outro-pop', 0.75, 0.45)}>
          <img src="/logo/logo.png" alt="" className="size-[12em]" style={anim('outro-float', 2.4, 1.3, 'infinite')} />
        </div>
        <p className="mt-[0.4em] flex text-[4.6em] leading-none font-black tracking-tight" style={{ color: th.ink }}>
          {[...word].map((ch, i) => (
            <span key={i} className="inline-block whitespace-pre" style={{ ...anim('outro-rise', 0.55, 1.15 + i * 0.07), color: i >= 5 ? th.accent : undefined }}>
              {ch}
            </span>
          ))}
        </p>
        <span className="mt-[0.7em] h-[0.3em] w-[9em] origin-center rounded-full" style={{ background: th.accent, ...anim('outro-wipe', 0.6, 1.85) }} />
      </div>
    </div>
  );
}
