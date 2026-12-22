import { Bot } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { modelsQuery } from '@/api/queries.ts';
import { emojiUrl } from '@/lib/emoji.ts';
import { iconFor, LOGOS, providerIconFor, type Icon, type LogoKey } from '@/lib/model-icons.ts';
import type { Provider } from '@/types.ts';
import { cn } from '@/lib/utils';

// Each logo is a small SVG file (assets/lobe-icons, made by scripts/lobe-icons.mjs), loaded when it is first shown.
const urls = import.meta.glob<string>('../../assets/lobe-icons/*.svg', { eager: true, query: '?no-inline', import: 'default' });
const logoUrl = (key: LogoKey) => urls[`../../assets/lobe-icons/${key}.svg`];
const COLOUR = new Set<string>(LOGOS.filter((l) => l.colour).map((l) => l.key));

// An icon already worked out (iconFor / providerIconFor): the logo, the emoji, or a robot for null. Sized by className.
export function IconView({ icon: i, className }: { icon: Icon | null; className?: string }) {
  if (!i) return <Bot className={cn('shrink-0 text-muted-foreground', className)} aria-hidden />;
  if ('image' in i) return <img src={i.image} alt="" draggable={false} referrerPolicy="no-referrer" className={cn('shrink-0 rounded-sm object-contain', className)} />;
  if ('emoji' in i)
    // drawn in an SVG so it scales with the box like the logos do
    return (
      <svg viewBox="0 0 24 24" className={cn('shrink-0 overflow-visible', className)} aria-hidden>
        <image href={emojiUrl(i.emoji)} x="2" y="2" width="20" height="20" />
      </svg>
    );
  const url = logoUrl(i.logo);
  if (COLOUR.has(i.logo)) return <img src={url} alt="" loading="lazy" draggable={false} className={cn('shrink-0', className)} />;
  // one-colour logos are a stencil filled with the text colour, so they follow the theme
  return <span aria-hidden className={cn('inline-block shrink-0 bg-current mask-contain mask-center mask-no-repeat', className)} style={{ maskImage: `url(${url})`, WebkitMaskImage: `url(${url})` }} />;
}

// A model's icon: the one the user picked, else the logo its name suggests, else a robot.
export default function ModelIcon({ model, icon, className }: { model: string; icon?: string | null; className?: string }) {
  return <IconView icon={iconFor(model, icon)} className={className} />;
}

// The icon of a model of any one provider (not only the one the page is on): the one picked on the provider's Models tab, else
// the logo its name suggests.
export function ProviderModelIcon({ providerId, model, className }: { providerId?: string; model: string; className?: string }) {
  const picked = useQuery(modelsQuery(providerId ?? '')).data?.find((m) => m.id === model)?.icon;
  return <ModelIcon model={model} icon={picked} className={className} />;
}

// A provider's icon: the one the user picked, else from its name and address, else a robot.
export function ProviderIcon({ provider, className }: { provider: Pick<Provider, 'name' | 'base_url' | 'kind' | 'icon'>; className?: string }) {
  return <IconView icon={providerIconFor(provider, provider.icon)} className={className} />;
}
