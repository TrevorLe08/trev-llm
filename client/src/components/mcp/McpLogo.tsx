import { useState } from 'react';
import { BookOpen, Brain, ChartColumn, Clapperboard, Code, Compass, Dna, FileSearch, FolderOpen, Globe, HardDrive, Landmark, ListOrdered, Megaphone, Palette, Plug, Search, type LucideIcon } from 'lucide-react';
import type { McpGroup, McpPreset } from '@/lib/mcp-presets.ts';
import { IconView } from '@/components/models/ModelIcon.tsx';
import { pickedIcon } from '@/lib/model-icons.ts';
import { cn } from '@/lib/utils';
import LOGOS from './logos.json';

export const GROUP_ICON: Record<McpGroup, LucideIcon> = { search: Search, research: BookOpen, browser: Globe, apps: Plug, design: Palette, dev: Code, data: ChartColumn, business: Megaphone, finance: Landmark, media: Clapperboard, life: Compass, local: HardDrive };
// a colour per group, as Studio gives one per kind: on the filter, the group headings and a server's fallback icon
export const GROUP_COLOR: Record<McpGroup | 'custom', string> = {
  search: 'text-sky-500',
  research: 'text-amber-500',
  browser: 'text-blue-500',
  apps: 'text-violet-500',
  design: 'text-pink-500',
  dev: 'text-emerald-500',
  data: 'text-cyan-500',
  business: 'text-orange-500',
  finance: 'text-green-600',
  media: 'text-rose-500',
  life: 'text-teal-500',
  local: 'text-indigo-400',
  custom: 'text-slate-400',
};
// servers with no brand to show: an icon of what they do
const GLYPH: Record<string, LucideIcon> = { filesystem: FolderOpen, memory: Brain, 'sequential-thinking': ListOrdered, biorxiv: Dna, 'paper-search': FileSearch };

// The icon the user picked for the server, else a preset's logo (LobeHub, or a picture in logos.json: in the bundle, so
// the list draws at once), a registry server's picture, or an icon of what it does; a custom server: a plug.
export function McpLogo({ preset, icon, className }: { preset?: McpPreset; icon?: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  const picked = pickedIcon(icon);
  if (picked) return <IconView icon={picked} className={className} />;
  if (preset?.logo) return <IconView icon={{ logo: preset.logo }} className={className} />;
  if (preset?.icon && !broken)
    return <img src={(LOGOS as Record<string, string>)[preset.icon] ?? preset.icon} alt="" className={cn('rounded-sm object-contain', preset.mono && 'dark:brightness-0 dark:invert', className)} referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  const Icon = preset ? (GLYPH[preset.id] ?? GROUP_ICON[preset.group]) : Plug;
  return <Icon className={cn(GROUP_COLOR[preset?.group ?? 'custom'], className)} />;
}
