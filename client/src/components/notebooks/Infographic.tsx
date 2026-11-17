import { useEffect, useMemo, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AlertTriangle, ArrowRightLeft, BookOpen, Binary, Calculator, CheckCircle, Clock, Code, Cpu, Database, Download, FlaskConical, Gauge, GitBranch, Globe, GraduationCap, HardDrive, Layers, Lightbulb, ListChecks, MemoryStick, Network, Puzzle, Scale, Shield, Sigma, Target, Timer, TrendingUp, Users, Zap, type LucideIcon } from 'lucide-react';
import type { InfographicContent } from '@/types.ts';
import { STYLES, layoutPoster, planSections } from '@/lib/infographic.ts';
import type { Card } from '@/components/notebooks/antv.ts';
import { downloadBlob } from '@/lib/study-export.ts';
import { Button } from '@/components/ui/button';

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
// The poster is drawn with fixed colours and a font that the browser has under this name, in the view and in the files alike.
const FONT = 'system-ui, "Segoe UI", Arial, sans-serif';

let canvas: CanvasRenderingContext2D | null = null;
const measure = (text: string, size: number, bold: boolean) => {
  canvas ??= document.createElement('canvas').getContext('2d')!;
  canvas.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
  return canvas.measureText(text).width;
};

// An infographic made by Studio: one long poster in the style picked before it was made, each part in a layout of the app's
// or a card drawn by AntV Infographic (loaded with the first poster). A passage the app could not find in its source has an amber mark or a ⚠, in the files
// too: the picture carries nothing else to say that it was not checked.
export function Infographic({ title, data }: { title: string; data: InfographicContent }) {
  const style = data.style ?? 'dashboard';
  const c = STYLES[style].colors;
  const sections = useMemo(() => planSections(data, iconUri), [data]);
  const [cards, setCards] = useState<Record<string, Card> | null>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    let live = true;
    setCards(null);
    import('@/components/notebooks/antv.ts')
      .then((m) => m.drawCards(sections, style, FONT))
      .then((r) => live && setCards(r))
      .catch((e: unknown) => live && setFailed(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [sections, style]);
  const layout = useMemo(() => cards && layoutPoster(data, style, sections, cards, measure), [cards, data, style, sections]);
  const svg = useRef<SVGSVGElement>(null);

  // the poster at its own size, as a file
  const source = () => {
    const el = svg.current!.cloneNode(true) as SVGSVGElement;
    el.setAttribute('width', String(layout!.width));
    el.setAttribute('height', String(layout!.height));
    el.removeAttribute('class');
    return new XMLSerializer().serializeToString(el);
  };
  const saveSvg = () => downloadBlob(`${title}.svg`, new Blob([source()], { type: 'image/svg+xml;charset=utf-8' }));
  const savePng = () => {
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
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source())}`;
  };

  if (failed) return <p className="text-sm text-destructive">The poster could not be drawn: {failed}</p>;
  if (!layout || !cards) return <p className="p-6 text-sm text-muted-foreground">Drawing the poster…</p>;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted-foreground">{STYLES[style].label}</span>
        <Button variant="outline" size="sm" onClick={saveSvg}>
          <Download /> SVG
        </Button>
        <Button variant="outline" size="sm" onClick={savePng}>
          <Download /> PNG
        </Button>
      </div>
      <div className="mx-auto max-w-[1080px] overflow-hidden rounded-lg border">
        <svg ref={svg} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${layout.width} ${layout.height}`} width={layout.width} height={layout.height} className="block h-auto w-full" role="img" aria-label={`Infographic: ${data.title}`} fontFamily={FONT}>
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
                <g key={n}>
                  <title>{it.tip}</title>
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
    </div>
  );
}
