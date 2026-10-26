import { useMemo, useState, type KeyboardEvent } from 'react';
import { Download, Maximize2, Minimize2 } from 'lucide-react';
import type { MindNode } from '@/types.ts';
import { NODE_W, initialOpen, layoutTree, linkPath, svgString } from '@/lib/mindmap.ts';
import { branchPrompt, downloadBlob } from '@/lib/study-export.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

// Enter or Space does what a click does (the boxes are buttons drawn in SVG).
const onKey = (act: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    e.stopPropagation();
    act();
  }
};

// A mind map made by Studio: click a box to open or close its branches; "?" beside a box asks the chat about it.
export function MindMap({ title, root, onAsk }: { title: string; root: MindNode; onAsk: (text: string) => void }) {
  const [open, setOpen] = useState(() => initialOpen(root));
  const g = useMemo(() => layoutTree(root, (key) => open.has(key)), [root, open]);
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const everything = () => layoutTree(root, () => true);
  const allOpen = g.nodes.every((n) => !n.children || n.open);
  // every node with children, opened or closed
  const openAll = () => setOpen(new Set(everything().nodes.filter((n) => n.children).map((n) => n.key)));

  const saveSvg = () => downloadBlob(`${title}.svg`, new Blob([svgString(everything())], { type: 'image/svg+xml;charset=utf-8' }));
  // the SVG drawn onto a canvas at twice its size, on white
  const savePng = () => {
    const full = everything();
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = full.width * 2;
      canvas.height = full.height * 2;
      const c = canvas.getContext('2d')!;
      c.fillStyle = '#fff';
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((b) => b && downloadBlob(`${title}.png`, b));
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString(full))}`;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => (allOpen ? setOpen(new Set([''])) : openAll())}>
          {allOpen ? <Minimize2 /> : <Maximize2 />} {allOpen ? 'Collapse all' : 'Expand all'}
        </Button>
        <span className="flex-1" />
        <Button variant="outline" size="sm" onClick={saveSvg}>
          <Download /> SVG
        </Button>
        <Button variant="outline" size="sm" onClick={savePng}>
          <Download /> PNG
        </Button>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <svg width={g.width} height={g.height} className="block max-w-none font-sans text-[13px]" role="group" aria-label={`Mind map: ${title}`}>
          {g.links.map((l) => (
            <path key={l.to.key} d={linkPath(l)} className="fill-none stroke-muted-foreground/50" strokeWidth={1.5} />
          ))}
          {g.nodes.map((n) => {
            const isRoot = n.key === '';
            return (
              <g key={n.key}>
                <g
                  role="button"
                  tabIndex={0}
                  aria-label={n.labels.at(-1) + (n.children ? (n.open ? ', open' : ', closed') : '')}
                  aria-expanded={n.children ? n.open : undefined}
                  onClick={() => n.children && toggle(n.key)}
                  onKeyDown={onKey(() => n.children && toggle(n.key))}
                  className={cn('outline-none focus-visible:[&>rect]:stroke-ring focus-visible:[&>rect]:stroke-[3]', n.children && 'cursor-pointer')}
                >
                  <rect x={n.x} y={n.y} width={NODE_W} height={n.h} rx={8} className={isRoot ? 'fill-primary stroke-primary' : 'fill-muted stroke-border'} />
                  <text textAnchor="middle" className={isRoot ? 'fill-primary-foreground' : 'fill-foreground'}>
                    {n.lines.map((line, i) => (
                      <tspan key={i} x={n.x + NODE_W / 2} y={n.y + 8 + 16 * (i + 0.5)} dy="0.35em">
                        {line}
                      </tspan>
                    ))}
                  </text>
                  {n.children && (
                    <>
                      <circle cx={n.x + NODE_W} cy={n.y + n.h / 2} r={9} className="fill-background stroke-border" />
                      <text x={n.x + NODE_W} y={n.y + n.h / 2} dy="0.35em" textAnchor="middle" className="fill-muted-foreground text-xs">
                        {n.open ? '−' : '+'}
                      </text>
                    </>
                  )}
                </g>
                <g
                  role="button"
                  tabIndex={0}
                  aria-label={`Ask about ${n.labels.at(-1)}`}
                  onClick={() => onAsk(branchPrompt(n.labels))}
                  onKeyDown={onKey(() => onAsk(branchPrompt(n.labels)))}
                  className="cursor-pointer outline-none focus-visible:[&>circle]:stroke-ring focus-visible:[&>circle]:stroke-[3]"
                >
                  <title>Ask about this</title>
                  <circle cx={n.x + 6} cy={n.y} r={9} className="fill-background stroke-border" />
                  <text x={n.x + 6} y={n.y} dy="0.35em" textAnchor="middle" className="fill-muted-foreground text-xs font-medium">
                    ?
                  </text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
