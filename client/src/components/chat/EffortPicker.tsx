import { Brain, Check } from 'lucide-react';
import { setEffort, useStore } from '@/state/store.ts';
import { AUTO, useSelectedModel } from '@/state/models.ts';
import type { Effort } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

export const EFFORT_LABEL: Record<Effort, string> = { none: 'Off', low: 'Low', medium: 'Medium', high: 'High' };

// Reasoning level for the next replies; hidden when the selected model can't think.
export default function EffortPicker() {
  const isAuto = useStore((s) => s.model === AUTO);
  const own = useSelectedModel()?.reasoning;
  // Off is offered for every thinking model (the server uses the lowest level where thinking can't stop); Auto gets all.
  const efforts: Effort[] | undefined = isAuto ? ['none', 'low', 'medium', 'high'] : own?.length ? ['none', ...own.filter((e) => e !== 'none')] : undefined;
  const chosen = useStore((s) => s.effort);
  const effort = chosen && efforts?.includes(chosen) ? chosen : '';
  if (!efforts?.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" title="How much the model thinks before answering" className={cn('h-8 gap-1.5 px-2 text-xs', effort && effort !== 'none' ? 'text-primary' : 'text-muted-foreground')}>
          <Brain /> Thinking: {effort ? EFFORT_LABEL[effort] : 'Default'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {(['', ...efforts] as const).map((e) => (
          <DropdownMenuItem
            key={e}
            onSelect={() => setEffort(e)}
            title={
              isAuto ? 'Applied to the model Auto picks, if it supports it'
              : e === 'none' && !own?.includes('none') ? "This model can't stop thinking fully: uses its lowest level"
              : undefined
            }
          >
            <Check className={cn(e !== effort && 'invisible')} /> {e ? EFFORT_LABEL[e] : "Default (model's settings)"}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
