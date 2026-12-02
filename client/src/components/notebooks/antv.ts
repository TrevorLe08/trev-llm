import { Defs, Ellipse, Group, Infographic, ItemDesc, ItemIcon, ItemLabel, Path, Rect, getFonts, getItemProps, jsx, registerFont, registerItem, type JSXElement } from '@antv/infographic';
import type { PosterStyle } from '@/types.ts';
import { STYLES, wrap, type Section, type Size } from '@/lib/infographic.ts';

// AntV loads every font it knows from its CDN on each render: the same fonts with no files, so it loads none (the poster uses
// the app's). It keeps a font under its bare name and hands it back quoted.
for (const f of getFonts()) registerFont({ ...f, fontFamily: f.fontFamily.replace(/^["']|["']$/g, ''), fontWeight: {} });

// --- Cards in the look of AntV's candy, ribbon and badge cards, whose text boxes are a fixed size (a long text ran out of
// them, a short one was 10 or 11 px): here the text is 18 and 16 px, as wide as the card, and every card of a group as tall
// as its longest text needs (AntV's grid gives every card the size of the first).
let font = 'system-ui, sans-serif';
let ctx: CanvasRenderingContext2D | null = null;
const measure = (text: string, size: number, bold: boolean) => {
  ctx ??= document.createElement('canvas').getContext('2d')!;
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${font}`;
  return ctx.measureText(text).width;
};
const LABEL = 18;
const DESC = 16;
const LABEL_LH = 1.3;
const DESC_LH = 1.45;
// the height of a label and a text in boxes `lw` and `dw` wide, with a line to spare: the browser may break a line sooner
const textH = (s: string | undefined, w: number, size: number, lh: number, bold: boolean) => (s ? (wrap(s, w, size, bold, measure).length + (bold ? 0 : 0.3)) * size * lh : 0);
type Datum = { label?: string; desc?: string };
const tallest = (items: Datum[], f: (d: Datum) => number) => Math.ceil(Math.max(...items.map(f)));
const darken = (hex: string, by: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - by)).toString(16).padStart(2, '0')).join('')}`;
const h = jsx as (type: unknown, props: Record<string, unknown>) => JSXElement;
const label = (indexes: number[], text: string | undefined, x: number, y: number, width: number, fill: string) =>
  h(ItemLabel, { indexes, x, y, width, height: textH(text, width, LABEL, LABEL_LH, true), fontSize: LABEL, lineHeight: LABEL_LH, fontWeight: 'bold', alignHorizontal: 'left', alignVertical: 'top', fill, children: text });
const desc = (indexes: number[], text: string | undefined, x: number, y: number, width: number, fill: string) =>
  text ? h(ItemDesc, { indexes, x, y, width, height: textH(text, width, DESC, DESC_LH, false), fontSize: DESC, lineHeight: DESC_LH, wordWrap: true, alignHorizontal: 'left', alignVertical: 'top', fill, children: text }) : null;
type Props = { width: number; indexes: number[]; datum: Datum; data: { items: Datum[] }; themeColors: Record<string, string> };
const card = (name: string, draw: (p: Props, rest: Record<string, unknown>) => JSXElement) =>
  registerItem(name, {
    component: (props: Record<string, unknown>) => {
      const [p, rest] = getItemProps(props as never, ['width']) as unknown as [Props, Record<string, unknown>];
      return draw({ ...p, width: p.width ?? 300 }, rest);
    },
    composites: ['icon', 'label', 'desc'],
  });

// candy: a soft card, a white curl in its top right corner holding the icon
card('trev-candy', ({ width: w, indexes, datum, data, themeColors: c }, rest) => {
  const lw = w - 44 - 44;
  const height = tallest(data.items, (d) => 20 + textH(d.label, lw, LABEL, LABEL_LH, true) + 10 + textH(d.desc, w - 44, DESC, DESC_LH, false) + 22);
  const top = 20 + textH(datum.label, lw, LABEL, LABEL_LH, true) + 10;
  return h(Group, {
    ...rest,
    children: [
      h(Rect, { x: 0, y: 0, width: w, height, rx: 22, ry: 22, fill: c.colorPrimaryBg, stroke: c.colorPrimary, 'data-element-type': 'shape' }),
      h(Path, { x: w - 85, y: 0.5, width: 85, height: 65, fill: c.colorBg, 'data-element-type': 'shape', d: 'M0 0H62.4495C74.9557 0 85.4549 10.8574 84.4557 23.1875V60.1875L77.8772 62.5839C64.3776 67.6876 48.51 64.6893 37.8662 53.7441L10.2361 25.3312C4.91402 19.8571 1.65356 13.1736 0.435652 6.21819L0 0Z' }),
      h(ItemIcon, { indexes, x: w - 50, y: 12, width: 34, height: 34, size: 34, fill: c.colorPrimary }),
      label(indexes, datum.label, 22, 20, lw, c.colorText),
      desc(indexes, datum.desc, 22, top, w - 44, c.colorTextSecondary),
    ],
  });
});

// ribbon: a coloured band across the top with a folded corner, the icon beside the label under it
card('trev-ribbon', ({ width: w, indexes, datum, data, themeColors: c }, rest) => {
  const band = 34;
  const lw = w - 16 - 30 - 12 - 16;
  const body = (d: Datum) => Math.max(30, textH(d.label, lw, LABEL, LABEL_LH, true));
  const height = tallest(data.items, (d) => band + 16 + body(d) + 10 + textH(d.desc, w - 32, DESC, DESC_LH, false) + 18);
  const id = `${c.colorPrimary}-trev-ribbon`;
  return h(Group, {
    ...rest,
    children: [
      h(Defs, { children: h('linearGradient', { id, x1: '0%', y1: '0%', x2: '100%', y2: '0%', children: [h('stop', { offset: '0%', stopColor: c.colorPrimary }), h('stop', { offset: '100%', stopColor: darken(c.colorPrimary, 0.25) })] }) }),
      h(Rect, { x: 0, y: 0, width: w, height, rx: 10, ry: 10, fill: c.colorBgElevated, stroke: c.colorPrimaryBg, strokeWidth: 1.5, 'data-element-type': 'shape' }),
      h(Rect, { x: 0, y: 0, width: w, height: band, rx: 10, ry: 10, fill: `url(#${id})`, 'data-element-type': 'shape' }),
      h(Rect, { x: 0, y: 10, width: w, height: band - 10, fill: `url(#${id})`, 'data-element-type': 'shape' }),
      h(Path, { x: w - 24, y: band, width: 20, height: 8, fill: darken(c.colorPrimary, 0.4), d: 'M0,0 L20,0 L15,8 L5,8 Z', 'data-element-type': 'shape' }),
      h(ItemIcon, { indexes, x: 16, y: band + 16, size: 30, width: 30, height: 30, fill: c.colorPrimary }),
      label(indexes, datum.label, 16 + 30 + 12, band + 16, lw, c.colorText),
      desc(indexes, datum.desc, 16, band + 16 + body(datum) + 10, w - 32, c.colorTextSecondary),
    ],
  });
});

// badge: a round gradient badge holding the icon, the label and its text beside it
card('trev-badge', ({ width: w, indexes, datum, data, themeColors: c }, rest) => {
  const x = 18 + 48 + 16;
  const tw = w - x - 18;
  const height = tallest(data.items, (d) => Math.max(18 + 48, 18 + textH(d.label, tw, LABEL, LABEL_LH, true) + 6 + textH(d.desc, tw, DESC, DESC_LH, false)) + 18);
  const id = `${c.colorPrimary}-trev-badge`;
  return h(Group, {
    ...rest,
    children: [
      h(Defs, { children: h('radialGradient', { id, cx: '50%', cy: '50%', r: '50%', children: [h('stop', { offset: '0%', stopColor: c.colorPrimary }), h('stop', { offset: '100%', stopColor: darken(c.colorPrimary, 0.3) })] }) }),
      h(Rect, { x: 0, y: 0, width: w, height, rx: 14, ry: 14, fill: c.colorPrimaryBg, 'data-element-type': 'shape' }),
      h(Ellipse, { x: 18, y: 18, width: 48, height: 48, fill: `url(#${id})`, 'data-element-type': 'shape' }),
      h(ItemIcon, { indexes, x: 18 + 12, y: 18 + 12, size: 24, width: 24, height: 24, fill: c.colorWhite ?? '#ffffff' }),
      label(indexes, datum.label, x, 18, tw, c.colorText),
      desc(indexes, datum.desc, x, 18 + textH(datum.label, tw, LABEL, LABEL_LH, true) + 6, tw, c.colorTextSecondary),
    ],
  });
});

export interface Card extends Size {
  x: number; // the left and top of its viewBox
  y: number;
  markup: string; // what is inside its <svg>
}

// Each card of a poster drawn by AntV Infographic off screen, as SVG. Its ids are made from what they name (an icon's hash,
// a gradient's colour), so two cards with the same id have the same thing under it: kept, since AntV's removeIds turns the
// gradients into data: URLs that browsers do not follow.
export async function drawCards(sections: Section[], style: PosterStyle, fontFamily: string): Promise<Record<string, Card>> {
  font = fontFamily;
  const { colors, palette } = STYLES[style];
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:1000px;visibility:hidden';
  document.body.append(host);
  try {
    const out: Record<string, Card> = {};
    for (const s of sections) {
      if (!s.antv) continue; // an own layout, drawn with the poster
      const box = document.createElement('div');
      host.append(box);
      const ig = new Infographic({ container: box, template: s.antv.template ?? s.variant, ...(s.antv.design && { design: s.antv.design }), data: s.antv.data, themeConfig: { colorPrimary: palette[0], colorBg: colors.panel, palette, base: { text: { 'font-family': fontFamily } } } });
      const loaded = new Promise<void>((done) => {
        const late = setTimeout(done, 3000); // an icon that never loads does not hold the poster up
        ig.on('loaded', () => (clearTimeout(late), done()));
      });
      ig.render();
      await loaded;
      const url = await ig.toDataURL({ type: 'svg' });
      ig.destroy();
      const svg = new DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml').documentElement;
      if (svg.nodeName !== 'svg' || svg.querySelector('parsererror')) continue; // not drawn: the poster's own layout shows instead
      safeSvg(svg);
      const [x, y, w, h] = (svg.getAttribute('viewBox') ?? '0 0 0 0').split(/[\s,]+/).map(Number);
      if (w > 0 && h > 0) out[s.key] = { x, y, w, h, markup: svg.innerHTML };
    }
    return out;
  } finally {
    host.remove();
  }
}

// The card goes into the page as markup: what could run code (scripts, embedded pages, on* handlers, javascript: links)
// is taken out. Text the model wrote is in it, and AntV draws text in <foreignObject>, which stays.
export function safeSvg(svg: Element) {
  for (const el of svg.querySelectorAll('script, iframe, object, embed')) el.remove();
  for (const el of [svg, ...svg.querySelectorAll('*')])
    for (const a of [...el.attributes]) if (/^on/i.test(a.name) || (/href$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
}
