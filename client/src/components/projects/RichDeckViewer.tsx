import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ArrowLeft, ArrowRight, ArrowUp, Bold, ChevronLeft, ChevronRight, Copy, Italic, LayoutGrid, Maximize2, Minimize2, StickyNote, Trash2, Undo2, WandSparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useStore } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
  [data-trev-selected="1"] { cursor: move; }
  #trev-deck-overlay {
    position: absolute !important; inset: 0 !important; width: 1280px !important; height: 720px !important;
    pointer-events: none !important; z-index: 2147483647 !important; overflow: visible !important;
  }
  #trev-deck-overlay .trev-sel-box {
    position: absolute; border: 2px solid #38bdf8; box-sizing: border-box; pointer-events: none;
  }
  #trev-deck-overlay .trev-handle {
    position: absolute; width: 10px; height: 10px; background: #ffffff; border: 2px solid #0284c7;
    border-radius: 2px; box-sizing: border-box; pointer-events: auto; transform: translate(-50%, -50%);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
  }
  #trev-deck-overlay .trev-guide {
    position: absolute; background: #f43f5e; pointer-events: none; opacity: 0.9;
  }
  #trev-deck-overlay .trev-hud {
    position: absolute; padding: 2px 6px; border-radius: 4px; background: rgba(15, 23, 42, 0.9);
    color: #f8fafc; font: 600 11px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: nowrap;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35); pointer-events: none;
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
        if (ch.hasAttribute('data-trev-ui') || ch.matches('section.slide, section[data-slide], style, script, link')) continue;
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
  // Free placement & resize: picked elements move by CSS translate and resize via width/height with snap guides.
  let selEl = null;
  let pend = 0;
  let overlay = null;
  let selBox = null;
  let guideLayer = null;
  let hudEl = null;
  const HANDLES = [
    ['nw', '0%', '0%', 'nwse-resize'],
    ['n', '50%', '0%', 'ns-resize'],
    ['ne', '100%', '0%', 'nesw-resize'],
    ['e', '100%', '50%', 'ew-resize'],
    ['se', '100%', '100%', 'nwse-resize'],
    ['s', '50%', '100%', 'ns-resize'],
    ['sw', '0%', '100%', 'nesw-resize'],
    ['w', '0%', '50%', 'ew-resize'],
  ];
  const ensureOverlay = (s) => {
    if (!${JSON.stringify(editable)} || !s) return null;
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'trev-deck-overlay';
      overlay.setAttribute('data-trev-ui', '1');
      selBox = document.createElement('div');
      selBox.className = 'trev-sel-box';
      selBox.setAttribute('data-trev-ui', '1');
      for (const [dir, lx, ty, cur] of HANDLES) {
        const hd = document.createElement('div');
        hd.className = 'trev-handle';
        hd.setAttribute('data-trev-ui', '1');
        hd.setAttribute('data-trev-handle', dir);
        hd.style.left = lx;
        hd.style.top = ty;
        hd.style.cursor = cur;
        selBox.appendChild(hd);
      }
      guideLayer = document.createElement('div');
      guideLayer.setAttribute('data-trev-ui', '1');
      hudEl = document.createElement('div');
      hudEl.className = 'trev-hud';
      hudEl.setAttribute('data-trev-ui', '1');
      hudEl.style.display = 'none';
      overlay.appendChild(guideLayer);
      overlay.appendChild(selBox);
      overlay.appendChild(hudEl);
    }
    if (overlay.parentElement !== s) s.appendChild(overlay);
    return overlay;
  };
  const STYLE = { fontSize: 'px', color: '', backgroundColor: '', fontWeight: '', fontStyle: '', textAlign: '', opacity: '', width: 'px', height: 'px' };
  const curSlide = () => slides()[active];
  const scaleOf = (s) => s.getBoundingClientRect().width / 1280 || 1;
  const boxOf = (el, s) => {
    const k = scaleOf(s);
    const r = el.getBoundingClientRect();
    const sr = s.getBoundingClientRect();
    return { left: (r.left - sr.left) / k, top: (r.top - sr.top) / k, w: r.width / k, h: r.height / k };
  };
  const syncOverlay = () => {
    const s = curSlide();
    if (!selEl || !s || !s.contains(selEl)) {
      if (selBox) selBox.style.display = 'none';
      return;
    }
    ensureOverlay(s);
    const b = boxOf(selEl, s);
    selBox.style.display = 'block';
    selBox.style.left = Math.round(b.left) + 'px';
    selBox.style.top = Math.round(b.top) + 'px';
    selBox.style.width = Math.max(1, Math.round(b.w)) + 'px';
    selBox.style.height = Math.max(1, Math.round(b.h)) + 'px';
  };
  const clearGuides = () => {
    if (guideLayer) guideLayer.textContent = '';
    if (hudEl) hudEl.style.display = 'none';
  };
  const drawGuides = (guides, hudText, anchorBox) => {
    const s = curSlide();
    if (!s) return;
    ensureOverlay(s);
    guideLayer.textContent = '';
    for (const g of guides) {
      const line = document.createElement('div');
      line.className = 'trev-guide';
      line.setAttribute('data-trev-ui', '1');
      if (g.axis === 'x') {
        line.style.left = Math.round(g.pos) + 'px';
        line.style.top = Math.round(g.from) + 'px';
        line.style.width = '1px';
        line.style.height = Math.max(1, Math.round(g.to - g.from)) + 'px';
      } else {
        line.style.left = Math.round(g.from) + 'px';
        line.style.top = Math.round(g.pos) + 'px';
        line.style.width = Math.max(1, Math.round(g.to - g.from)) + 'px';
        line.style.height = '1px';
      }
      guideLayer.appendChild(line);
    }
    if (hudText && anchorBox) {
      hudEl.textContent = hudText;
      hudEl.style.display = 'block';
      hudEl.style.left = Math.max(4, Math.min(1180, Math.round(anchorBox.left + anchorBox.w + 8))) + 'px';
      hudEl.style.top = Math.max(4, Math.min(690, Math.round(anchorBox.top))) + 'px';
    } else {
      hudEl.style.display = 'none';
    }
  };
  const isLayoutWrapper = (el) => {
    if (el.children.length < 2 || el.matches('ul, ol, table, blockquote, pre, figure')) return false;
    for (const ch of el.childNodes) if (ch.nodeType === 3 && ch.textContent.trim()) return false;
    const cs = getComputedStyle(el);
    if (hex(cs.backgroundColor)) return false;
    if (cs.backgroundImage && cs.backgroundImage !== 'none') return false;
    if (cs.boxShadow && cs.boxShadow !== 'none') return false;
    if (parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderRightWidth) > 0 || parseFloat(cs.borderBottomWidth) > 0 || parseFloat(cs.borderLeftWidth) > 0) return false;
    return true;
  };
  const collectTargets = (s, skip) => {
    const out = [];
    const sArea = 1280 * 720;
    for (const el of s.querySelectorAll('*')) {
      if (el === skip || el.hasAttribute('data-trev-ui') || el.contains(skip) || skip.contains(el)) continue;
      if (el.matches('style, script, link, aside.notes, .notes')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (isLayoutWrapper(el)) continue;
      const b = boxOf(el, s);
      if (b.w < 4 || b.h < 4 || b.w * b.h > 0.8 * sArea) continue;
      out.push(b);
    }
    return out;
  };
  const snapAxis = (anchors, refs, selfFrom, selfTo, tol) => {
    let bestD = 0;
    let bestDist = tol + 0.001;
    for (const a of anchors) {
      for (const r of refs) {
        const d = r.pos - a;
        if (Math.abs(d) < bestDist) {
          bestDist = Math.abs(d);
          bestD = d;
        }
      }
    }
    if (bestDist > tol) return { delta: 0, guides: [] };
    const gs = [];
    const seen = new Set();
    for (const a of anchors) {
      const sh = a + bestD;
      for (const r of refs) {
        if (Math.abs(r.pos - sh) <= 0.5 && !seen.has(r.pos)) {
          seen.add(r.pos);
          gs.push({ pos: r.pos, from: Math.min(r.from, selfFrom), to: Math.max(r.to, selfTo) });
        }
      }
    }
    return { delta: bestD, guides: gs };
  };
  const tr = (el) => {
    const v = (el.style.translate || '').split(/\\s+/).map(parseFloat);
    return [v[0] || 0, v[1] || 0];
  };
  const setTr = (el, x, y) => {
    el.style.translate = x || y ? Math.round(x) + 'px ' + Math.round(y) + 'px' : '';
  };
  const hex = (c) => {
    const m = /rgba?\\(([^)]+)\\)/.exec(c || '');
    if (!m) return '';
    const v = m[1].split(/[\\s,\\/]+/).filter(Boolean).map(parseFloat);
    if (v.length > 3 && v[3] === 0) return '';
    return '#' + v.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
  };
  const report = () => {
    const s = curSlide();
    syncOverlay();
    if (!selEl || !s || !s.contains(selEl)) return parent.postMessage({ trevDeckSelect: null }, '*');
    const cs = getComputedStyle(selEl);
    const k = scaleOf(s);
    const r = selEl.getBoundingClientRect();
    const sr = s.getBoundingClientRect();
    const [x, y] = tr(selEl);
    const resized = !!(selEl.style.width || selEl.style.height);
    parent.postMessage({ trevDeckSelect: {
      tag: selEl.tagName.toLowerCase(), moved: !!(x || y || resized),
      hasParent: !!(selEl.parentElement && selEl.parentElement !== s),
      left: Math.round((r.left - sr.left) / k), top: Math.round((r.top - sr.top) / k), w: Math.round(r.width / k), h: Math.round(r.height / k),
      fontSize: Math.round(parseFloat(cs.fontSize)), color: hex(cs.color), bg: hex(cs.backgroundColor),
      bold: parseInt(cs.fontWeight) >= 600, italic: cs.fontStyle === 'italic', align: cs.textAlign, opacity: Math.round(parseFloat(cs.opacity) * 100),
    } }, '*');
  };
  const select = (el) => {
    if (selEl) selEl.removeAttribute('data-trev-selected');
    selEl = el;
    if (el) el.setAttribute('data-trev-selected', '1');
    clearGuides();
    report();
  };
  const commitSoon = () => {
    clearTimeout(pend);
    pend = setTimeout(() => {
      const h = serializeActive();
      if (h) parent.postMessage({ trevDeckEdit: { index: active, outerHtml: h } }, '*');
    }, 300);
  };
  const apply = (d) => {
    const el = selEl;
    const s = curSlide();
    if (!el || !s || !d || typeof d.prop !== 'string') return;
    const { prop, value } = d;
    if (prop === 'parent') {
      if (el.parentElement && el.parentElement !== s) select(el.parentElement);
      return;
    } else if (prop === 'delete') {
      select(null);
      el.remove();
    } else if (prop === 'reset') {
      el.style.translate = '';
      el.style.width = '';
      el.style.height = '';
      el.style.maxWidth = '';
      el.style.maxHeight = '';
      el.style.flexShrink = '';
    } else if (prop === 'left' || prop === 'top') {
      const k = scaleOf(s);
      const r = el.getBoundingClientRect();
      const sr = s.getBoundingClientRect();
      const delta = Number(value) - (prop === 'left' ? (r.left - sr.left) / k : (r.top - sr.top) / k);
      if (!isFinite(delta)) return;
      const [x, y] = tr(el);
      setTr(el, prop === 'left' ? x + delta : x, prop === 'top' ? y + delta : y);
    } else if (prop in STYLE) {
      const unit = STYLE[prop];
      const v = String(value);
      if (unit && !(Number(v) > 0)) return;
      if (prop === 'width' || prop === 'height') {
        el.style.boxSizing = 'border-box';
        el.style.flexShrink = '0';
        el.style.maxWidth = 'none';
        el.style.maxHeight = 'none';
        if (getComputedStyle(el).display === 'inline') el.style.display = 'inline-block';
      }
      el.style[prop] = unit ? v + unit : v;
    } else return;
    report();
    commitSoon();
  };
  const show = (idx) => {
    normalizeDom();
    const list = slides();
    if (idx !== active) select(null);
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
    syncOverlay();
  };
  const serializeActive = () => {
    const cur = slides()[active];
    if (!cur) return '';
    const clone = cur.cloneNode(true);
    clone.querySelectorAll('[data-trev-ui]').forEach((n) => n.remove());
    clone.removeAttribute('data-trev-hidden');
    clone.removeAttribute('data-trev-show');
    if (!origActive.get(cur)) clone.classList.remove('active');
    if (!clone.getAttribute('class')?.trim()) clone.removeAttribute('class');
    clone.style.transform = '';
    clone.style.transformOrigin = '';
    if (!clone.getAttribute('style')?.trim()) clone.removeAttribute('style');
    clone.querySelectorAll('[data-trev-selected]').forEach((n) => n.removeAttribute('data-trev-selected'));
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
    if (e.data.trevDeckStyle) apply(e.data.trevDeckStyle);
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
        select(null);
        beforeHtml = serializeActive();
        editingEl = el;
        el.setAttribute('contenteditable', 'true');
        el.setAttribute('data-trev-editing', '1');
        el.focus();
      });
      document.addEventListener('focusout', (e) => {
        if (editingEl && e.target === editingEl) setTimeout(commitEdit, 0);
      });
      // Resize via corner/edge handles OR click to pick outermost visual block (skipping layout wrappers; click inside picks deeper) & drag with snap guides.
      let drag = null;
      document.addEventListener('pointerdown', (e) => {
        const s = curSlide();
        if (!s || e.button !== 0 || (editingEl && editingEl.contains(e.target))) return;
        const hdEl = e.target.closest ? e.target.closest('[data-trev-handle]') : null;
        if (hdEl && selEl && s.contains(selEl)) {
          e.preventDefault();
          try { hdEl.setPointerCapture?.(e.pointerId); } catch {}
          drag = {
            kind: 'resize',
            handle: hdEl.getAttribute('data-trev-handle'),
            el: selEl,
            x0: e.clientX,
            y0: e.clientY,
            t: tr(selEl),
            hadW: selEl.style.width,
            hadH: selEl.style.height,
            start: boxOf(selEl, s),
            k: scaleOf(s),
            targets: collectTargets(s, selEl),
            moved: false,
          };
          return;
        }
        if (editingEl) editingEl.blur(); // the preventDefault below would keep focus in it
        if (!s.contains(e.target) || e.target === s || e.target.closest?.('[data-trev-ui]')) return select(null);
        e.preventDefault();
        const chain = [];
        for (let n = e.target.nodeType === 1 ? e.target : e.target.parentElement; n && n !== s; n = n.parentElement) chain.unshift(n);
        const area = (n) => n.getBoundingClientRect().width * n.getBoundingClientRect().height;
        const inSel = selEl && chain.includes(selEl);
        if (!inSel) {
          let top = 0;
          while (top < chain.length - 1 && (area(chain[top]) > 0.8 * area(s) || isLayoutWrapper(chain[top]))) top++;
          select(chain[top]);
        }
        drag = {
          kind: 'move',
          el: selEl,
          x0: e.clientX,
          y0: e.clientY,
          t: tr(selEl),
          start: boxOf(selEl, s),
          k: scaleOf(s),
          targets: collectTargets(s, selEl),
          moved: false,
          deeper: inSel ? chain[chain.indexOf(selEl) + 1] : null,
        };
      });
      document.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const s = curSlide();
        if (!s) return;
        const dxScreen = e.clientX - drag.x0;
        const dyScreen = e.clientY - drag.y0;
        if (!drag.moved && Math.hypot(dxScreen, dyScreen) < 3) return;
        drag.moved = true;
        const dx = dxScreen / drag.k;
        const dy = dyScreen / drag.k;
        const xRefs = [
          { pos: 0, from: 0, to: 720 },
          { pos: 640, from: 0, to: 720 },
          { pos: 1280, from: 0, to: 720 },
          ...drag.targets.flatMap((t) => [
            { pos: t.left, from: t.top, to: t.top + t.h },
            { pos: t.left + t.w / 2, from: t.top, to: t.top + t.h },
            { pos: t.left + t.w, from: t.top, to: t.top + t.h },
          ]),
        ];
        const yRefs = [
          { pos: 0, from: 0, to: 1280 },
          { pos: 360, from: 0, to: 1280 },
          { pos: 720, from: 0, to: 1280 },
          ...drag.targets.flatMap((t) => [
            { pos: t.top, from: t.left, to: t.left + t.w },
            { pos: t.top + t.h / 2, from: t.left, to: t.left + t.w },
            { pos: t.top + t.h, from: t.left, to: t.left + t.w },
          ]),
        ];
        if (drag.kind === 'move') {
          const candLeft = drag.start.left + dx;
          const candTop = drag.start.top + dy;
          const sx = e.altKey ? { delta: 0, guides: [] } : snapAxis([candLeft, candLeft + drag.start.w / 2, candLeft + drag.start.w], xRefs, candTop, candTop + drag.start.h, 6);
          const sy = e.altKey ? { delta: 0, guides: [] } : snapAxis([candTop, candTop + drag.start.h / 2, candTop + drag.start.h], yRefs, candLeft, candLeft + drag.start.w, 6);
          const finalDx = dx + sx.delta;
          const finalDy = dy + sy.delta;
          setTr(drag.el, drag.t[0] + finalDx, drag.t[1] + finalDy);
          const b = { left: candLeft + sx.delta, top: candTop + sy.delta, w: drag.start.w, h: drag.start.h };
          const gs = [
            ...sx.guides.map((g) => ({ axis: 'x', pos: g.pos, from: Math.min(g.from, b.top), to: Math.max(g.to, b.top + b.h) })),
            ...sy.guides.map((g) => ({ axis: 'y', pos: g.pos, from: Math.min(g.from, b.left), to: Math.max(g.to, b.left + b.w) })),
          ];
          syncOverlay();
          drawGuides(gs, Math.round(b.left) + ', ' + Math.round(b.top), b);
          return;
        }
        // Resize with content-overflow clamp and opposite-edge anchoring
        const hd = drag.handle;
        const hasE = hd.includes('e');
        const hasW = hd.includes('w');
        const hasS = hd.includes('s');
        const hasN = hd.includes('n');
        const minSize = 24;
        const anchorL = drag.start.left;
        const anchorR = drag.start.left + drag.start.w;
        const anchorT = drag.start.top;
        const anchorB = drag.start.top + drag.start.h;
        let left = anchorL;
        let top = anchorT;
        let right = anchorR;
        let bottom = anchorB;
        if (hasE) right = Math.max(left + minSize, right + dx);
        if (hasW) left = Math.min(right - minSize, left + dx);
        if (hasS) bottom = Math.max(top + minSize, bottom + dy);
        if (hasN) top = Math.min(bottom - minSize, top + dy);
        const gs = [];
        if (!e.altKey && !e.shiftKey) {
          if (hasE || hasW) {
            const sx = snapAxis([hasE ? right : left], xRefs, top, bottom, 6);
            if (sx.guides.length) {
              if (hasE && right + sx.delta >= left + minSize) right += sx.delta;
              else if (hasW && left + sx.delta <= right - minSize) left += sx.delta;
              for (const g of sx.guides) gs.push({ axis: 'x', pos: g.pos, from: Math.min(g.from, top), to: Math.max(g.to, bottom) });
            }
          }
          if (hasN || hasS) {
            const sy = snapAxis([hasS ? bottom : top], yRefs, left, right, 6);
            if (sy.guides.length) {
              if (hasS && bottom + sy.delta >= top + minSize) bottom += sy.delta;
              else if (hasN && top + sy.delta <= bottom - minSize) top += sy.delta;
              for (const g of sy.guides) gs.push({ axis: 'y', pos: g.pos, from: Math.min(g.from, left), to: Math.max(g.to, right) });
            }
          }
        }
        if (e.shiftKey && (hasE || hasW) && (hasN || hasS) && drag.start.w > 0 && drag.start.h > 0) {
          const ratio = drag.start.w / drag.start.h;
          let w = right - left;
          let h = bottom - top;
          if (w / h > ratio) h = Math.max(minSize, w / ratio);
          else w = Math.max(minSize, h * ratio);
          if (hasW) left = right - w;
          else right = left + w;
          if (hasN) top = bottom - h;
          else bottom = top + h;
        }
        let newW = Math.max(minSize, Math.round(right - left));
        let newH = Math.max(minSize, Math.round(bottom - top));
        drag.el.style.boxSizing = 'border-box';
        drag.el.style.flexShrink = '0';
        drag.el.style.maxWidth = 'none';
        drag.el.style.maxHeight = 'none';
        if (getComputedStyle(drag.el).display === 'inline') drag.el.style.display = 'inline-block';
        drag.el.style.width = hasE || hasW ? newW + 'px' : drag.hadW;
        drag.el.style.height = hasN || hasS ? newH + 'px' : drag.hadH;
        const noWrap = ['IMG', 'SVG', 'VIDEO', 'CANVAS', 'HR', 'IFRAME'].includes(drag.el.tagName);
        if (!noWrap) {
          const overW = drag.el.scrollWidth - drag.el.clientWidth;
          if (overW > 1) {
            newW = Math.ceil((hasE || hasW ? newW : drag.el.getBoundingClientRect().width / drag.k) + overW);
            drag.el.style.width = newW + 'px';
          }
          const overH = drag.el.scrollHeight - drag.el.clientHeight;
          if (overH > 1) {
            newH = Math.ceil((hasN || hasS ? newH : drag.el.getBoundingClientRect().height / drag.k) + overH);
            drag.el.style.height = newH + 'px';
          }
        }
        setTr(drag.el, drag.t[0], drag.t[1]);
        const cur = boxOf(drag.el, s);
        const wantLeft = hasW ? anchorR - cur.w : hasE ? anchorL : cur.left;
        const wantTop = hasN ? anchorB - cur.h : hasS ? anchorT : cur.top;
        setTr(drag.el, drag.t[0] + (wantLeft - cur.left), drag.t[1] + (wantTop - cur.top));
        const finalBox = boxOf(drag.el, s);
        syncOverlay();
        drawGuides(gs, Math.round(finalBox.w) + ' × ' + Math.round(finalBox.h), finalBox);
      });
      const endDrag = () => {
        const d = drag;
        drag = null;
        clearGuides();
        if (!d) return;
        if (d.moved) (report(), commitSoon());
        else if (d.deeper) select(d.deeper);
      };
      document.addEventListener('pointerup', endDrag);
      document.addEventListener('pointercancel', endDrag);
      addEventListener('blur', endDrag);
      document.addEventListener('keydown', (e) => {
        if (editingEl && (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter'))) {
          e.preventDefault();
          editingEl.blur();
          return;
        }
        if (!editingEl && selEl) {
          const step = e.shiftKey ? 10 : 1;
          const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
          if (by) {
            e.preventDefault();
            const [x, y] = tr(selEl);
            setTr(selEl, x + by[0], y + by[1]);
            report();
            return commitSoon();
          }
          if (e.key === 'Delete' || e.key === 'Backspace') return (e.preventDefault(), apply({ prop: 'delete' }));
          if (e.key === 'Escape') return (e.preventDefault(), select(null));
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

// What the iframe reports about the element picked on the slide, in slide pixels (1280x720).
interface Picked {
  tag: string;
  moved: boolean;
  hasParent?: boolean;
  left: number;
  top: number;
  w: number;
  h: number;
  fontSize: number;
  color: string;
  bg: string;
  bold: boolean;
  italic: boolean;
  align: string;
  opacity: number;
}

// A number box that keeps what is being typed: the value the iframe reports back arrives a moment later.
function NumField({ label, value, min, onSet }: { label: string; value: number; min: number; onSet: (v: string) => void }) {
  const [v, setV] = useState(String(value));
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setV(String(value));
  }, [value]);
  return (
    <Input
      type="number"
      min={min}
      className="h-7 px-1.5 text-xs"
      value={v}
      onFocus={() => (typing.current = true)}
      onBlur={() => ((typing.current = false), setV(String(value)))}
      onChange={(e) => (setV(e.target.value), e.target.value !== '' && Number.isFinite(+e.target.value) && onSet(e.target.value))}
      aria-label={label}
    />
  );
}

function PropsPanel({ p, set }: { p: Picked; set: (prop: string, value: string | number) => void }) {
  const num = (label: string, value: number, prop: string, min = 0) => (
    <label className="flex items-center gap-1">
      <span className="w-5 shrink-0 text-muted-foreground">{label}</span>
      <NumField label={`${label} of the selected element`} value={value} min={min} onSet={(v) => set(prop, v)} />
    </label>
  );
  const toggle = (on: boolean, label: string, icon: ReactNode, onClick: () => void) => (
    <Button variant={on ? 'secondary' : 'ghost'} size="icon-sm" className="size-7" aria-pressed={on} aria-label={label} title={label} onClick={onClick}>
      {icon}
    </Button>
  );
  return (
    <div className="flex w-52 shrink-0 flex-col gap-3 overflow-y-auto border-l bg-background p-3 text-xs" aria-label="Element properties">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium">
          Selected <code className="rounded bg-muted px-1">&lt;{p.tag}&gt;</code>
        </p>
        {p.hasParent && (
          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" onClick={() => set('parent', '')} title="Select parent container">
            <ArrowUp className="size-3" /> Parent
          </Button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {num('X', p.left, 'left', -2000)}
        {num('Y', p.top, 'top', -2000)}
        {num('W', p.w, 'width', 1)}
        {num('H', p.h, 'height', 1)}
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-muted-foreground">Text</span>
        <div className="grid grid-cols-2 gap-1.5">{num('Aa', p.fontSize, 'fontSize', 1)}</div>
        <div className="flex gap-0.5">
          {toggle(p.bold, 'Bold', <Bold />, () => set('fontWeight', p.bold ? '400' : '700'))}
          {toggle(p.italic, 'Italic', <Italic />, () => set('fontStyle', p.italic ? 'normal' : 'italic'))}
          {toggle(p.align === 'left' || p.align === 'start', 'Align left', <AlignLeft />, () => set('textAlign', 'left'))}
          {toggle(p.align === 'center', 'Align center', <AlignCenter />, () => set('textAlign', 'center'))}
          {toggle(p.align === 'right' || p.align === 'end', 'Align right', <AlignRight />, () => set('textAlign', 'right'))}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Text color</span>
          <input type="color" className="h-7 w-10 cursor-pointer rounded border bg-transparent" value={p.color || '#000000'} onChange={(e) => set('color', e.target.value)} />
        </label>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="trev-deck-fill" className="text-muted-foreground">
            Fill
          </label>
          <span className="flex items-center gap-1">
            <Button variant="ghost" size="sm" className="h-7 px-1.5 text-xs" disabled={!p.bg} onClick={() => set('backgroundColor', 'transparent')}>
              None
            </Button>
            <input id="trev-deck-fill" type="color" className={cn('h-7 w-10 cursor-pointer rounded border bg-transparent', !p.bg && 'opacity-30')} value={p.bg || '#ffffff'} onChange={(e) => set('backgroundColor', e.target.value)} />
          </span>
        </div>
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">Opacity</span>
          <NumField label="Opacity in percent" value={p.opacity} min={0} onSet={(v) => set('opacity', String(Math.min(100, Math.max(0, +v)) / 100))} />
        </label>
      </div>
      <div className="mt-auto flex flex-col gap-1.5">
        <Button variant="outline" size="sm" className="h-7 text-xs" disabled={!p.moved} onClick={() => set('reset', '')}>
          <Undo2 className="size-3.5" /> Back to its place
        </Button>
        <Button variant="outline" size="sm" className="h-7 text-xs text-destructive" onClick={() => set('delete', '')}>
          <Trash2 className="size-3.5" /> Delete element
        </Button>
        <p className="text-[11px] text-muted-foreground">Drag to move · pull handles to resize (Shift keeps ratio, Alt turns off snap) · arrows nudge (Shift ×10) · Esc to deselect</p>
      </div>
    </div>
  );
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
// sandboxed 16:9 scaled iframe, Grid view, Present mode, speaker notes, double-click inline text editing, click to pick
// an element then drag it or set its position, size, text and colours in the properties panel,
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

  const [picked, setPicked] = useState<Picked | null>(null);
  // The deck the iframe's DOM already shows because the edit came from it: no reload, so a drag or the picked element survives.
  const liveRef = useRef<string | null>(null);
  const builtFor = useRef('');
  useEffect(() => {
    const key = `${editable}:${dark}`;
    if (html === liveRef.current && builtFor.current === key && frameRef.current) return;
    liveRef.current = null;
    builtFor.current = key;
    let live = true;
    void withLibs(html).then((h) => live && setDoc(injectDeckRuntime(h, editable, dark)));
    return () => {
      live = false;
    };
  }, [html, editable, dark, grid]);
  const setProp = (prop: string, value: string | number) => frameRef.current?.contentWindow?.postMessage({ trevDeckStyle: { prop, value } }, '*');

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
      const d = e.data as { trevPageError?: unknown; trevDeckEdit?: { index?: unknown; outerHtml?: unknown }; trevDeckKey?: unknown; trevDeckSelect?: unknown };
      if (typeof d.trevPageError === 'string') return onErrorRef.current?.(d.trevPageError);
      if (typeof d.trevDeckKey === 'string') return handleKey(d.trevDeckKey);
      if ('trevDeckSelect' in d) return setPicked(d.trevDeckSelect && typeof d.trevDeckSelect === 'object' ? (d.trevDeckSelect as Picked) : null);
      if (d.trevDeckEdit && typeof d.trevDeckEdit.index === 'number' && typeof d.trevDeckEdit.outerHtml === 'string') {
        const next = replaceSlideHtml(htmlRef.current, d.trevDeckEdit.index, d.trevDeckEdit.outerHtml);
        if (next !== htmlRef.current) {
          liveRef.current = next;
          onChangeRef.current?.(next);
        }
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
        <div className="relative flex min-h-0 flex-1">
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
              onLoad={() => (setPicked(null), frameRef.current?.contentWindow?.postMessage({ trevDeckShow: active }, '*'))}
              className="min-h-0 min-w-0 flex-1 border-0 bg-transparent"
            />
          )}
          {editable && picked && !full && <PropsPanel p={picked} set={setProp} />}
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
        {editable && !grid && !full && <span className="hidden text-[11px] text-muted-foreground sm:inline">Click to select, drag/resize with snap guides · double-click text to edit</span>}
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={present} title="Present (F; Esc to exit)">
          {full ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />} {full ? 'Exit' : 'Present'}
        </Button>
      </div>
    </div>
  );
}
