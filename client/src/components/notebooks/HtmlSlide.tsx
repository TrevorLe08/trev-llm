import { forwardRef, type CSSProperties, type ReactNode } from 'react';
import { DynamicIcon, type IconName } from 'lucide-react/dynamic';
import type { StudioSlide } from '@/types.ts';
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
}

const T = ({ children }: { children: string }) => <Tex text={children} />;
const num = (n: number) => String(n).padStart(2, '0');

// The slides of a content slide, by its layout; 2 to 4 short bullets become cards, as on the server.
function Body({ s, th, variant }: { s: StudioSlide; th: Theme; variant: number }) {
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
  if (s.bullets.length >= 2 && s.bullets.length <= 4 && s.bullets.every((x) => x.length <= 110))
    return (
      <div className="grid flex-1 content-center gap-[1em]" style={{ gridTemplateColumns: `repeat(${s.bullets.length === 4 && variant % 2 ? 2 : s.bullets.length}, 1fr)` }}>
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

const frame = (th: Theme, bg: string, children: ReactNode, style?: CSSProperties) => (
  <div className="relative flex size-full flex-col overflow-hidden" style={{ background: bg, color: th.ink, ...style }}>
    {children}
  </div>
);

// Slide n of the deck: 0 is the cover, made from the deck's title. The ref is the slide's own box (for a picture of it).
export const HtmlSlide = forwardRef<HTMLDivElement, { deck: DeckView; n: number; className?: string; style?: CSSProperties }>(function HtmlSlide({ deck, n, className, style }, ref) {
  const th = themeOf(deck.theme, deck.title);
  const s = n ? deck.slides[n - 1] : null;
  // which divider number a section slide is
  const section = s && !s.body && !s.bullets.length ? deck.slides.slice(0, n).filter((x) => !x.body && !x.bullets.length).length : 0;
  const variant = n % 3; // where the decoration goes, so slides of one deck do not all look alike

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
  else if (section)
    inner = frame(
      th,
      th.accent,
      <div className="flex h-full flex-col justify-center px-[6%]" style={{ color: th.onAccent }}>
        <span className="text-[6em] leading-none font-black opacity-90">{num(section)}</span>
        <span className="my-[0.8em] h-[0.25em] w-[4em] rounded-full" style={{ background: th.onAccent }} />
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
          <Body s={s} th={th} variant={variant} />
          <div className="mt-[1em] flex justify-between text-[0.75em]" style={{ color: th.body }}>
            <span className="truncate">{deck.title}</span>
            <span>{n + 1}</span>
          </div>
        </div>
      </>,
    );

  return (
    <div ref={ref} className={className} style={{ containerType: 'inline-size', aspectRatio: '16 / 9', overflow: 'hidden', ...style }}>
      <div className="size-full" style={{ fontSize: '1.9cqw' }}>
        {inner}
      </div>
    </div>
  );
});
