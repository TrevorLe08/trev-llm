import { Suspense, lazy, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, BookOpen, Binary, Calculator, CheckCircle, Clock, Code, Cpu, Database, Download, FlaskConical, Gauge, GitBranch, Globe, GraduationCap, HardDrive, Layers, Lightbulb, ListChecks, MemoryStick, Network, Puzzle, Scale, Shield, Sigma, Target, Timer, TrendingUp, Users, Zap, type LucideIcon } from 'lucide-react';
import type { InfographicContent } from '@/types.ts';
import { THEMES, layoutInfographic, type ThemeName } from '@/lib/infographic.ts';
import { antvTemplates } from '@/lib/antv.ts';
import { downloadBlob } from '@/lib/study-export.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';

const AntvInfographic = lazy(() => import('@/components/notebooks/AntvInfographic.tsx'));

// The icons the server's request offers (server/src/chat/studio.ts); any other name shows a lightbulb.
export const ICONS: Record<string, LucideIcon> = {
  cpu: Cpu, 'memory-stick': MemoryStick, database: Database, layers: Layers, 'git-branch': GitBranch, calculator: Calculator, clock: Clock, 'book-open': BookOpen, lightbulb: Lightbulb, target: Target,
  shield: Shield, zap: Zap, gauge: Gauge, network: Network, binary: Binary, sigma: Sigma, 'flask-conical': FlaskConical, globe: Globe, users: Users, scale: Scale,
  'trending-up': TrendingUp, 'list-checks': ListChecks, 'alert-triangle': AlertTriangle, 'check-circle': CheckCircle, 'arrow-right-left': ArrowRightLeft, puzzle: Puzzle, 'graduation-cap': GraduationCap, code: Code, 'hard-drive': HardDrive, timer: Timer,
};
// The poster is drawn with fixed colours and a font that the browser has under this name, in the view and in the files alike.
export const FONT = 'system-ui, "Segoe UI", Arial, sans-serif';

let canvas: CanvasRenderingContext2D | null = null;
const measure = (text: string, size: number, bold: boolean) => {
  canvas ??= document.createElement('canvas').getContext('2d')!;
  canvas.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
  return canvas.measureText(text).width;
};

const THEME_LABELS: Record<ThemeName, string> = { blue: 'Blue', green: 'Green', orange: 'Orange', purple: 'Purple', dark: 'Dark' };
const STYLES = [
  ['grid', '2 columns'],
  ['list', 'List'],
  ['trio', '3 columns'],
  ['timeline', 'Timeline'],
  ['numbered', 'Numbered'],
  ['spotlight', 'Spotlight'],
  ['antv', 'AntV'],
] as const;
const ANTV_GROUPS = [
  ['list-', 'Main ideas'],
  ['sequence-', 'In order'],
  ['compare-', 'Comparison'],
] as const;

// An infographic made by Studio, drawn from its content as one SVG. A passage the app could not find in its source has an
// amber mark, in the files too: the picture carries nothing else to say that it was not checked.
export function Infographic({ title, data }: { title: string; data: InfographicContent }) {
  const [theme, setTheme] = useState<ThemeName>('blue');
  const [style, setStyle] = useState<(typeof STYLES)[number][0]>(data.layout ?? 'grid'); // the AI picks one; the user may try the others
  const [template, setTemplate] = useState(() => antvTemplates(data)[0]); // with AntV
  const antvSave = useRef<((type: 'svg' | 'png') => Promise<Blob>) | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const layout = useMemo(() => layoutInfographic({ ...data, layout: style === 'antv' ? 'grid' : style }, measure), [data, style]);
  const c = THEMES[theme];

  // the poster at its own size, as a file
  const source = () => {
    const el = svg.current!.cloneNode(true) as SVGSVGElement;
    el.setAttribute('width', String(layout.width));
    el.setAttribute('height', String(layout.height));
    el.removeAttribute('class');
    return new XMLSerializer().serializeToString(el);
  };
  const saveAntv = async (type: 'svg' | 'png') => antvSave.current && downloadBlob(`${title}.${type}`, await antvSave.current(type));
  const saveSvg = () => (style === 'antv' ? void saveAntv('svg') : downloadBlob(`${title}.svg`, new Blob([source()], { type: 'image/svg+xml;charset=utf-8' })));
  const savePng = () => {
    if (style === 'antv') return void saveAntv('png');
    const img = new Image();
    img.onload = () => {
      const out = document.createElement('canvas');
      out.width = layout.width * 2;
      out.height = layout.height * 2;
      const g = out.getContext('2d')!;
      g.fillStyle = c.bg;
      g.fillRect(0, 0, out.width, out.height);
      g.drawImage(img, 0, 0, out.width, out.height);
      out.toBlob((b) => b && downloadBlob(`${title}.png`, b));
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source())}`;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Colours" className="flex gap-1.5">
          {(Object.keys(THEMES) as ThemeName[]).map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={theme === t}
              aria-label={THEME_LABELS[t]}
              title={THEME_LABELS[t]}
              onClick={() => setTheme(t)}
              className={cn('size-6 rounded-full border-2 border-transparent outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', theme === t && 'border-foreground')}
              style={{ background: `linear-gradient(135deg, ${THEMES[t].accent} 55%, ${THEMES[t].bg} 55%)` }}
            />
          ))}
        </div>
        <div role="radiogroup" aria-label="Layout of the main ideas" className="inline-flex flex-wrap rounded-lg bg-muted p-0.5">
          {STYLES.map(([s, label]) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={style === s}
              onClick={() => setStyle(s)}
              className={cn('rounded-md px-2.5 py-1 text-xs text-muted-foreground', style === s && 'bg-background text-foreground shadow-sm')}
            >
              {label}
            </button>
          ))}
        </div>
        {style === 'antv' && (
          <Select value={template} onValueChange={setTemplate}>
            <SelectTrigger size="sm" aria-label="AntV template" className="max-w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ANTV_GROUPS.map(([prefix, label]) => {
                const names = antvTemplates(data).filter((t) => t.startsWith(prefix));
                return (
                  names.length > 0 && (
                    <SelectGroup key={prefix}>
                      <SelectLabel>{label}</SelectLabel>
                      {names.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t.slice(prefix.length).replaceAll('-', ' ')}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )
                );
              })}
            </SelectContent>
          </Select>
        )}
        <span className="flex-1" />
        <Button variant="outline" size="sm" onClick={saveSvg}>
          <Download /> SVG
        </Button>
        <Button variant="outline" size="sm" onClick={savePng}>
          <Download /> PNG
        </Button>
      </div>
      <div className="mx-auto max-w-[1080px] overflow-hidden rounded-lg border">
        {style === 'antv' ? (
          <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading AntV…</p>}>
            <AntvInfographic data={data} template={template} theme={theme} save={antvSave} />
          </Suspense>
        ) : (
        <svg ref={svg} viewBox={`0 0 ${layout.width} ${layout.height}`} width={layout.width} height={layout.height} className="block h-auto w-full" role="img" aria-label={`Infographic: ${data.title}`} fontFamily={FONT}>
          <rect width={layout.width} height={layout.height} fill={c.bg} />
          {layout.items.map((it, n) => {
            if (it.kind === 'rect') return <rect key={n} x={it.x} y={it.y} width={it.w} height={it.h} rx={it.r} fill={c[it.fill]} stroke={it.stroke && c[it.stroke]} />;
            if (it.kind === 'line') return <line key={n} x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} stroke={c[it.color]} strokeWidth={it.width} strokeLinecap="round" />;
            if (it.kind === 'icon') {
              const Icon = ICONS[it.name.toLowerCase()] ?? Lightbulb;
              return <Icon key={n} x={it.x} y={it.y} width={it.size} height={it.size} stroke={c[it.color]} strokeWidth={2} />;
            }
            if (it.kind === 'mark')
              return (
                <g key={n}>
                  <title>{it.tip}</title>
                  <circle cx={it.x} cy={it.y} r={10} fill={c.amber} />
                  <text x={it.x} y={it.y} dy="0.35em" textAnchor="middle" fontSize={14} fontWeight="bold" fill={THEMES.blue.ink}>
                    !
                  </text>
                </g>
              );
            return (
              <text key={n} textAnchor={it.anchor} fontSize={it.size} fontWeight={it.bold ? 'bold' : 'normal'} fill={c[it.color]}>
                {it.lines.map((line, i) => (
                  <tspan key={i} x={it.x} y={it.y + it.lh * (i + 0.5)} dy="0.35em">
                    {line}
                  </tspan>
                ))}
              </text>
            );
          })}
        </svg>
        )}
      </div>
    </div>
  );
}
