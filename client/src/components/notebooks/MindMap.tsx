import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Download, Maximize2, Minimize2, Scan, ZoomIn, ZoomOut } from 'lucide-react';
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

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const MAX_H = 560; // px: a taller map is panned inside the frame rather than stretching the page

// A mind map made by Studio: click a box to open or close its branches; "?" beside a box asks the chat about it.
// Drag to pan; Ctrl/⌘ + wheel (a trackpad pinch) or the buttons zoom. A plain wheel still scrolls the page.
export function MindMap({ title, root, onAsk }: { title: string; root: MindNode; onAsk: (text: string) => void }) {
  const [open, setOpen] = useState(() => initialOpen(root));
  const g = useMemo(() => layoutTree(root, (key) => open.has(key)), [root, open]);
  // a map taller than the frame starts with its root halfway up: at its top corner the root was out of sight
  const [view, setView] = useState(() => ({ x: 0, y: Math.min(0, MAX_H / 2 - (g.nodes[0].y + g.nodes[0].h / 2)), k: 1 }));
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const dragged = useRef(false); // the press moved: its click must not open a box
  // zoom by f keeping the point (cx, cy) of the frame where it is
  const zoomAt = (f: number, cx: number, cy: number) =>
    setView((v) => {
      const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k * f));
      return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
    });
  const zoomCenter = (f: number) => frame.current && zoomAt(f, frame.current.clientWidth / 2, frame.current.clientHeight / 2);
  const fit = () => {
    const b = frame.current;
    if (!b) return;
    const k = Math.min(1, b.clientWidth / g.width, b.clientHeight / g.height);
    setView({ k, x: (b.clientWidth - g.width * k) / 2, y: (b.clientHeight - g.height * k) / 2 });
  };
  // React's wheel listener is passive, so it could not stop the page from zooming too
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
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
        <div className="flex items-center rounded-md border">
          <Button variant="ghost" size="icon-sm" aria-label="Zoom out" title="Zoom out" disabled={view.k <= MIN_ZOOM} onClick={() => zoomCenter(1 / 1.25)}>
            <ZoomOut />
          </Button>
          <button type="button" className="w-12 text-center text-xs tabular-nums hover:text-foreground" title="Back to 100%" onClick={() => setView({ x: 0, y: 0, k: 1 })}>
            {Math.round(view.k * 100)}%
          </button>
          <Button variant="ghost" size="icon-sm" aria-label="Zoom in" title="Zoom in" disabled={view.k >= MAX_ZOOM} onClick={() => zoomCenter(1.25)}>
            <ZoomIn />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Fit to frame" title="Fit to frame" onClick={fit}>
            <Scan />
          </Button>
        </div>
        <Button variant="outline" size="sm" onClick={saveSvg}>
          <Download /> SVG
        </Button>
        <Button variant="outline" size="sm" onClick={savePng}>
          <Download /> PNG
        </Button>
      </div>
      <div
        ref={frame}
        className="cursor-grab touch-none overflow-hidden rounded-lg border select-none active:cursor-grabbing"
        style={{ height: Math.min(Math.max(g.height, 240), MAX_H) }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          drag.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y };
          dragged.current = false;
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.px;
          const dy = e.clientY - d.py;
          if (!dragged.current) {
            if (Math.hypot(dx, dy) < 4) return; // a click with a shaky hand
            dragged.current = true;
            e.currentTarget.setPointerCapture(e.pointerId); // captured only once it moves, so a click still reaches its box
          }
          setView((v) => ({ ...v, x: d.x + dx, y: d.y + dy }));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onClickCapture={(e) => dragged.current && e.stopPropagation()}
      >
        <svg width="100%" height="100%" className="block font-sans text-[13px]" role="group" aria-label={`Mind map: ${title}`}>
          <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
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
          </g>
        </svg>
      </div>
    </div>
  );
}
