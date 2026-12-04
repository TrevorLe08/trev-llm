import { useState } from 'react';
import { BookOpen, Globe, HardDrive, Plug, Search, type LucideIcon } from 'lucide-react';
import type { McpGroup, McpPreset } from '@/lib/mcp-presets.ts';
import { IconView } from '@/components/models/ModelIcon.tsx';
import { cn } from '@/lib/utils';

export const GROUP_ICON: Record<McpGroup, LucideIcon> = { search: Search, research: BookOpen, browser: Globe, apps: Plug, local: HardDrive };

// A preset's logo, a registry server's picture, or its group's icon when there is none; a custom server: a plug.
export function McpLogo({ preset, className }: { preset?: McpPreset; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (preset?.logo) return <IconView icon={{ logo: preset.logo }} className={className} />;
  if (preset?.icon && !broken) return <img src={preset.icon} alt="" className={cn('rounded-sm object-contain', className)} referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  const Icon = preset ? GROUP_ICON[preset.group] : Plug;
  return <Icon className={cn('text-muted-foreground', className)} />;
}
