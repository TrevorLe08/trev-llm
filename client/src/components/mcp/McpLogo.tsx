import { useState } from 'react';
import { BookOpen, Brain, FolderOpen, Globe, HardDrive, ListOrdered, Palette, Plug, Search, type LucideIcon } from 'lucide-react';
import type { McpGroup, McpPreset } from '@/lib/mcp-presets.ts';
import { IconView } from '@/components/models/ModelIcon.tsx';
import { pickedIcon } from '@/lib/model-icons.ts';
import { cn } from '@/lib/utils';

export const GROUP_ICON: Record<McpGroup, LucideIcon> = { search: Search, research: BookOpen, browser: Globe, apps: Plug, design: Palette, local: HardDrive };
// servers with no brand to show: an icon of what they do
const GLYPH: Record<string, LucideIcon> = { filesystem: FolderOpen, memory: Brain, 'sequential-thinking': ListOrdered };

// The icon the user picked for the server, else a preset's logo (LobeHub, or a picture in public/mcp-logos), a registry
// server's picture, or an icon of what it does; a custom server: a plug.
export function McpLogo({ preset, icon, className }: { preset?: McpPreset; icon?: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  const picked = pickedIcon(icon);
  if (picked) return <IconView icon={picked} className={className} />;
  if (preset?.logo) return <IconView icon={{ logo: preset.logo }} className={className} />;
  if (preset?.icon && !broken)
    return <img src={preset.icon} alt="" className={cn('rounded-sm object-contain', preset.mono && 'dark:invert', className)} referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  const Icon = preset ? (GLYPH[preset.id] ?? GROUP_ICON[preset.group]) : Plug;
  return <Icon className={cn('text-muted-foreground', className)} />;
}
