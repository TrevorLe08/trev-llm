import { forwardRef, Fragment, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { DynamicIcon, iconNames, type IconName } from 'lucide-react/dynamic';
import type { SlideItem, StudioSlide } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Tex } from '@/components/ui-intelligent/Tex.tsx';
import './slides.css';

// A slide of a deck drawn as HTML, so its maths shows as KaTeX draws it. Its look is a set of CSS variables
// (slides.css), its layout what the slide's content or its Layout: line asks for (server chat/office.ts layoutOf).
// c: the look's main colours, for what is drawn outside a slide (Studio's style picker, a video's last scene).
export const LOOKS = {
  whiteboard: { label: 'Whiteboard', hint: 'Hand-drawn on a white grid, like a teacher at a board', c: { bg: '#fbfaf6', ink: '#1f2937', accent: '#2563eb', soft: '#eef2ff' } },
  warm: { label: 'Warm', hint: 'Cosy orange and cream', c: { bg: '#fdf1de', ink: '#5b3415', accent: '#e0702a', soft: '#fbe2c0' } },
  fresh: { label: 'Fresh', hint: 'Light mint and sky blue', c: { bg: '#f4fbf7', ink: '#173f35', accent: '#239a74', soft: '#dff3ea' } },
  pastel: { label: 'Pastel', hint: 'Soft pink and lavender, friendly', c: { bg: '#fff7fb', ink: '#4a3b5c', accent: '#ec4899', soft: '#fdeaf5' } },
  earthy: { label: 'Earthy', hint: 'Muted sage and terracotta, calm', c: { bg: '#f1ece4', ink: '#3b3a36', accent: '#6f8566', soft: '#e4ddd1' } },
  bold: { label: 'Bold', hint: 'Thick outlines, hard shadows, bright colours', c: { bg: '#fffaf0', ink: '#111111', accent: '#ff4d2e', soft: '#fff1c2' } },
  swiss: { label: 'Swiss', hint: 'Black type and one blue on a precise grid', c: { bg: '#f6f5f1', ink: '#141414', accent: '#0038b8', soft: '#e9e8e3' } },
  neon: { label: 'Neon', hint: 'Dark navy with glowing cyan', c: { bg: '#0a0f1f', ink: '#e2e8f0', accent: '#22d3ee', soft: '#16203a' } },
  blueprint: { label: 'Blueprint', hint: 'A white grid on blueprint blue', c: { bg: '#0f3b6b', ink: '#eaf3ff', accent: '#ffd166', soft: '#164a80' } },
  chalk: { label: 'Chalkboard', hint: 'Chalk on a green board', c: { bg: '#243b30', ink: '#f1f5e9', accent: '#fde68a', soft: '#30493d' } },
} as const;
export type Look = keyof typeof LOOKS;
// the looks decks had before (saved decks and options keep them): the one each became; none: picked from the title
const OLD: Record<string, Look> = { classic: 'fresh', editorial: 'warm', pop: 'bold', chalkboard: 'chalk', notebook: 'whiteboard', minimal: 'swiss', glass: 'pastel' };
export const lookName = (style: string | undefined, title = ''): Look => {
  if (style && style in LOOKS) return style as Look;
  if (style && OLD[style]) return OLD[style];
  const names = Object.keys(LOOKS) as Look[];
  return names[[...title].reduce((n, ch) => n + ch.charCodeAt(0), 0) % names.length];
};

export interface DeckView {
  title: string;
  subtitle?: string;
  theme?: string; // the .pptx's colours (server chat/slides.ts THEMES); the slides here have their look's
  slides: StudioSlide[];
  style?: string; // its look (LOOKS)
  pictures?: string; // where its drawn pictures are: <pictures>/picture/<slide index> (a Studio output's API path)
  icons?: string[]; // lucide icons on its subject (the Markdown's Icons: line)
}

// Text with its maths, and ==key words== marked like a highlighter. A mark hugs its words: the == operator of code
// ("use == for C strings? No: strcmp == 0") has spaces round it and is left as text.
const MARK = /(?<![=!<>])==(?=[^\s=])([^=\n]*?[^\s=])==(?!=)/;
const T = ({ children }: { children: string }) => (
  <>
    {children.split(MARK).map((part, i) =>
      i % 2 ? (
        <mark key={i}>
          <Tex text={part} />
        </mark>
      ) : (
        part && <Tex key={i} text={part} />
      ),
    )}
  </>
);
const pad = (n: number) => String(n).padStart(2, '0');
const isKey = (x: SlideItem) => MARK.test(x.head + x.text);
const isQuestion = (s: StudioSlide) => !s.body && !s.bullets.length && /\?\s*$/.test(s.title);
const LUCIDE = new Set<string>(iconNames);
const known = (x?: string): x is IconName => !!x && LUCIDE.has(x); // a name the model made up is left out, not an error
const Ico = ({ name, className, style }: { name?: string; className?: string; style?: CSSProperties }) => (known(name) ? <DynamicIcon name={name} className={cn('ico', className)} style={style} aria-hidden /> : null);
const Arrow = ({ down }: { down?: boolean }) => (
  <svg className="arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden style={down ? { transform: 'rotate(90deg)', width: '1.6em', height: '1.6em' } : undefined}>
    <path d="M4 12h15M13 6l6 6-6 6" />
  </svg>
);
// an item's bold head and its line under it
const Head = ({ x, size = 1.5, text = 1.2 }: { x: SlideItem; size?: number; text?: number }) => (
  <>
    {x.head && (
      <b style={{ fontSize: `${size}em`, lineHeight: 1.2, display: 'block' }}>
        <T>{x.head}</T>
      </b>
    )}
    {x.text && (
      <p className="muted" style={{ fontSize: `${text}em`, lineHeight: 1.35, marginTop: x.head ? '.25em' : 0 }}>
        <T>{x.text}</T>
      </p>
    )}
  </>
);

// The content of a slide, its text made smaller until it fits (a long table or sentence would run off the slide).
function Fit({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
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
    <div ref={box} className={cn('body', className)} style={{ overflow: 'hidden', ...style }}>
      {children}
    </div>
  );
}

// A box at the slide's foot: a hint, the usual mistake, or a question to think about.
const CALLOUT = { tip: { icon: 'lightbulb', c: '#2563eb' }, warning: { icon: 'triangle-alert', c: '#dc2626' }, think: { icon: 'circle-help', c: '#7c3aed' } } as const;
const Callout = ({ k, text }: { k: keyof typeof CALLOUT; text: string }) => {
  const c = CALLOUT[k] ?? CALLOUT.tip;
  return (
    <div className="callout" style={{ ['--c' as string]: c.c }}>
      <span className="dot">
        <DynamicIcon name={c.icon} style={{ width: '1.1em', height: '1.1em' }} />
      </span>
      <span style={{ minWidth: 0 }}>
        <T>{text}</T>
      </span>
    </div>
  );
};

// ---------- the layouts of a content slide's body ----------

const cardsOf = (items: SlideItem[], numbered: boolean) => (
  <div className="row grow" style={{ alignItems: 'center' }}>
    <div className="row grow" style={{ alignItems: 'stretch' }}>
    {items.map((x, i) => (
      <div key={i} className={cn('card grow', isKey(x) && 'hl')} style={{ padding: '1.2em' }}>
        {numbered ? <span className="num">{i + 1}</span> : <Ico name={x.icon} style={{ color: 'var(--accent)', width: '2em', height: '2em' }} />}
        <div style={{ marginTop: '.6em' }}>
          <Head x={x} size={1.7} />
        </div>
      </div>
    ))}
    </div>
  </div>
);

function Timeline({ items }: { items: SlideItem[] }) {
  const w = `${Math.min(22, 92 / items.length)}%`;
  return (
    <div className="grow col" style={{ justifyContent: 'center', gap: '.5em' }}>
      <div className="tl-row">
        {items.map((x, i) => (
          <div key={i} style={{ width: w, fontSize: '2.4em', fontWeight: 800, color: isKey(x) ? 'var(--accent)' : undefined }}>
            <T>{x.head || String(i + 1)}</T>
          </div>
        ))}
      </div>
      <div className="tl-row tl-track">
        {items.map((x, i) => (
          <div key={i} className="center" style={{ width: w, position: 'relative' }}>
            <span className="num" style={isKey(x) ? { width: '1.9em', height: '1.9em', boxShadow: '0 0 0 .3em var(--hl)' } : { width: '1.3em', height: '1.3em' }} />
          </div>
        ))}
      </div>
      <div className="tl-row" style={{ alignItems: 'flex-start' }}>
        {items.map((x, i) => (
          <p key={i} style={{ width: w, fontSize: '1.35em', lineHeight: 1.35 }}>
            <T>{x.text}</T>
          </p>
        ))}
      </div>
    </div>
  );
}

// the stops of a winding road, the one with ==…== where the learner is
function Roadmap({ items }: { items: SlideItem[] }) {
  const n = items.length;
  const pts = items.map((_, i) => ({ x: 60 + (880 * i) / (n - 1), y: i % 2 ? 80 : 200 }));
  const d = pts.map((p, i) => (i ? `C ${pts[i - 1].x + (p.x - pts[i - 1].x) / 2.2} ${pts[i - 1].y}, ${p.x - (p.x - pts[i - 1].x) / 2.2} ${p.y}, ${p.x} ${p.y}` : `M ${p.x} ${p.y}`)).join(' ');
  return (
    <div className="grow" style={{ position: 'relative', marginTop: '.6em' }}>
      <svg viewBox="0 0 1000 300" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-hidden>
        <path d={d} fill="none" style={{ stroke: 'var(--soft)', strokeWidth: 30, strokeLinecap: 'round' }} />
        <path d={d} fill="none" vectorEffect="non-scaling-stroke" style={{ stroke: 'var(--accent)', strokeWidth: 3, strokeDasharray: '12 10' }} />
      </svg>
      {items.map((x, i) => {
        const p = pts[i];
        const left = `${p.x / 10}%`;
        const top = `${p.y / 3}%`;
        const end = i === 0 ? 'left' : i === n - 1 ? 'right' : 'center';
        return (
          <div key={i}>
            <span className="num" style={{ position: 'absolute', left, top, transform: 'translate(-50%,-50%)', ...(isKey(x) && { width: '3em', height: '3em', fontSize: '1.1em', boxShadow: '0 0 0 .3em var(--hl)' }) }}>
              {i + 1}
            </span>
            <div
              style={{
                position: 'absolute',
                width: '11em',
                fontSize: '1.2em',
                lineHeight: 1.3,
                textAlign: end,
                ...(end === 'left' ? { left: `calc(${left} - 1.2em)` } : end === 'right' ? { right: `calc(${100 - p.x / 10}% - 1.2em)` } : { left, transform: 'translateX(-50%)' }),
                ...(p.y > 150 ? { top: `calc(${top} + 1.9em)` } : { bottom: `calc(${100 - p.y / 3}% + 1.7em)` }),
              }}
            >
              {x.head && (
                <b style={{ display: 'block' }}>
                  <T>{x.head}</T>
                </b>
              )}
              {x.text && (
                <span className="muted">
                  <T>{x.text}</T>
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// steps around a ring, each arrow to the next, the last back to the first
function Cycle({ items }: { items: SlideItem[] }) {
  const n = items.length;
  const at = (i: number) => (-Math.PI / 2 + (2 * Math.PI * i) / n);
  const R = 120; // in a 400 x 300 box centred at 200, 150
  const gap = 0.42; // radians left clear at each box
  const pt = (a: number) => `${200 + R * Math.cos(a)} ${150 + R * Math.sin(a) * 0.95}`;
  return (
    <div className="grow center">
      <div style={{ position: 'relative', height: '100%', aspectRatio: '4 / 3', maxHeight: '24em' }}>
        <svg viewBox="0 0 400 300" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', color: 'var(--accent)', overflow: 'visible' }} aria-hidden>
          <defs>
            <marker id="ds-ah" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M0 0 L10 5 L0 10 z" fill="currentColor" />
            </marker>
          </defs>
          {items.map((_, i) => (
            <path key={i} d={`M ${pt(at(i) + gap)} A ${R} ${R * 0.95} 0 0 1 ${pt(at(i + 1) - gap)}`} fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" markerEnd="url(#ds-ah)" />
          ))}
        </svg>
        {items.map((x, i) => {
          const a = at(i);
          return (
            <div
              key={i}
              className={cn('card center', isKey(x) && 'hl')}
              style={{ position: 'absolute', left: `${50 + 30 * Math.cos(a)}%`, top: `${50 + 38 * Math.sin(a)}%`, transform: 'translate(-50%,-50%)', width: '11em', padding: '.6em .8em', textAlign: 'center', flexDirection: 'column', fontSize: '.95em' }}
            >
              <Head x={x} size={1.35} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

// a whole in the middle, its parts around it
function Hub({ root, items, icon }: { root: string; items: SlideItem[]; icon?: string }) {
  const left = items.slice(0, Math.ceil(items.length / 2));
  const right = items.slice(left.length);
  const ys = (k: number) => Array.from({ length: k }, (_, i) => (k === 1 ? 50 : 14 + (72 * i) / (k - 1)));
  return (
    <div className="grow" style={{ position: 'relative' }}>
      <svg viewBox="0 0 1000 400" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} aria-hidden>
        <g style={{ stroke: 'var(--accent)', strokeWidth: 3, strokeDasharray: '8 8' }} vectorEffect="non-scaling-stroke">
          {ys(left.length).map((y, i) => (
            <path key={`l${i}`} d={`M500 200 L300 ${y * 4}`} vectorEffect="non-scaling-stroke" />
          ))}
          {ys(right.length).map((y, i) => (
            <path key={`r${i}`} d={`M500 200 L700 ${y * 4}`} vectorEffect="non-scaling-stroke" />
          ))}
        </g>
      </svg>
      <div className="center" style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: '10em', height: '10em', borderRadius: '50%', background: 'var(--accent)', color: 'var(--onNum, var(--bg))', flexDirection: 'column', textAlign: 'center', padding: '1em', fontWeight: 800 }}>
        <Ico name={icon} style={{ width: '2.2em', height: '2.2em' }} />
        <span style={{ fontSize: '1.5em', lineHeight: 1.15 }}>
          <T>{root}</T>
        </span>
      </div>
      {[left, right].map((side, s) =>
        side.map((x, i) => (
          <div key={`${s}${i}`} className={cn('card', isKey(x) && 'hl')} style={{ position: 'absolute', [s ? 'right' : 'left']: '1%', top: `${ys(side.length)[i]}%`, transform: 'translateY(-50%)', width: '31%', padding: '.7em 1em', display: 'flex', gap: '.7em', alignItems: 'center' }}>
            <Ico name={x.icon} style={{ color: 'var(--accent)' }} />
            <div style={{ minWidth: 0 }}>
              <Head x={x} size={1.4} />
            </div>
          </div>
        )),
      )}
    </div>
  );
}

function Tree({ root, items }: { root: string; items: SlideItem[] }) {
  const n = items.length;
  const xs = items.map((_, i) => ((i + 0.5) * 1000) / n);
  return (
    <div className="grow col" style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div className="card" style={{ padding: '.6em 1.6em', fontSize: '1.5em', fontWeight: 700 }}>
        <T>{root}</T>
      </div>
      <svg viewBox="0 0 1000 80" preserveAspectRatio="none" style={{ width: '100%', height: '3.4em' }} aria-hidden>
        <path d={`M500 0 V30 M${xs[0]} 30 H${xs.at(-1)} ${xs.map((x) => `M${x} 30 V80`).join(' ')}`} fill="none" vectorEffect="non-scaling-stroke" style={{ stroke: 'var(--muted)', strokeWidth: 3 }} />
      </svg>
      <div className="row" style={{ width: '97%', gap: '.8em' }}>
        {items.map((x, i) => (
          <div key={i} className={cn('card grow', isKey(x) && 'hl')} style={{ padding: '.8em', textAlign: 'center', background: isKey(x) ? 'var(--soft)' : undefined }}>
            <Ico name={x.icon} style={{ color: 'var(--accent)', margin: '0 auto .3em' }} />
            <Head x={x} size={1.4} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Bento({ items }: { items: SlideItem[] }) {
  const [main, ...rest] = items;
  const cols = rest.length <= 2 ? 1 : 2;
  return (
    <div className="grow" style={{ display: 'grid', gridTemplateColumns: `1.4fr repeat(${cols}, 1fr)`, gridTemplateRows: '1fr 1fr', gap: '.8em' }}>
      <div className={cn('card', isKey(main) && 'hl')} style={{ gridRow: 'span 2', padding: '1.2em', background: 'var(--soft)', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <Ico name={main.icon} style={{ width: '2.6em', height: '2.6em', color: 'var(--accent)' }} />
        <div style={{ marginTop: '.5em' }}>
          <Head x={main} size={2.2} text={1.45} />
        </div>
      </div>
      {rest.map((x, i) => (
        <div key={i} className={cn('card', isKey(x) && 'hl')} style={{ padding: '1em', gridColumn: rest.length === 3 && i === 0 ? 'span 2' : undefined, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <Ico name={x.icon} style={{ color: 'var(--accent)' }} />
          <div style={{ marginTop: '.3em' }}>
            <Head x={x} size={1.35} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Icons({ items }: { items: SlideItem[] }) {
  const cols = items.length === 4 ? 2 : 3;
  return (
    <div className="grow" style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: '.9em', alignContent: 'center' }}>
      {items.map((x, i) => (
        <div key={i} className={cn('card', isKey(x) && 'hl')} style={{ padding: '.9em 1.1em', display: 'flex', gap: '.9em', alignItems: 'center' }}>
          <div className="center" style={{ width: '3.4em', height: '3.4em', borderRadius: '1em', background: isKey(x) ? 'var(--accent)' : 'var(--soft)', flexShrink: 0 }}>
            <Ico name={x.icon ?? 'sparkles'} style={{ color: isKey(x) ? 'var(--bg)' : 'var(--accent)', width: '1.8em', height: '1.8em' }} />
          </div>
          <div style={{ minWidth: 0 }}>
            <Head x={x} size={1.45} />
          </div>
        </div>
      ))}
    </div>
  );
}

// layers, the first item on top; the bottom one is the foundation
function Stack({ items }: { items: SlideItem[] }) {
  const n = items.length;
  return (
    <div className="grow col" style={{ alignItems: 'center', justifyContent: 'center', gap: '.45em' }}>
      {items.map((x, i) => {
        const base = i === n - 1;
        return (
          <div key={i} className={cn('card center', isKey(x) && 'hl')} style={{ width: `${46 + (54 * i) / (n - 1)}%`, padding: '.6em 1em', gap: '.8em', background: base ? 'var(--accent)' : isKey(x) ? 'var(--soft)' : undefined, color: base ? 'var(--onNum, var(--bg))' : undefined }}>
            <b style={{ fontSize: '1.3em' }}>
              <T>{x.head || x.text}</T>
            </b>
            {x.head && x.text && (
              <span style={{ fontSize: '1.1em', opacity: 0.8 }}>
                <T>{x.text}</T>
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Matrix({ items }: { items: SlideItem[] }) {
  return (
    <div className="grow" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr', gap: '.7em' }}>
      {items.map((x, i) => (
        <div key={i} className={cn('card col', isKey(x) && 'hl')} style={{ padding: '1em', justifyContent: 'center', background: isKey(x) ? 'var(--soft)' : undefined }}>
          <Ico name={x.icon} style={{ color: 'var(--accent)' }} />
          <Head x={x} size={1.8} text={1.45} />
        </div>
      ))}
    </div>
  );
}

const value = (x: string) => Number(/-?\d+(?:[.,]\d+)?/.exec(x)?.[0].replace(',', '.')) || 0;

// bars of real figures; the highlighted one (or the biggest) in the accent
function Chart({ items }: { items: SlideItem[] }) {
  const max = Math.max(...items.map((x) => value(x.head)), 1);
  const top = items.some(isKey) ? items.findIndex(isKey) : items.findIndex((x) => value(x.head) === max);
  return (
    <div className="row grow" style={{ alignItems: 'flex-end', gap: items.length > 5 ? '1em' : '2.4em', padding: '1em 2em 0' }}>
      {items.map((x, i) => (
        <div key={i} className="grow col" style={{ alignItems: 'center', justifyContent: 'flex-end', height: '100%', textAlign: 'center' }}>
          <b style={{ fontSize: '1.8em', color: i === top ? 'var(--accent)' : undefined }}>
            <T>{x.head}</T>
          </b>
          <div style={{ width: '100%', height: `${Math.max(3, (70 * value(x.head)) / max)}%`, background: i === top ? 'var(--accent)' : 'var(--accent2)', opacity: i === top ? 1 : 0.55, borderRadius: '.4em .4em 0 0' }} />
          <span style={{ fontSize: '1.2em', marginTop: '.4em', lineHeight: 1.25 }}>
            <T>{x.text}</T>
          </span>
        </div>
      ))}
    </div>
  );
}

// the shares of one whole, as one bar cut into parts
function Parts({ items }: { items: SlideItem[] }) {
  const fills = ['var(--accent)', 'var(--accent2)', 'var(--warn)', 'var(--muted)', 'var(--ink)'];
  return (
    <div className="grow col" style={{ justifyContent: 'center' }}>
      <div className="row" style={{ gap: 0, minHeight: '9em' }}>
        {items.map((x, i) => (
          <div
            key={i}
            className="center col"
            style={{ flex: Math.max(value(x.head), 0.0001), minWidth: '4em', padding: '1em .4em', background: fills[i % fills.length], color: 'var(--bg)', textAlign: 'center', borderRadius: i === 0 ? '.6em 0 0 .6em' : i === items.length - 1 ? '0 .6em .6em 0' : 0, outline: isKey(x) ? '.22em solid var(--hl)' : undefined, zIndex: isKey(x) ? 1 : undefined }}
          >
            <b style={{ fontSize: '1.7em' }}>
              <T>{x.text || x.head}</T>
            </b>
            {x.text && (
              <span style={{ fontSize: '1.3em', opacity: 0.85 }}>
                <T>{x.head}</T>
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// a chain of items for each state; what the second adds is highlighted, what it drops is struck out
function Change({ cols }: { cols: { heading: string; items: string[] }[] }) {
  const [a, b] = cols;
  const chain = (c: typeof a, other: string[], after: boolean) => (
    <div className="row" style={{ alignItems: 'center', gap: '.5em', flexWrap: 'wrap' }}>
      {c.items.map((x, i) => {
        const odd = !other.includes(x);
        return (
          <div key={i} className="row" style={{ alignItems: 'center', gap: '.5em' }}>
            {i > 0 && <Arrow />}
            <span className="card" style={{ padding: '.5em 1em', fontSize: '1.3em', fontWeight: 600, background: odd && after ? 'var(--accent)' : undefined, color: odd && after ? 'var(--onNum, var(--bg))' : undefined, textDecoration: odd && !after ? 'line-through' : undefined, opacity: odd && !after ? 0.6 : 1 }}>
              <T>{x}</T>
            </span>
          </div>
        );
      })}
    </div>
  );
  return (
    <div className="grow" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gridTemplateRows: '1fr 1fr', alignItems: 'center', gap: '.6em 1.4em' }}>
      <span className="pill" style={{ fontSize: '1.3em', fontWeight: 700, justifySelf: 'start' }}>
        <T>{a.heading}</T>
      </span>
      {chain(a, b.items, false)}
      <span className="pill" style={{ fontSize: '1.3em', fontWeight: 700, justifySelf: 'start', background: 'var(--accent)', color: 'var(--onNum, var(--bg))' }}>
        <T>{b.heading}</T>
      </span>
      {chain(b, a.items, true)}
    </div>
  );
}

function Venn({ cols }: { cols: { heading: string; items: string[] }[] }) {
  const part = (c: (typeof cols)[number], left: string, shared?: boolean) => (
    <div className="venn-text" style={{ left, width: shared ? '7.5em' : '9em' }}>
      <b style={shared ? { fontSize: '1.1em', letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--muted)' } : { fontSize: '1.6em' }}>
        <T>{c.heading}</T>
      </b>
      {c.items.slice(0, 3).map((x, i) => (
        <p key={i} style={{ fontSize: '1.15em', lineHeight: 1.3 }}>
          <T>{x}</T>
        </p>
      ))}
    </div>
  );
  return (
    <div className="grow" style={{ position: 'relative' }}>
      <div className="venn" style={{ left: 'calc(50% - 7.5em)', background: 'color-mix(in srgb, var(--accent2) 16%, transparent)', borderColor: 'var(--accent2)' }} />
      <div className="venn" style={{ left: 'calc(50% + 7.5em)', background: 'color-mix(in srgb, var(--accent) 16%, transparent)', borderColor: 'var(--accent)' }} />
      {part(cols[0], 'calc(50% - 12em)')}
      {part(cols[1], '50%', true)}
      {part(cols[2], 'calc(50% + 12em)')}
    </div>
  );
}

function Quiz({ items, code, flip }: { items: SlideItem[]; code?: string; flip: boolean }) {
  const right = (x: SlideItem) => /✓\s*$/.test(x.text || x.head);
  const twoCols = !code && items.length >= 4;
  return (
    <div className={cn('row grow', flip && 'flip')} style={{ alignItems: 'center', gap: '1.6em' }}>
      {code && (
        <pre className="code" style={{ flex: 1.15, minWidth: 0, fontSize: `${Math.min(1.35, 16 / Math.max(...code.split('\n').map((l) => l.length), 1) * 2.2)}em` }}>
          {code}
        </pre>
      )}
      <div className="grow" style={{ display: 'grid', gridTemplateColumns: twoCols ? '1fr 1fr' : '1fr', alignContent: 'center', gap: '.8em' }}>
        {items.map((x, i) => (
          <div key={i} className={cn('card', right(x) && 'hl')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', textAlign: 'left', padding: '.85em 1.1em', gap: '.75em', fontSize: code ? '1.25em' : '1.35em', fontWeight: 700, background: right(x) ? 'var(--soft)' : undefined }}>
            <span className="pill" style={{ flexShrink: 0, ...(right(x) ? { background: 'var(--accent)', color: 'var(--onNum, var(--bg))' } : undefined) }}>
              {'ABCD'[i]}
            </span>
            <span style={{ minWidth: 0 }}>
              <T>{[x.head, x.text].filter(Boolean).join(' ')}</T>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Takeaways({ items }: { items: SlideItem[] }) {
  return (
    <div className="row grow" style={{ gap: '1.4em', alignItems: 'flex-start', marginTop: '1em' }}>
      {items.map((x, i) => (
        <div key={i} className="grow" style={{ borderTop: '.25em solid var(--accent)', paddingTop: '.8em' }}>
          <div style={{ fontSize: '5em', fontWeight: 900, lineHeight: 1, color: 'var(--accent)' }}>{i + 1}</div>
          <p style={{ fontSize: '1.5em', lineHeight: 1.4, marginTop: '.3em' }}>
            {x.head && (
              <b style={{ display: 'block', marginBottom: '.2em' }}>
                <T>{x.head}</T>
              </b>
            )}
            <T>{x.text}</T>
          </p>
        </div>
      ))}
    </div>
  );
}

// A source's own figure (server slides.ts isFigure), not a drawn picture: shown whole on white, never cut to the box.
const figure = (scene?: string): CSSProperties | undefined => (/^\s*(source|page):/i.test(scene ?? '') ? { objectFit: 'contain', background: '#fff' } : undefined);

function Pictures({ items, urls, scenes }: { items: SlideItem[]; urls: (string | null)[]; scenes: (string | undefined)[] }) {
  return (
    <div className="grow" style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, 1fr)`, gap: '1.2em', alignContent: 'center' }}>
      {items.map((x, i) => (
        <div key={i} className="col" style={{ gap: '.4em' }}>
          <div className={cn('slot card', isKey(x) && 'hl')} style={{ aspectRatio: '4 / 3' }}>
            {urls[i] ? <img src={urls[i]!} alt="" style={figure(scenes[i])} /> : <div className="center" style={{ height: '100%' }}><Ico name={x.icon ?? 'image'} style={{ width: '3em', height: '3em', color: 'var(--muted)' }} /></div>}
          </div>
          <Head x={x} size={1.45} />
        </div>
      ))}
    </div>
  );
}

// a table: ✓ and ✗ cells as good and bad marks, a row with ==…== in it picked out
function Table({ rows }: { rows: string[][] }) {
  const cell = (c: string) => {
    const m = /^([✓✔✗✘])\s*(.*)$/.exec(c);
    if (!m) return <T>{c}</T>;
    const good = m[1] === '✓' || m[1] === '✔';
    return (
      <span className={cn('score', good ? 'good' : 'bad')}>
        {good ? '✓' : '✗'} <T>{m[2]}</T>
      </span>
    );
  };
  return (
    <div className="grow center">
      <table className="sc" style={{ fontSize: rows.length > 6 ? '1.05em' : '1.25em' }}>
        <thead>
          <tr>
            {rows[0]?.map((c, i) => (
              <th key={i}>
                <T>{c}</T>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(1).map((r, k) => (
            <tr key={k} className={cn(r.some((c) => MARK.test(c)) && 'key')}>
              {r.map((c, i) => (
                <td key={i} style={i ? undefined : { fontWeight: 600 }}>
                  {cell(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// code as it is written; notes beside it, a note headed by a line number marks that line
function Code({ text, notes, flip }: { text: string; notes?: SlideItem[]; flip: boolean }) {
  const lines = text.split('\n');
  const marked = new Set((notes ?? []).map((x) => Number(x.head)).filter(Number.isInteger));
  const size = Math.min(1.45, 16 / Math.max(lines.length, 1), (notes?.length ? 36 : 64) / Math.max(...lines.map((l) => l.length), 1));
  return (
    <div className={cn('row grow', flip && 'flip')} style={{ alignItems: 'center', gap: '1.6em' }}>
      <pre className="code" style={{ flex: 1.3, fontSize: `${size}em` }}>
        {lines.map((l, i) => (
          <span key={i} className={cn('line', marked.has(i + 1) && 'on')}>
            {l || ' '}
          </span>
        ))}
      </pre>
      {!!notes?.length && (
        <div className="grow col" style={{ gap: '1em' }}>
          {notes.map((x, i) => (
            <div key={i} className="card" style={{ padding: '.8em 1.1em', borderLeft: marked.has(Number(x.head)) ? '.4em solid #facc15' : undefined }}>
              {Number.isInteger(Number(x.head)) ? (
                <p style={{ fontSize: '1.25em', lineHeight: 1.35 }}>
                  <span className="pill mono" style={{ marginRight: '.5em', fontSize: '.85em' }}>
                    {x.head}
                  </span>
                  <T>{x.text}</T>
                </p>
              ) : (
                <Head x={x} size={1.25} />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Body({ s, flip }: { s: StudioSlide; flip: boolean }) {
  const b = s.body;
  if (b?.k === 'items') {
    const it = b.items;
    switch (s.layout) {
      case 'agenda':
        return cardsOf(it, true);
      case 'timeline':
        return <Timeline items={it} />;
      case 'roadmap':
        return <Roadmap items={it} />;
      case 'cycle':
        return <Cycle items={it} />;
      case 'hub':
        return <Hub root={b.root ?? ''} items={it} icon={s.icon} />;
      case 'tree':
        return <Tree root={b.root ?? ''} items={it} />;
      case 'bento':
        return <Bento items={it} />;
      case 'stack':
        return <Stack items={it} />;
      case 'matrix':
        return <Matrix items={it} />;
      case 'chart':
        return <Chart items={it} />;
      case 'parts':
        return <Parts items={it} />;
      case 'quiz':
        return <Quiz items={it} code={b.code} flip={flip} />;
      case 'takeaways':
        return <Takeaways items={it} />;
      default:
        return <Icons items={it} />;
    }
  }
  if (b?.k === 'columns' && s.layout === 'change') return <Change cols={b.cols} />;
  if (b?.k === 'columns' && s.layout === 'venn') return <Venn cols={b.cols} />;
  if (b?.k === 'columns')
    return (
      <div className="grow col" style={{ justifyContent: 'center' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: b.cols.length === 2 ? '1fr auto 1fr' : `repeat(${b.cols.length}, 1fr)`,
            alignItems: 'stretch',
            gap: b.cols.length === 2 ? '1em' : '1.1em',
          }}
        >
          {b.cols.map((c, i) => (
            <Fragment key={i}>
              {i === 1 && b.cols.length === 2 && (
                <div className="center">
                  <span className="num" style={{ width: '2.8em', height: '2.8em', fontSize: '1.05em' }}>
                    VS
                  </span>
                </div>
              )}
              <div className={cn('card', MARK.test(c.heading) && 'hl')} style={{ padding: '1em 1.25em', minWidth: 0 }}>
                <h3 style={{ fontSize: '1.55em', fontWeight: 700, marginBottom: '.45em', lineHeight: 1.2 }}>
                  <T>{c.heading}</T>
                </h3>
                {c.items.map((x, k) => (
                  <p key={k} style={{ fontSize: '1.35em', lineHeight: 1.45, display: 'flex', gap: '.45em' }}>
                    <span style={{ color: 'var(--accent)', flexShrink: 0 }}>▸</span>
                    <span style={{ minWidth: 0 }}>
                      <T>{x}</T>
                    </span>
                  </p>
                ))}
              </div>
            </Fragment>
          ))}
        </div>
      </div>
    );
  if (b?.k === 'steps') {
    const down = b.items.length > 4 || b.items.some((x) => x.length > 60);
    if (down)
      return (
        <ol className="grow col" style={{ justifyContent: 'center', gap: '.8em' }}>
          {b.items.map((x, i) => (
            <li key={i} className="row" style={{ alignItems: 'center', gap: '1em' }}>
              <span className="num">{i + 1}</span>
              <span style={{ fontSize: '1.4em', lineHeight: 1.35 }}>
                <T>{x}</T>
              </span>
            </li>
          ))}
        </ol>
      );
    return (
      <div className="row grow" style={{ alignItems: 'center', gap: '.6em' }}>
        {b.items.map((x, i) => (
          <div key={i} className="row grow" style={{ alignItems: 'center', gap: '.6em' }}>
            {i > 0 && <Arrow />}
            <div className={cn('card grow', MARK.test(x) && 'hl')} style={{ padding: '1.2em', alignSelf: 'stretch' }}>
              <span className="num">{i + 1}</span>
              <p style={{ fontSize: '1.45em', lineHeight: 1.3, marginTop: '.5em', fontWeight: 600 }}>
                <T>{x}</T>
              </p>
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (b?.k === 'quote') {
    // a formula alone is shown as one, upright and centred, not as a quotation
    if (/\$/.test(b.text) && b.text.replace(/\$\$?[^$]+\$\$?/g, '').replace(/[\s=+\-−,.:;]/g, '').length < 6)
      return (
        <div className="grow center">
          <div className="card" style={{ padding: '1.4em 2em', fontSize: '2em', whiteSpace: 'nowrap', borderLeft: '.3em solid var(--accent)' }}>
            <T>{b.text}</T>
          </div>
        </div>
      );
    return (
      <figure className="grow col" style={{ justifyContent: 'center', padding: '0 6%' }}>
        <span style={{ fontSize: '6em', lineHeight: 0.6, fontWeight: 800, color: 'var(--accent)', opacity: 0.5 }}>“</span>
        <blockquote style={{ fontSize: '2.2em', lineHeight: 1.3, fontWeight: 500, fontStyle: 'italic' }}>
          <T>{b.text}</T>
        </blockquote>
        {b.by && (
          <figcaption className="muted" style={{ marginTop: '.8em', fontSize: '1.2em' }}>
            — {b.by}
          </figcaption>
        )}
      </figure>
    );
  }
  if (b?.k === 'stats') {
    if (b.items.length === 1)
      return (
        <div className="grow center col" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '9em', fontWeight: 900, lineHeight: 1, color: 'var(--accent)', whiteSpace: 'nowrap' }}>
            <T>{b.items[0].value}</T>
          </div>
          <p style={{ fontSize: '1.7em', marginTop: '.3em', maxWidth: '80%' }}>
            <T>{b.items[0].label}</T>
          </p>
        </div>
      );
    const size = (v: string) => (v.length <= 4 ? 4 : v.length <= 7 ? 3 : 2.2);
    return (
      <div className="row grow" style={{ alignItems: 'center' }}>
        {b.items.map((x, i) => (
          <div key={i} className="card grow" style={{ padding: '1.2em', textAlign: 'center' }}>
            <div style={{ fontSize: `${size(x.value)}em`, fontWeight: 900, lineHeight: 1, color: 'var(--accent)', whiteSpace: 'nowrap' }}>
              <T>{x.value}</T>
            </div>
            <p className="muted" style={{ fontSize: '1.25em', marginTop: '.5em' }}>
              <T>{x.label}</T>
            </p>
          </div>
        ))}
      </div>
    );
  }
  if (b?.k === 'table') return <Table rows={b.rows} />;
  if (b?.k === 'code') return <Code text={b.text} notes={b.notes} flip={flip} />;
  // one sentence alone: a statement, big
  if (s.bullets.length === 1)
    return (
      <p className="grow center" style={{ justifyContent: 'flex-start', fontSize: '2.4em', lineHeight: 1.3, fontWeight: 700 }}>
        <span>
          <T>{s.bullets[0]}</T>
        </span>
      </p>
    );
  if (s.bullets.length >= 2 && s.bullets.length <= 4 && s.bullets.every((x) => x.length <= 110)) return cardsOf(s.bullets.map((text) => ({ head: '', text })), true);
  return (
    <ul className="grow col" style={{ justifyContent: 'center', gap: '.7em' }}>
      {s.bullets.map((x, i) => (
        <li key={i} className="row" style={{ alignItems: 'baseline', gap: '.7em', fontSize: '1.4em', lineHeight: 1.35 }}>
          <span style={{ width: '.45em', height: '.45em', borderRadius: '50%', background: 'var(--accent)', flexShrink: 0, transform: 'translateY(-.15em)' }} />
          <span>
            <T>{x}</T>
          </span>
        </li>
      ))}
    </ul>
  );
}

const Title = ({ s, big }: { s: StudioSlide; big?: boolean }) => (
  <>
    <div className="title" style={big ? { fontSize: '3em' } : undefined}>
      <Ico name={s.icon} />
      <span>
        <T>{s.title}</T>
      </span>
    </div>
    <div className="under" />
  </>
);

// Slide n of the deck: 0 is the cover, made from the deck's title. The ref is the slide's own box (for a picture of it).
// brand: a video's slide, marked Trev LLM in its bottom corner (not the cover), where a content slide has its number.
export const HtmlSlide = forwardRef<HTMLDivElement, { deck: DeckView; n: number; className?: string; style?: CSSProperties; brand?: boolean }>(function HtmlSlide({ deck, n, className, style, brand }, ref) {
  const look = lookName(deck.style, deck.title);
  const s = n ? deck.slides[n - 1] : null;
  const url = (k = 0) => (deck.pictures ? `${deck.pictures}/picture/${k ? `${n - 1}-${k}` : n - 1}` : null);
  const picture = s?.picture ? url() : null;
  const flip = n % 2 === 0; // which side a picture or the code's notes go: slides of one deck do not all lean the same way
  // which divider number a section slide is (a big question is not one)
  const isDivider = (x: StudioSlide) => !x.body && !x.bullets.length && !isQuestion(x) && x.layout !== 'picture';
  const section = s && isDivider(s) ? deck.slides.slice(0, n).filter(isDivider).length : 0;
  const pool = [...new Set([...(deck.icons ?? []), ...deck.slides.map((x) => x.icon)])].filter(known);
  const foot = (
    <div className="foot">
      <span>
        <T>{deck.title}</T>
      </span>
      {!brand && <span>{n + 1}</span>}
    </div>
  );
  const callouts = !!s?.callouts?.length && (
    <div className="col" style={{ gap: '.4em', marginTop: '.8em', flexShrink: 0 }}>
      {s.callouts.map((c, k) => (
        <Callout key={k} {...c} />
      ))}
    </div>
  );

  let inner: ReactNode;
  if (!s)
    // the cover: the title, and the deck's icons drawn large at the right
    inner = (
      <div className="s inv">
        <div className="paper" />
        <div className="row grow" style={{ alignItems: 'center' }}>
          <div style={{ flex: '0 0 58%' }}>
            <div className="title" style={{ fontSize: '4em', lineHeight: 1.05, display: 'block' }}>
              <T>{deck.title}</T>
            </div>
            {deck.subtitle && (
              <p style={{ fontSize: '1.5em', marginTop: '.7em', opacity: 0.85 }}>
                <T>{deck.subtitle}</T>
              </p>
            )}
            <div style={{ width: '4em', height: '.3em', borderRadius: '1em', background: 'var(--accent)', marginTop: '1.4em' }} />
          </div>
          <div className="grow" style={{ position: 'relative', height: '100%' }} aria-hidden>
            {(pool.length ? pool : (['sparkles', 'lightbulb', 'book-open'] as IconName[])).slice(0, 3).map((name, k) => (
              <div key={k} className="center" style={{ position: 'absolute', left: ['30%', '4%', '62%'][k], top: ['14%', '56%', '60%'][k], width: `${[12, 8, 7][k]}em`, height: `${[12, 8, 7][k]}em`, borderRadius: '50%', background: k ? '#ffffff14' : 'var(--accent)', color: k ? 'var(--accent)' : 'var(--deep)' }}>
                <DynamicIcon name={name} style={{ width: '50%', height: '50%' }} strokeWidth={1.8} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  else if (s.layout === 'picture' && picture && figure(s.image))
    inner = (
      <div className="s" style={{ padding: 0, background: 'var(--deep)', color: 'var(--onDeep)' }}>
        <div className="slot" style={{ position: 'absolute', inset: '0 0 32% 0' }}>
          <img src={picture} alt="" style={figure(s.image)} />
        </div>
        <Fit style={{ position: 'absolute', inset: '68% 0 0 0', margin: 0, padding: '1em 3em 2.4em', justifyContent: 'center' }}>
          <div className="kicker" style={{ color: 'inherit', opacity: 0.8 }}>
            <T>{s.title}</T>
          </div>
          <div className="title" style={{ fontSize: '2.2em', display: 'block', color: 'inherit' }}>
            <T>{s.bullets[0] ?? ''}</T>
          </div>
        </Fit>
        {foot}
      </div>
    );
  else if (s.layout === 'picture' && picture)
    inner = (
      <div className="s" style={{ padding: 0 }}>
        <div className="slot" style={{ position: 'absolute', inset: 0 }}>
          <img src={picture} alt="" />
        </div>
        <div className="bleed" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '6em 3em 3.4em', background: 'linear-gradient(transparent, #000000cc)', color: '#fff', zIndex: 2 }}>
          <div className="kicker" style={{ color: '#fff', opacity: 0.8 }}>
            <T>{s.title}</T>
          </div>
          <div className="title" style={{ fontSize: '2.8em', display: 'block', color: '#fff' }}>
            <T>{s.bullets[0] ?? ''}</T>
          </div>
        </div>
        {foot}
      </div>
    );
  else if (isQuestion(s))
    inner = (
      <div className="s inv">
        <div className="paper" />
        <div className={cn('row grow', flip && 'flip')} style={{ alignItems: 'center', gap: '3em' }}>
          <div className="grow center col" style={{ textAlign: picture ? 'left' : 'center', alignItems: picture ? 'flex-start' : 'center' }}>
            <DynamicIcon name="circle-help" style={{ width: '4em', height: '4em', color: 'var(--accent)' }} />
            <div className="title" style={{ fontSize: '3.4em', display: 'block', marginTop: '.4em' }}>
              <T>{s.title}</T>
            </div>
          </div>
          {picture && <img src={picture} alt="" className="card" style={{ width: '42%', aspectRatio: '4 / 3', objectFit: 'cover', ...figure(s.image) }} />}
        </div>
      </div>
    );
  else if (section)
    inner = (
      <div className="s inv">
        <div className="paper" />
        <div className="row grow" style={{ alignItems: 'center', gap: '3em' }}>
          <div style={{ fontSize: '13em', fontWeight: 900, lineHeight: 0.8, color: 'var(--accent)' }}>{pad(section)}</div>
          <div className="grow">
            <Ico name={s.icon} style={{ width: '3em', height: '3em', color: 'var(--accent)', marginBottom: '.6em' }} />
            <div className="title" style={{ fontSize: '3.6em', display: 'block' }}>
              <T>{s.title}</T>
            </div>
          </div>
        </div>
      </div>
    );
  else if (s.layout === 'split' && s.body?.k === 'items') {
    // one figure on a block of colour, what it means beside it
    const [big, ...lines] = s.body.items;
    inner = (
      <div className={cn('s bare', flip && 'flip')}>
        <div className="paper" />
        <div className="col" style={{ flex: '0 0 42%', background: 'var(--accent)', color: 'var(--onNum, var(--bg))', justifyContent: 'center', padding: '2.4em 2.6em' }}>
          <div style={{ fontSize: big.head.length > 4 ? '7em' : '11em', fontWeight: 900, lineHeight: 0.9, overflowWrap: 'anywhere' }}>
            <T>{big.head}</T>
          </div>
          <div style={{ fontSize: '1.8em', fontWeight: 700, marginTop: '.4em' }}>
            <T>{big.text}</T>
          </div>
        </div>
        <Fit className="grow" style={{ justifyContent: 'center', padding: '2.4em 3em 3.4em', margin: 0 }}>
          <div className="title" style={{ fontSize: '2.8em', display: 'block' }}>
            <T>{s.title}</T>
          </div>
          {lines.map((x, i) => (
            <p key={i} className="muted" style={{ fontSize: '1.6em', lineHeight: 1.45, marginTop: '.6em' }}>
              {x.head && (
                <b style={{ color: 'var(--ink)' }}>
                  <T>{x.head}</T>{' '}
                </b>
              )}
              <T>{x.text}</T>
            </p>
          ))}
          {callouts}
        </Fit>
        {foot}
      </div>
    );
  } else if (picture && s.bullets.length === 1 && !s.body)
    // a picture and the one sentence it shows, side by side
    inner = (
      <div className={cn('s bare', flip && 'flip')}>
        <div className="paper" />
        <div className="slot" style={{ flex: 1.15 }}>
          <img src={picture} alt="" style={figure(s.image)} />
        </div>
        <Fit className="grow" style={{ justifyContent: 'center', padding: '2.4em 3em 3.4em', margin: 0 }}>
          <div className="kicker">
            <T>{s.title}</T>
          </div>
          <div className="title" style={{ fontSize: '2.8em', display: 'block' }}>
            <T>{s.bullets[0]}</T>
          </div>
          {callouts}
        </Fit>
        {foot}
      </div>
    );
  else {
    const takeaways = s.layout === 'takeaways';
    const pics = s.layout === 'pictures' && s.body?.k === 'items' ? s.body.items.map((_, k) => (k ? (s.more?.[k - 1] ? url(k) : null) : picture)) : null;
    const side = picture && !pics && !['picture', 'cycle', 'hub', 'roadmap', 'venn', 'timeline', 'change', 'chart'].includes(s.layout ?? '');
    const multiCol = s.body?.k === 'columns' || takeaways;
    inner = (
      <div className={cn('s', takeaways && 'inv')}>
        <div className="paper" />
        <Title s={s} big={takeaways} />
        <div className={cn('row grow', flip && 'flip')} style={{ gap: side && multiCol ? '1.5em' : '2em', minHeight: 0 }}>
          <Fit className="grow">
            {pics ? <Pictures items={(s.body as { items: SlideItem[] }).items} urls={pics} scenes={[s.image, ...(s.images ?? [])]} /> : <Body s={s} flip={flip} />}
          </Fit>
          {side && <img src={picture} alt="" className="card" style={{ width: multiCol ? '34%' : '40%', aspectRatio: '4 / 3', objectFit: 'cover', alignSelf: 'center', marginTop: '1.2em', ...figure(s.image) }} />}
        </div>
        {callouts}
        {foot}
      </div>
    );
  }

  return (
    <div ref={ref} className={cn('ds select-none', className)} data-look={look} style={style}>
      {inner}
      {brand && n > 0 && (
        // a light pill, to read on any slide's colours
        <span className="absolute z-30 flex items-center gap-[0.35em] rounded-full bg-white/85 py-[0.2em] pr-[0.7em] pl-[0.25em] font-semibold text-[#1f2937] shadow-sm" style={{ right: '3%', bottom: '2.4%', fontSize: '1.1cqw' }}>
          <img src="/logo/logo.png" alt="" className="size-[1.7em]" />
          Trev LLM
        </span>
      )}
    </div>
  );
});

// A video's last scene (client pages/VideoFramesPage.tsx), in the deck's colours: the logo pops in, "Trev LLM" rises
// letter by letter under it, sparks fly. Its CSS animations (index.css: outro-*) run on one clock from 0, which the
// server's headless browser steps through frame by frame (server chat/video-render.ts), so it is made, not recorded.
export function VideoOutro({ deck }: { deck: DeckView }) {
  const th = LOOKS[lookName(deck.style, deck.title)].c;
  const word = 'Trev LLM';
  const sparks = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * 2 * Math.PI;
    return { dx: `${Math.cos(a) * 9}em`, dy: `${Math.sin(a) * 7}em`, delay: 0.55 + (i % 3) * 0.05 };
  });
  const anim = (name: string, s: number, d: number, extra = '') => ({ animation: `${name} ${s}s cubic-bezier(.2,.8,.2,1) ${d}s both ${extra}` });
  return (
    <div className="select-none" style={{ containerType: 'inline-size', aspectRatio: '16 / 9', overflow: 'hidden' }}>
      <div className="relative flex size-full flex-col items-center justify-center" style={{ fontSize: '1.9cqw', background: `radial-gradient(circle at 50% 42%, ${th.soft}, ${th.bg} 70%)` }}>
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
