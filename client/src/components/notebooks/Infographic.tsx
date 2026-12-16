import { useEffect, useMemo, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AlertTriangle, ArrowRightLeft, BookOpen, Binary, Calculator, CheckCircle, Clock, Code, Cpu, Database, Download, FlaskConical, Gauge, GitBranch, Globe, GraduationCap, HardDrive, Layers, Lightbulb, ListChecks, MemoryStick, Network, Puzzle, Scale, Shield, Sigma, Target, Timer, TrendingUp, Undo2, Users, WandSparkles, Zap, type LucideIcon } from 'lucide-react';
import type { InfographicContent, PosterAspect } from '@/types.ts';
import { ASPECTS, STYLES, layoutPoster, planSections, posterAspect, posterStyle } from '@/lib/infographic.ts';
import type { Card } from '@/components/notebooks/antv.ts';
import { downloadBlob } from '@/lib/study-export.ts';
import { fontStack, useAppearance } from '@/state/appearance.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

// The icons the server's request offers (server/src/chat/studio.ts); any other name shows a lightbulb.
const ICONS: Record<string, LucideIcon> = {
  cpu: Cpu, 'memory-stick': MemoryStick, database: Database, layers: Layers, 'git-branch': GitBranch, calculator: Calculator, clock: Clock, 'book-open': BookOpen, lightbulb: Lightbulb, target: Target,
  shield: Shield, zap: Zap, gauge: Gauge, network: Network, binary: Binary, sigma: Sigma, 'flask-conical': FlaskConical, globe: Globe, users: Users, scale: Scale,
  'trending-up': TrendingUp, 'list-checks': ListChecks, 'alert-triangle': AlertTriangle, 'check-circle': CheckCircle, 'arrow-right-left': ArrowRightLeft, puzzle: Puzzle, 'graduation-cap': GraduationCap, code: Code, 'hard-drive': HardDrive, timer: Timer,
};
const iconOf = (name: string) => ICONS[name.toLowerCase()] ?? Lightbulb;
const iconUri = (name: string) => {
  const Icon = iconOf(name);
  return `data:image/svg+xml,${encodeURIComponent(renderToStaticMarkup(<Icon />))}`;
};
// The poster is in the app's font: the one picked in Settings → Appearance, else the app's own (index.css --font-sans).
const useFont = () => {
  const font = useAppearance((a) => a.font);
  const webFonts = useAppearance((a) => a.webFonts);
  return useMemo(() => fontStack(font, webFonts) || getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim() || 'system-ui, sans-serif', [font, webFonts]);
};
let canvas: CanvasRenderingContext2D | null = null;
const measureIn = (font: string) => (text: string, size: number, bold: boolean) => {
  canvas ??= document.createElement('canvas').getContext('2d')!;
  canvas.font = `${bold ? 'bold ' : ''}${size}px ${font}`;
  return canvas.measureText(text).width;
};

// A file cannot reach the page's web fonts (the app's own, a Google font picked in Appearance): their @font-face rules, the
// font files inlined, go into it. Nothing for a font of the computer's, which a file finds by its name.
async function embeddedFont(font: string) {
  const family = font.split(',')[0].trim().replace(/^["']|["']$/g, '');
  const blocks: { css: string; base: string }[] = [];
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList | null = null;
    try {
      rules = sheet.cssRules;
    } catch {
      // another site's stylesheet (Google Fonts): read as text below
    }
    if (rules) {
      for (const r of rules) if (r instanceof CSSFontFaceRule && r.style.getPropertyValue('font-family').replace(/["']/g, '').trim() === family) blocks.push({ css: r.cssText, base: sheet.href ?? location.href });
    } else if (sheet.href) {
      const text = await fetch(sheet.href).then((r) => r.text()).catch(() => '');
      for (const css of text.match(/@font-face\s*{[^}]*}/g) ?? []) if (css.includes(family)) blocks.push({ css, base: sheet.href });
    }
  }
  const inline = async ({ css, base }: { css: string; base: string }) => {
    for (const [, url] of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
      if (url.startsWith('data:')) continue;
      const blob = await fetch(new URL(url, base)).then((r) => r.blob());
      const data = await new Promise<string>((done) => {
        const reader = new FileReader();
        reader.onload = () => done(String(reader.result));
        reader.readAsDataURL(blob);
      });
      css = css.replaceAll(url, data);
    }
    return css;
  };
  return (await Promise.all(blocks.map((b) => inline(b).catch(() => '')))).join(' ');
}

// An infographic made by Studio: one long poster in the style picked before it was made, each part in a layout of the app's
// or a card drawn by AntV Infographic (loaded with the first poster). A passage the app could not find in its source has an amber mark or a ⚠, in the files
// too: the picture carries nothing else to say that it was not checked.
export function Infographic({
  title,
  data,
  onStyle,
  onAspect,
  onRevise,
  onUndo,
}: {
  title: string;
  data: InfographicContent;
  onStyle?: (style: string) => void;
  onAspect?: (aspect: PosterAspect) => void;
  onRevise?: (instruction: string) => Promise<void>;
  onUndo?: () => void;
}) {
  const style = posterStyle(data.style); // an old name as the look it became; one from a newer app: the default, not a crash
  const aspect = posterAspect(data.aspect);
  const c = STYLES[style].colors;
  const sections = useMemo(() => planSections(data, iconUri, aspect), [data, aspect]);
  const font = useFont();
  const measure = useMemo(() => measureIn(font), [font]);
  const [cards, setCards] = useState<Record<string, Card> | null>(null);
  const [failed, setFailed] = useState('');
  const [revising, setRevising] = useState(false);
  const reviseThis = async () => {
    const instruction = (
      await ask({
        title: 'Revise infographic',
        description: 'Describe what to change (e.g. shorter points, highlight X, add a comparison or change chart). Unchanged panels stay as they are.',
        input: '',
        confirm: 'Revise',
      })
    )?.trim();
    if (!instruction || !onRevise) return;
    setRevising(true);
    try {
      await onRevise(instruction);
    } finally {
      setRevising(false);
    }
  };
  useEffect(() => {
    let live = true;
    setCards(null);
    setFailed(''); // another style after a failure: try again
    // measured once the font is in: before, the browser measures with another
    Promise.all([400, 700].map((w) => document.fonts.load(`${w} 16px ${font}`)))
      .catch(() => [])
      .then(() => import('@/components/notebooks/antv.ts'))
      .then((m) => m.drawCards(sections, style, font))
      .then((r) => live && setCards(r))
      .catch((e: unknown) => live && setFailed(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [sections, style, font]);
  const layout = useMemo(() => cards && layoutPoster(data, style, sections, cards, measure, aspect), [cards, data, style, sections, measure, aspect]);
  const svg = useRef<SVGSVGElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null); // the mark under the pointer

  // the poster at its own size, as a file
  const source = async () => {
    const el = svg.current!.cloneNode(true) as SVGSVGElement;
    el.setAttribute('width', String(layout!.width));
    el.setAttribute('height', String(layout!.height));
    el.removeAttribute('class');
    // in the app a mark's note is a box of its own; in the file, the viewer's tooltip
    for (const g of el.querySelectorAll('[data-tip]')) g.prepend(Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'title'), { textContent: `Not verified: ${g.getAttribute('data-tip')}` }));
    const css = await embeddedFont(font);
    if (css) el.prepend(Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'style'), { textContent: css }));
    return new XMLSerializer().serializeToString(el);
  };
  const saveSvg = async () => downloadBlob(`${title}.svg`, new Blob([await source()], { type: 'image/svg+xml;charset=utf-8' }));
  const savePng = async () => {
    const text = await source();
    const img = new Image();
    img.onload = () => {
      const out = document.createElement('canvas');
      out.width = layout!.width * 2;
      out.height = layout!.height * 2;
      const g = out.getContext('2d')!;
      g.fillStyle = c.bg;
      g.fillRect(0, 0, out.width, out.height);
      g.drawImage(img, 0, 0, out.width, out.height);
      out.toBlob((b) => b && downloadBlob(`${title}.png`, b));
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  };

  if (failed) return <p className="text-sm text-destructive">The poster could not be drawn: {failed}</p>;
  if (!layout || !cards) return <p className="p-6 text-sm text-muted-foreground">Drawing the poster…</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {onStyle ? (
          <Select value={style} onValueChange={onStyle}>
            <SelectTrigger size="sm" aria-label="Style">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(STYLES).map(([k, s]) => (
                <SelectItem key={k} value={k}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="text-xs text-muted-foreground">{STYLES[style].label}</span>
        )}
        {onAspect && (
          <Select value={aspect} onValueChange={(v) => onAspect(v as PosterAspect)}>
            <SelectTrigger size="sm" aria-label="Aspect ratio">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.entries(ASPECTS) as [PosterAspect, (typeof ASPECTS)[PosterAspect]][]).map(([k, a]) => (
                <SelectItem key={k} value={k}>
                  {a.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {onRevise && (
          <Button variant="outline" size="sm" onClick={() => void reviseThis()} disabled={revising}>
            {revising ? <Spinner kind="busy" className="h-4 w-6" /> : <WandSparkles />} Revise
          </Button>
        )}
        {onUndo && (
          <Button variant="ghost" size="sm" onClick={onUndo} disabled={revising} title="Put back the infographic as it was before the last revise">
            <Undo2 /> Undo
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="outline" size="sm" onClick={() => void saveSvg()}>
          <Download /> SVG
        </Button>
        <Button variant="outline" size="sm" onClick={() => void savePng()}>
          <Download /> PNG
        </Button>
      </div>
      <div className={cn('relative mx-auto', aspect === 'landscape' ? 'max-w-full' : aspect === 'square' ? 'max-w-[1200px]' : 'max-w-[1080px]')}>
        <div className="overflow-hidden rounded-lg border">
        <svg ref={svg} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${layout.width} ${layout.height}`} width={layout.width} height={layout.height} className="block h-auto w-full" role="img" aria-label={`Infographic: ${data.title}`} fontFamily={font}>
          <rect width={layout.width} height={layout.height} fill={c.bg} />
          {layout.items.map((it, n) => {
            if (it.kind === 'grid')
              return (
                <g key={n} stroke={c.line} strokeWidth={1}>
                  {Array.from({ length: Math.ceil(it.w / it.step) }, (_, i) => <line key={`v${i}`} x1={it.x + i * it.step} y1={it.y} x2={it.x + i * it.step} y2={it.y + it.h} />)}
                  {Array.from({ length: Math.ceil(it.h / it.step) }, (_, i) => <line key={`h${i}`} x1={it.x} y1={it.y + i * it.step} x2={it.x + it.w} y2={it.y + i * it.step} />)}
                </g>
              );
            if (it.kind === 'rect') return <rect key={n} x={it.x} y={it.y} width={it.w} height={it.h} rx={it.r} fill={c[it.fill]} stroke={it.stroke && c[it.stroke]} strokeWidth={it.sw} />;
            if (it.kind === 'line') return <line key={n} x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} stroke={c[it.color]} strokeWidth={it.width} strokeLinecap="round" />;
            if (it.kind === 'icon') {
              const Icon = iconOf(it.name);
              return <Icon key={n} x={it.x} y={it.y} width={it.size} height={it.size} stroke={c[it.color]} strokeWidth={2} />;
            }
            if (it.kind === 'ring') {
              const [track, fill] = STYLES[style].ring;
              const len = 2 * Math.PI * it.r;
              return (
                <g key={n} fill="none" strokeWidth={it.width}>
                  <circle cx={it.x} cy={it.y} r={it.r} stroke={track} />
                  <circle cx={it.x} cy={it.y} r={it.r} stroke={fill} strokeLinecap="round" strokeDasharray={`${len * it.pct} ${len}`} transform={`rotate(-90 ${it.x} ${it.y})`} />
                </g>
              );
            }
            if (it.kind === 'embed') {
              const card = cards[it.key];
              if (!card) return null;
              return <svg key={n} x={it.x} y={it.y} width={it.w} height={it.h} viewBox={`${card.x} ${card.y} ${card.w} ${card.h}`} dangerouslySetInnerHTML={{ __html: card.markup }} />;
            }
            if (it.kind === 'mark')
              return (
                <g key={n} data-tip={it.tip} className="cursor-help" onPointerEnter={() => setTip({ x: it.x, y: it.y, text: it.tip })} onPointerLeave={() => setTip(null)}>
                  <circle cx={it.x} cy={it.y} r={10} fill={c.amber} />
                  <text x={it.x} y={it.y} dy="0.35em" textAnchor="middle" fontSize={14} fontWeight="bold" fill="#111827">
                    !
                  </text>
                </g>
              );
            return (
              <text key={n} textAnchor={it.anchor} fontSize={it.size} fontWeight={it.weight} letterSpacing={it.spacing || undefined} fill={c[it.color]}>
                {it.lines.map((line, i) => (
                  <tspan key={i} x={it.x} y={it.y + it.lh * (i + 0.5)} dy="0.35em">
                    {line}
                  </tspan>
                ))}
              </text>
            );
          })}
        </svg>
        </div>
        {tip && (
          <div role="tooltip" className="pointer-events-none absolute z-10 w-72 rounded-lg border border-amber-500/50 bg-popover p-3 text-sm shadow-lg" style={{ left: `${(tip.x / layout.width) * 100}%`, top: `${(tip.y / layout.height) * 100}%`, transform: tip.x < layout.width * 0.35 ? 'translate(-12px, 18px)' : 'translate(calc(-100% + 12px), 18px)' }}>
            <p className="mb-1 flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
              <AlertTriangle className="size-4" /> Not verified
            </p>
            <p className="text-muted-foreground">{tip.text}</p>
          </div>
        )}
      </div>
    </div>
  );
}
