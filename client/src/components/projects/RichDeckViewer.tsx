import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Copy, LayoutGrid, Maximize2, Minimize2, StickyNote, Trash2, WandSparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useStore } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import { ask } from '@/components/layout/AskDialog.tsx';
import { CSP, withLibs } from '@/components/projects/PageFrame.tsx';
import { deleteSlide, duplicateSlide, parseRichDeck, reorderSlides, replaceSlideHtml } from '@/lib/rich-deck.ts';

function deckRuntime(editable: boolean, dark: boolean) {
  return `<style id="trev-deck-style">
  :root { color-scheme: ${dark ? 'dark' : 'light'}; }
  html, body {
    margin: 0 !important; padding: 0 !important;
    width: 100vw !important; height: 100vh !important; overflow: hidden !important;
    background: ${dark ? '#09090b' : '#f4f4f5'} !important;
    display: flex !important; align-items: center !important; justify-content: center !important;
  }
  body::before, body::after { display: none !important; }
  aside.notes, .notes, [data-trev-chrome="1"] { display: none !important; }
  [data-trev-wrap="1"] { display: contents !important; }
  [data-trev-hidden="1"] { display: none !important; }
  [data-trev-show="1"] { display: flex !important; }
  section.slide, section[data-slide] {
    position: relative !important;
    width: 1280px !important; height: 720px !important;
    min-width: 1280px !important; max-width: 1280px !important;
    min-height: 720px !important; max-height: 720px !important;
    margin: 0 !important; flex: 0 0 auto !important;
    overflow: hidden !important; transform-origin: center center !important;
    border-radius: 8px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35);
    animation: none !important;
  }
  [data-trev-editing="1"] {
    outline: 2px solid #38bdf8 !important; outline-offset: 3px; border-radius: 4px;
  }
</style><script>(() => {
  const say = (m) => parent.postMessage({ trevPageError: String(m).slice(0, 300) }, '*');
  addEventListener('error', (e) => say(e.message + (e.lineno ? ' (line ' + e.lineno + ')' : '')));
  addEventListener('unhandledrejection', (e) => say('Unhandled promise rejection: ' + (e.reason && e.reason.message || e.reason)));
  let active = 0;
  let editingEl = null;
  let beforeHtml = '';
  const origActive = new WeakMap();
  const slides = () => [...document.querySelectorAll('section.slide, section[data-slide]')];
  const normalizeDom = () => {
    const list = slides();
    if (!list.length) return;
    const wraps = new Set();
    for (const s of list) {
      if (!origActive.has(s)) origActive.set(s, s.classList.contains('active'));
      let p = s.parentElement;
      while (p && p !== document.body && p !== document.documentElement) {
        wraps.add(p);
        p.setAttribute('data-trev-wrap', '1');
        p = p.parentElement;
      }
    }
    const markChrome = (parent) => {
      if (!parent) return;
      for (const ch of parent.children) {
        if (ch.matches('section.slide, section[data-slide], style, script, link')) continue;
        if (wraps.has(ch)) markChrome(ch);
        else ch.setAttribute('data-trev-chrome', '1');
      }
    };
    markChrome(document.body);
  };
  const fit = () => {
    const cur = slides()[active];
    if (!cur || !innerWidth || !innerHeight) return;
    const pad = document.fullscreenElement ? 0 : 24;
    const k = Math.min((innerWidth - pad) / 1280, (innerHeight - pad) / 720, 2);
    cur.style.transform = 'scale(' + Math.max(0.1, k) + ')';
  };
  const show = (idx) => {
    normalizeDom();
    const list = slides();
    active = Math.max(0, Math.min(idx, list.length - 1));
    list.forEach((s, i) => {
      if (i === active) {
        s.removeAttribute('data-trev-hidden');
        s.classList.add('active');
        if (getComputedStyle(s).display === 'none') s.setAttribute('data-trev-show', '1');
        else s.removeAttribute('data-trev-show');
      } else {
        s.removeAttribute('data-trev-show');
        s.setAttribute('data-trev-hidden', '1');
        s.classList.remove('active');
        s.style.transform = '';
      }
    });
    fit();
  };
  const serializeActive = () => {
    const cur = slides()[active];
    if (!cur) return '';
    const clone = cur.cloneNode(true);
    clone.removeAttribute('data-trev-hidden');
    clone.removeAttribute('data-trev-show');
    if (!origActive.get(cur)) clone.classList.remove('active');
    if (!clone.getAttribute('class')?.trim()) clone.removeAttribute('class');
    clone.style.transform = '';
    clone.style.transformOrigin = '';
    if (!clone.getAttribute('style')?.trim()) clone.removeAttribute('style');
    clone.querySelectorAll('[data-trev-editing]').forEach((n) => {
      n.removeAttribute('data-trev-editing');
      n.removeAttribute('contenteditable');
    });
    return clone.outerHTML;
  };
  const commitEdit = () => {
    if (!editingEl) return;
    const el = editingEl;
    editingEl = null;
    el.removeAttribute('contenteditable');
    el.removeAttribute('data-trev-editing');
    const nextHtml = serializeActive();
    if (nextHtml && nextHtml !== beforeHtml) {
      parent.postMessage({ trevDeckEdit: { index: active, outerHtml: nextHtml } }, '*');
    }
  };
  addEventListener('message', (e) => {
    if (e.source !== parent || !e.data) return;
    if (typeof e.data.trevDeckShow === 'number') {
      commitEdit();
      show(e.data.trevDeckShow);
    }
  });
  addEventListener('resize', fit);
  addEventListener('DOMContentLoaded', () => {
    show(active);
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fit).observe(document.documentElement);
  });
  addEventListener('load', () => {
    show(active);
    if (${JSON.stringify(editable)}) {
      const PICK = 'h1,h2,h3,h4,h5,h6,p,li,td,th,span,strong,em,small,blockquote,figcaption,dt,dd,label,div';
      const BLOCKS = 'h1,h2,h3,h4,h5,h6,p,li,table,section,ul,ol';
      document.addEventListener('dblclick', (e) => {
        const cur = slides()[active];
        if (!cur || !cur.contains(e.target)) return;
        let el = e.target.nodeType === 1 ? e.target : e.target.parentElement;
        while (el && el !== cur) {
          if (el.matches(PICK) && !el.querySelector(BLOCKS) && el.textContent.trim()) break;
          el = el.parentElement;
        }
        if (!el || el === cur || !el.textContent.trim()) return;
        if (editingEl === el) return;
        commitEdit();
        beforeHtml = serializeActive();
        editingEl = el;
        el.setAttribute('contenteditable', 'true');
        el.setAttribute('data-trev-editing', '1');
        el.focus();
      });
      document.addEventListener('focusout', (e) => {
        if (editingEl && e.target === editingEl) setTimeout(commitEdit, 0);
      });
      document.addEventListener('keydown', (e) => {
        if (editingEl && (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter'))) {
          e.preventDefault();
          editingEl.blur();
          return;
        }
        if (!editingEl && ['ArrowLeft', 'ArrowRight', 'f', 'F', 'n', 'N'].includes(e.key)) {
          e.preventDefault();
          parent.postMessage({ trevDeckKey: e.key }, '*');
        }
      });
    } else {
      document.addEventListener('keydown', (e) => {
        if (['ArrowLeft', 'ArrowRight', 'f', 'F', 'n', 'N'].includes(e.key)) {
          e.preventDefault();
          parent.postMessage({ trevDeckKey: e.key }, '*');
        }
      });
    }
  });
})()</script>`;
}

function injectDeckRuntime(html: string, editable: boolean, dark: boolean) {
  const csp = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? '';
  let out = doctype + csp + html.slice(doctype.length);
  const rt = deckRuntime(editable, dark);
  if (/<\/head>/i.test(out)) return out.replace(/<\/head>/i, () => rt + '</head>');
  if (/<\/body>/i.test(out)) return out.replace(/<\/body>/i, () => rt + '</body>');
  return out + rt;
}

// Plays and edits a self-contained .deck.html (1280x720 <section class="slide"> HTML/CSS presentation):
// sandboxed 16:9 scaled iframe, Grid view, Present mode, speaker notes, double-click inline text editing,
// slide reorder/duplicate/delete, and "Revise slide" via AI.
export default function RichDeckViewer({
  html,
  title,
  editable = false,
  initialSlide = 0,
  onSlideChange,
  onChange,
  onRevise,
  onError,
}: {
  html: string;
  title: string;
  editable?: boolean;
  initialSlide?: number;
  onSlideChange?: (index: number) => void;
  onChange?: (nextHtml: string) => void;
  onRevise?: (slideIndex: number, slideTitle: string, instruction: string) => Promise<void>;
  onError?: (message: string) => void;
}) {
  const dark = useStore((s) => s.dark);
  const slides = useMemo(() => parseRichDeck(html), [html]);
  const [pick, setPick] = useState(initialSlide);
  const active = Math.max(0, Math.min(pick, Math.max(0, slides.length - 1)));
  useEffect(() => {
    setPick(initialSlide);
  }, [initialSlide]);
  const onSlideChangeRef = useRef(onSlideChange);
  onSlideChangeRef.current = onSlideChange;
  useEffect(() => {
    onSlideChangeRef.current?.(active);
  }, [active]);
  const [grid, setGrid] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [full, setFull] = useState(false);
  const [revising, setRevising] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<string | null>(null);

  const htmlRef = useRef(html);
  htmlRef.current = html;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    let live = true;
    void withLibs(html).then((h) => live && setDoc(injectDeckRuntime(h, editable, dark)));
    return () => {
      live = false;
    };
  }, [html, editable, dark]);

  useEffect(() => {
    if (!grid) frameRef.current?.contentWindow?.postMessage({ trevDeckShow: active }, '*');
  }, [active, grid, doc]);

  useEffect(() => {
    const onFs = () => setFull(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const present = () => void (document.fullscreenElement ? document.exitFullscreen() : stageRef.current?.requestFullscreen());
  const go = (to: number) => setPick(Math.max(0, Math.min(to, Math.max(0, slides.length - 1))));

  useEffect(() => {
    const handleKey = (key: string) => {
      if (key === 'ArrowLeft') go(active - 1);
      else if (key === 'ArrowRight') go(active + 1);
      else if (key === 'f' || key === 'F') present();
      else if (key === 'n' || key === 'N') setShowNotes((v) => !v);
    };
    const onMsg = (e: MessageEvent) => {
      const win = frameRef.current?.contentWindow;
      if (!win || e.source !== win || !e.data) return;
      const d = e.data as { trevPageError?: unknown; trevDeckEdit?: { index?: unknown; outerHtml?: unknown }; trevDeckKey?: unknown };
      if (typeof d.trevPageError === 'string') return onErrorRef.current?.(d.trevPageError);
      if (typeof d.trevDeckKey === 'string') return handleKey(d.trevDeckKey);
      if (d.trevDeckEdit && typeof d.trevDeckEdit.index === 'number' && typeof d.trevDeckEdit.outerHtml === 'string') {
        const next = replaceSlideHtml(htmlRef.current, d.trevDeckEdit.index, d.trevDeckEdit.outerHtml);
        if (next !== htmlRef.current) onChangeRef.current?.(next);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el || e.ctrlKey || e.metaKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (['ArrowLeft', 'ArrowRight', 'f', 'F', 'n', 'N'].includes(e.key)) {
        e.preventDefault();
        handleKey(e.key);
      }
    };
    addEventListener('message', onMsg);
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('message', onMsg);
      removeEventListener('keydown', onKey);
    };
  }, [active, slides.length]);

  const reviseCurrent = async () => {
    const cur = slides[active];
    if (!cur || !onRevise) return;
    const instruction = (
      await ask({
        title: `Revise slide ${active + 1}`,
        description: `Describe what to change in "${cur.title}". The other slides stay unchanged.`,
        input: '',
        confirm: 'Revise',
      })
    )?.trim();
    if (!instruction) return;
    setRevising(true);
    try {
      await onRevise(active, cur.title, instruction);
    } finally {
      setRevising(false);
    }
  };

  if (!slides.length) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">
        No slides found. Add <code className="mx-1 rounded bg-muted px-1.5 py-0.5">&lt;section class="slide"&gt;…&lt;/section&gt;</code> blocks or switch to Code view.
      </div>
    );
  }

  const cur = slides[active];

  return (
    <div ref={stageRef} className={cn('flex min-h-0 flex-1 flex-col', full && 'bg-background')}>
      {grid && !full ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {slides.map((s, idx) => (
              <div
                key={`${idx}-${s.title}`}
                onClick={() => {
                  setPick(idx);
                  setGrid(false);
                }}
                className={cn(
                  'group flex cursor-pointer flex-col justify-between gap-2 rounded-xl border bg-card p-3 text-left transition-colors hover:border-primary/60 hover:bg-accent/30',
                  idx === active && 'ring-2 ring-primary',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  {s.notes && (
                    <span title={s.notes} className="text-muted-foreground">
                      <StickyNote className="size-3.5" />
                    </span>
                  )}
                </div>
                <p className="line-clamp-2 text-sm font-medium">{s.title}</p>
                {editable && onChange && (
                  <div className="flex items-center justify-end gap-0.5 pt-1 opacity-70 group-hover:opacity-100">
                    <Button variant="ghost" size="icon-sm" className="size-6" disabled={idx === 0} aria-label={`Move slide ${idx + 1} earlier`} onClick={(e) => (e.stopPropagation(), onChange(reorderSlides(html, idx, idx - 1)), setPick(idx - 1))}>
                      <ArrowLeft />
                    </Button>
                    <Button variant="ghost" size="icon-sm" className="size-6" disabled={idx === slides.length - 1} aria-label={`Move slide ${idx + 1} later`} onClick={(e) => (e.stopPropagation(), onChange(reorderSlides(html, idx, idx + 1)), setPick(idx + 1))}>
                      <ArrowRight />
                    </Button>
                    <Button variant="ghost" size="icon-sm" className="size-6" aria-label={`Duplicate slide ${idx + 1}`} onClick={(e) => (e.stopPropagation(), onChange(duplicateSlide(html, idx)), setPick(idx + 1))}>
                      <Copy />
                    </Button>
                    <Button variant="ghost" size="icon-sm" className="size-6" disabled={slides.length <= 1} aria-label={`Delete slide ${idx + 1}`} onClick={(e) => (e.stopPropagation(), onChange(deleteSlide(html, idx)), setPick(Math.min(idx, slides.length - 2)))}>
                      <Trash2 />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col">
          {doc === null ? (
            <div className="min-h-0 flex-1 animate-pulse bg-muted/30" />
          ) : (
            <iframe
              ref={frameRef}
              sandbox="allow-scripts allow-forms"
              srcDoc={doc}
              {...({ csp: CSP } as object)}
              referrerPolicy="no-referrer"
              title={title}
              onLoad={() => frameRef.current?.contentWindow?.postMessage({ trevDeckShow: active }, '*')}
              className="min-h-0 w-full flex-1 border-0 bg-transparent"
            />
          )}
        </div>
      )}

      {showNotes && !grid && !full && (
        <div className="shrink-0 border-t bg-muted/40 px-4 py-2 text-xs">
          <span className="mr-2 font-medium text-muted-foreground">Speaker notes:</span>
          <span className={cn(!cur?.notes && 'text-muted-foreground')}>{cur?.notes || 'No notes for this slide.'}</span>
        </div>
      )}

      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t bg-background px-3 py-1.5 text-xs">
        <Button variant="ghost" size="icon-sm" className="size-7" onClick={() => go(active - 1)} disabled={active === 0} aria-label="Previous slide">
          <ChevronLeft />
        </Button>
        <span className="min-w-12 text-center font-medium tabular-nums">
          {active + 1} / {slides.length}
        </span>
        <Button variant="ghost" size="icon-sm" className="size-7" onClick={() => go(active + 1)} disabled={active === slides.length - 1} aria-label="Next slide">
          <ChevronRight />
        </Button>
        {!full && (
          <Button variant={grid ? 'secondary' : 'ghost'} size="sm" className="h-7 px-2 text-xs" onClick={() => setGrid(!grid)} aria-pressed={grid}>
            <LayoutGrid className="size-3.5" /> Grid
          </Button>
        )}
        {!full && (
          <Button variant={showNotes ? 'secondary' : 'ghost'} size="sm" className="h-7 px-2 text-xs" onClick={() => setShowNotes(!showNotes)} aria-pressed={showNotes} title="Speaker notes (N)">
            <StickyNote className="size-3.5" /> Notes
          </Button>
        )}
        {!full && onRevise && (
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => void reviseCurrent()} disabled={revising}>
            <WandSparkles className="size-3.5" /> Revise slide
          </Button>
        )}
        <span className="flex-1" />
        {editable && !grid && !full && <span className="hidden text-[11px] text-muted-foreground sm:inline">Double-click text on slide to edit</span>}
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={present} title="Present (F; Esc to exit)">
          {full ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />} {full ? 'Exit' : 'Present'}
        </Button>
      </div>
    </div>
  );
}
