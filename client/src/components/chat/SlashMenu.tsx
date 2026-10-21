import { useNavigate } from 'react-router';
import { Bot, Loader2, Minimize2, Puzzle } from 'lucide-react';
import type { Skill } from '@/types.ts';
import { ProviderModelIcon } from '@/components/models/ModelIcon.tsx';
import { cn } from '@/lib/utils';

// Built-in slash commands; only offered at the start of the message.
export const COMMANDS = [{ name: 'compact', description: 'Summarize the chat so far to free up context (add instructions after it)' }];
// Offered only in a project chat whose project has helpers; the helper's name is picked next.
export const HELPER_COMMAND = { name: 'helper', description: "Run this project's helpers yourself: /helper <name> <task> runs that task as written; /helper a,b (or a*3, all) <request> and the AI writes each one its own task" };
export const HELPERS_COMMAND = { name: 'helpers', description: 'Let the AI use up to N helper tasks on this request: /helpers <N> <request>. Without it the AI starts at most 3 on its own' };
export type Option = { kind: 'command' | 'skill' | 'helper'; name: string; description: string; dir?: string; providerId?: string; model?: string }; // providerId, model: a helper's, for its logo
const TITLE = { command: 'Commands', skill: 'Skills', helper: 'Helpers' };

// Names containing the query, those starting with it first.
export const ranked = <T extends { name: string }>(list: T[], q: string) =>
  list.filter((s) => s.name.toLowerCase().includes(q)).sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)));

export default function SlashMenu({ options, active, skills, below, onHover, onPick }: { options: Option[]; active: number; skills: Skill[] | null; below: boolean; onHover: (i: number) => void; onPick: (o: Option) => void }) {
  const navigate = useNavigate();
  return (
    <div
      id="skill-menu"
      role="listbox"
      aria-label="Commands and skills"
      className={cn('absolute right-0 left-0 z-20 max-h-72 overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg', below ? 'top-full mt-2' : 'bottom-full mb-2')}
    >
      {options.map((o, i) => (
        <div key={`${o.kind}-${o.dir ?? o.name}`}>
          {(i === 0 || options[i - 1].kind !== o.kind) && (
            <div className="px-2 py-1 text-xs font-medium text-muted-foreground">{TITLE[o.kind]}</div>
          )}
          <button
            id={`slash-opt-${i}`}
            role="option"
            aria-selected={i === active}
            onMouseDown={(e) => e.preventDefault()} // keep focus in the textarea
            onMouseEnter={() => onHover(i)}
            onClick={() => onPick(o)}
            className={cn('flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left', i === active && 'bg-accent text-accent-foreground')}
          >
            {o.kind === 'helper' && o.model ? (
              <ProviderModelIcon providerId={o.providerId} model={o.model} className="mt-0.5 size-4" />
            ) : o.kind === 'skill' ? (
              <Puzzle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            ) : o.kind === 'helper' || o.name === HELPER_COMMAND.name || o.name === HELPERS_COMMAND.name ? (
              <Bot className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            ) : (
              <Minimize2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0">
              <span className="block text-sm font-medium">{o.kind === 'helper' ? o.name : `/${o.name}`}</span>
              {o.description && <span className="block truncate text-xs text-muted-foreground">{o.description}</span>}
            </span>
          </button>
        </div>
      ))}
      {skills && !options.length && (
        <div className="px-2 py-2 text-sm text-muted-foreground">
          {skills.some((s) => s.enabled) ? 'No matching skills.' : 'No skills are enabled.'}{' '}
          <button className="text-primary underline-offset-4 hover:underline" onMouseDown={(e) => e.preventDefault()} onClick={() => navigate('/skills')}>
            Manage skills
          </button>
        </div>
      )}
      {!skills && <Loader2 className="m-2 size-4 animate-spin text-muted-foreground" />}
    </div>
  );
}
