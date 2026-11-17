import { useEffect, useRef, type RefObject } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Infographic as Antv, getFonts, registerFont } from '@antv/infographic';
import { Lightbulb } from 'lucide-react';
import type { InfographicContent } from '@/types.ts';
import { THEMES, type ThemeName } from '@/lib/infographic.ts';
import { antvData } from '@/lib/antv.ts';
import { FONT, ICONS } from '@/components/notebooks/Infographic.tsx';

// AntV loads every font it knows from its CDN on each render: the same fonts with no files, so it loads none (the poster uses
// the app's). It keeps a font under its bare name and hands it back quoted.
for (const f of getFonts()) registerFont({ ...f, fontFamily: f.fontFamily.replace(/^["']|["']$/g, ''), fontWeight: {} });

const iconUri = (name: string) => {
  const Icon = ICONS[name.toLowerCase()] ?? Lightbulb;
  return `data:image/svg+xml,${encodeURIComponent(renderToStaticMarkup(<Icon />))}`;
};

// A Studio infographic drawn by AntV Infographic with one of its templates (lib/antv.ts), loaded only when picked.
// `save` is given what saves it as a file.
export default function AntvInfographic({ data, template, theme, save }: { data: InfographicContent; template: string; theme: ThemeName; save: RefObject<((type: 'svg' | 'png') => Promise<Blob>) | null> }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = THEMES[theme];
    const ig = new Antv({
      container: box.current!,
      width: '100%',
      template,
      data: antvData(data, template, iconUri),
      themeConfig: { colorPrimary: c.accent, colorBg: c.bg, base: { text: { 'font-family': FONT } } },
    });
    ig.render();
    save.current = async (type) => (await fetch(await ig.toDataURL({ type }))).blob();
    return () => ig.destroy();
  }, [data, template, theme, save]);
  return <div ref={box} className="[&>svg]:block [&>svg]:h-auto [&>svg]:w-full" />;
}
