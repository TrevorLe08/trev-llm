import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Download, Maximize2, Minimize2, Scan, ZoomIn, ZoomOut } from 'lucide-react';
import { reducedMotion } from '@/state/appearance.ts';
import type { MindNode } from '@/types.ts';
import { NODE_W, initialOpen, layoutTree, linkPath, svgString, type Link, type Placed } from '@/lib/mindmap.ts';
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
const MOVE = { duration: 260, easing: 'cubic-bezier(0.2, 0, 0, 1)' }; // how boxes slide when the map is laid out again
type Pt = { x: number; y: number };
const at = (p: Pt) => `translate(${p.x}px, ${p.y}px)`;
const parentKey = (key: string) => key.split('.').slice(0, -1).join('.');
const still = reducedMotion;
// a link folded into the right edge of its parent: where a new one grows from
const folded = (p: Placed) => {
  const x = p.x + NODE_W;
  const y = p.y + p.h / 2;
  return `M${x},${y} C${x},${y} ${x},${y} ${x},${y}`;
};

// A box's drawing, at (0, 0): moved into place by its group's transform, so it can slide.
function Box({ n }: { n: Placed }) {
  const isRoot = n.key === '';
  return (
    <>
      <rect width={NODE_W} height={n.h} rx={8} className={isRoot ? 'fill-primary stroke-primary' : 'fill-muted stroke-border'} />
      <text textAnchor="middle" className={isRoot ? 'fill-primary-foreground' : 'fill-foreground'}>
        {n.lines.map((line, i) => (
          <tspan key={i} x={NODE_W / 2} y={8 + 16 * (i + 0.5)} dy="0.35em">
            {line}
          </tspan>
        ))}
      </text>
      {n.children && (
        <>
          <circle cx={NODE_W} cy={n.h / 2} r={9} className="fill-background stroke-border" />
          <text x={NODE_W} y={n.h / 2} dy="0.35em" textAnchor="middle" className="fill-muted-foreground text-xs">
            {n.open ? '−' : '+'}
          </text>
        </>
      )}
    </>
  );
}

// A mind map made by Studio: click a box to open or close its branches; "?" beside a box asks the chat about it.
// Drag to pan; Ctrl/⌘ + wheel (a trackpad pinch) or the buttons zoom. A plain wheel still scrolls the page.
// Opening or closing moves the view so the box clicked stays where it was; the other boxes slide to their new places,
// new branches grow out of their parent and closed ones shrink back into it (none of it with reduced motion).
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
  const boxes = useRef(new Map<string, SVGGElement>());
  const paths = useRef(new Map<string, SVGPathElement>());
  const was = useRef(new Map<string, Placed>()); // the boxes as last drawn
  const shift = useRef<Pt>({ x: 0, y: 0 }); // how far the view moved for the latest change, in map units
  const [gone, setGone] = useState<{ nodes: Placed[]; links: Link[]; to: Map<string, Pt>; d: Pt } | null>(null); // closed boxes shrinking away
  // Opens or closes boxes; `anchor`: the box that must stay in place on screen.
  const change = (next: Set<string>, anchor?: string) => {
    const ng = layoutTree(root, (k) => next.has(k));
    const a = anchor !== undefined ? g.nodes.find((n) => n.key === anchor) : undefined;
    const b = anchor !== undefined ? ng.nodes.find((n) => n.key === anchor) : undefined;
    shift.current = a && b ? { x: b.x - a.x, y: b.y - a.y } : { x: 0, y: 0 };
    if (a && b) setView((v) => ({ ...v, x: v.x - shift.current.x * v.k, y: v.y - shift.current.y * v.k }));
    // the boxes no longer drawn shrink into the nearest one still there
    const stay = new Map(ng.nodes.map((n) => [n.key, n]));
    const left = g.nodes.filter((n) => !stay.has(n.key));
    if (left.length && !still()) {
      const to = new Map<string, Pt>();
      for (const n of left) {
        let k = parentKey(n.key);
        while (!stay.has(k)) k = parentKey(k);
        const p = stay.get(k)!;
        to.set(n.key, { x: p.x, y: p.y + p.h / 2 - n.h / 2 });
      }
      setGone({ nodes: left, links: g.links.filter((l) => !stay.has(l.to.key)), to, d: shift.current });
    }
    setOpen(next);
  };
  const toggle = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) next.add(key);
    change(next, key);
  };
  // FLIP: each box starts where it was on screen (its old place, moved back by the view's shift) and slides home
  useLayoutEffect(() => {
    const before = was.current;
    const d = shift.current;
    if (before.size && !still()) {
      const back = (p: Pt) => ({ x: p.x + d.x, y: p.y + d.y });
      for (const n of g.nodes) {
        const old = before.get(n.key);
        // a new box grows out of the nearest box that was there before
        let k = n.key;
        while (k && !before.has(k)) k = parentKey(k);
        const parent = old ? undefined : before.get(k);
        const from = old ? back(old) : parent ? back({ x: parent.x, y: parent.y + parent.h / 2 - n.h / 2 }) : null;
        if (!from || (from.x === n.x && from.y === n.y)) continue;
        boxes.current.get(n.key)?.animate([{ transform: at(from), opacity: old ? 1 : 0 }, { transform: at(n), opacity: 1 }], MOVE);
      }
      for (const l of g.links) {
        const el = paths.current.get(l.to.key);
        const f = before.get(l.from.key);
        const t = before.get(l.to.key);
        const start = f && t ? linkPath({ from: { ...f, ...back(f) }, to: { ...t, ...back(t) } }) : f ? folded({ ...f, ...back(f) }) : null;
        if (!el || !start) continue;
        try {
          el.animate([{ d: `path("${start}")` }, { d: `path("${linkPath(l)}")` }], MOVE); // the d property: not in every browser
        } catch {
          if (!t) el.animate([{ opacity: 0 }, { opacity: 1 }], MOVE);
        }
      }
    }
    was.current = new Map(g.nodes.map((n) => [n.key, n]));
    shift.current = { x: 0, y: 0 };
  }, [g]);
  // the closed boxes: from where they were to their ancestor, fading; then gone
  useLayoutEffect(() => {
    if (!gone) return;
    const { d } = gone;
    const runs = gone.nodes.map((n) => boxes.current.get(`gone:${n.key}`)?.animate([{ transform: at({ x: n.x + d.x, y: n.y + d.y }), opacity: 1 }, { transform: at(gone.to.get(n.key)!), opacity: 0 }], { ...MOVE, fill: 'forwards' }));
    const t = setTimeout(() => setGone(null), MOVE.duration);
    return () => (clearTimeout(t), runs.forEach((r) => r?.cancel()));
  }, [gone]);
  const everything = () => layoutTree(root, () => true);
  const allOpen = g.nodes.every((n) => !n.children || n.open);
  // every node with children, opened or closed
  const openAll = () => change(new Set(everything().nodes.filter((n) => n.children).map((n) => n.key)), ''); // the root stays put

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
        <Button variant="outline" size="sm" onClick={() => (allOpen ? change(new Set(['']), '') : openAll())}>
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
            {gone?.links.map((l) => (
              // a closed branch's links fade where they were
              <path key={`gone:${l.to.key}`} d={linkPath(l)} transform={`translate(${gone.d.x} ${gone.d.y})`} className="animate-out fade-out fill-none stroke-muted-foreground/50 duration-200 fill-mode-forwards" strokeWidth={1.5} />
            ))}
            {g.links.map((l) => (
              <path key={l.to.key} ref={(el) => void (el ? paths.current.set(l.to.key, el) : paths.current.delete(l.to.key))} d={linkPath(l)} className="fill-none stroke-muted-foreground/50" strokeWidth={1.5} />
            ))}
            {gone?.nodes.map((n) => (
              <g key={`gone:${n.key}`} ref={(el) => void (el ? boxes.current.set(`gone:${n.key}`, el) : boxes.current.delete(`gone:${n.key}`))} style={{ transform: at({ x: n.x + gone.d.x, y: n.y + gone.d.y }) }} className="pointer-events-none" aria-hidden>
                <Box n={n} />
              </g>
            ))}
            {g.nodes.map((n) => (
              <g key={n.key} ref={(el) => void (el ? boxes.current.set(n.key, el) : boxes.current.delete(n.key))} style={{ transform: at(n) }}>
                <g
                  role="button"
                  tabIndex={0}
                  aria-label={n.labels.at(-1) + (n.children ? (n.open ? ', open' : ', closed') : '')}
                  aria-expanded={n.children ? n.open : undefined}
                  onClick={() => n.children && toggle(n.key)}
                  onKeyDown={onKey(() => n.children && toggle(n.key))}
                  className={cn('outline-none focus-visible:[&>rect]:stroke-ring focus-visible:[&>rect]:stroke-[3]', n.children && 'cursor-pointer')}
                >
                  <Box n={n} />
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
                  <circle cx={6} cy={0} r={9} className="fill-background stroke-border" />
                  <text x={6} y={0} dy="0.35em" textAnchor="middle" className="fill-muted-foreground text-xs font-medium">
                    ?
                  </text>
                </g>
              </g>
            ))}
          </g>
        </svg>
      </div>
    </div>
  );
}
