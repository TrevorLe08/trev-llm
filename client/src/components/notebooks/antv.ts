import { Infographic, getFonts, registerFont } from '@antv/infographic';
import type { PosterStyle } from '@/types.ts';
import { STYLES, type Section, type Size } from '@/lib/infographic.ts';

// AntV loads every font it knows from its CDN on each render: the same fonts with no files, so it loads none (the poster uses
// the app's). It keeps a font under its bare name and hands it back quoted.
for (const f of getFonts()) registerFont({ ...f, fontFamily: f.fontFamily.replace(/^["']|["']$/g, ''), fontWeight: {} });

export interface Card extends Size {
  x: number; // the left and top of its viewBox
  y: number;
  markup: string; // what is inside its <svg>
}

// Each card of a poster drawn by AntV Infographic off screen, as SVG. Its ids are made from what they name (an icon's hash,
// a gradient's colour), so two cards with the same id have the same thing under it: kept, since AntV's removeIds turns the
// gradients into data: URLs that browsers do not follow.
export async function drawCards(sections: Section[], style: PosterStyle, font: string): Promise<Record<string, Card>> {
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
      const ig = new Infographic({ container: box, template: s.variant, ...(s.antv.design && { design: s.antv.design }), data: s.antv.data, themeConfig: { colorPrimary: palette[0], colorBg: colors.panel, palette, base: { text: { 'font-family': font } } } });
      const loaded = new Promise<void>((done) => {
        ig.on('loaded', () => done());
        setTimeout(done, 3000); // an icon that never loads does not hold the poster up
      });
      ig.render();
      await loaded;
      const url = await ig.toDataURL({ type: 'svg' });
      ig.destroy();
      const svg = new DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml').documentElement;
      const [x, y, w, h] = (svg.getAttribute('viewBox') ?? '0 0 0 0').split(/[\s,]+/).map(Number);
      if (w > 0 && h > 0) out[s.key] = { x, y, w, h, markup: svg.innerHTML };
    }
    return out;
  } finally {
    host.remove();
  }
}
