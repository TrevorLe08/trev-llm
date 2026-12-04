import { useState } from 'react';
import { BookOpen, Brain, FolderOpen, Globe, HardDrive, ListOrdered, Plug, Search, type LucideIcon } from 'lucide-react';
import type { McpGroup, McpPreset } from '@/lib/mcp-presets.ts';
import { IconView } from '@/components/models/ModelIcon.tsx';
import { cn } from '@/lib/utils';

export const GROUP_ICON: Record<McpGroup, LucideIcon> = { search: Search, research: BookOpen, browser: Globe, apps: Plug, local: HardDrive };
// servers with no brand to show: an icon of what they do
const GLYPH: Record<string, LucideIcon> = { filesystem: FolderOpen, memory: Brain, 'sequential-thinking': ListOrdered };

// A preset's logo (LobeHub, or a picture in public/mcp-logos), a registry server's picture, or an icon of what it does;
// a custom server: a plug.
export function McpLogo({ preset, className }: { preset?: McpPreset; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (preset?.logo) return <IconView icon={{ logo: preset.logo }} className={className} />;
  if (preset?.icon && !broken)
    return <img src={preset.icon} alt="" className={cn('rounded-sm object-contain', preset.mono && 'dark:invert', className)} referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  const Icon = preset ? (GLYPH[preset.id] ?? GROUP_ICON[preset.group]) : Plug;
  return <Icon className={cn('text-muted-foreground', className)} />;
}
