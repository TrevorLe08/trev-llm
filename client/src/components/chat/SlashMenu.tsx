import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useNavigate } from 'react-router';
import { BadgeCheck, Bug, FilePen, Footprints, Globe, FlaskConical, GraduationCap, Lightbulb, ListChecks, Minimize2, Puzzle, ScanSearch } from 'lucide-react';
import type { Skill } from '@/types.ts';
import { cn } from '@/lib/utils';

// Built-in slash commands; offered at the start of a message or after whitespace. notebook: only in a notebook's
// chats; agent: only in agent chats (the server sends them as instructions: agent/commands.ts).
// notebook, agent: where it works; with neither, in any chat
export const COMMANDS: { name: string; description: string; icon: typeof Minimize2; notebook?: boolean; agent?: boolean }[] = [
  { name: 'compact', description: 'Summarize the chat so far and delete the messages it replaces (add instructions after it)', icon: Minimize2 },
  { name: 'tutor', description: "Be taught a topic from this notebook's sources or this run's code, one question at a time (add the topic after it)", icon: GraduationCap, notebook: true, agent: true },
  { name: 'guide', description: 'Work through one exercise or question yourself, step by step, with hints from the sources (add it after it)', icon: Footprints, notebook: true },
  { name: 'init', description: 'Write AGENTS.md for this folder: how to build, test and run it, for later runs', icon: FilePen, agent: true },
  { name: 'review', description: 'Review code changes and report problems (uncommitted by default; or a commit, branch or PR after it)', icon: ScanSearch, agent: true },
  { name: 'plan', description: 'Ask what is unclear, plan the steps and wait for your OK before changing anything (add the task after it)', icon: ListChecks, agent: true },
  { name: 'first-test', description: 'Write the tests first from what you ask, see them fail, then code until they pass; changing a test after that asks you (add the task after it)', icon: FlaskConical, agent: true },
  { name: 'debug', description: 'Find a bug from what the program does: guesses, log lines, a run, a fix the logs prove (describe the bug after it)', icon: Bug, agent: true },
  { name: 'verify', description: 'Prove a change works by running it, edge cases too, and get PASS, FAIL or BLOCKED; nothing is fixed (add what to check after it)', icon: BadgeCheck, agent: true },
  { name: 'browser', description: 'Do the task in the browser: open the page, use it and say what it saw (the agent opens no page without it)', icon: Globe, agent: true },
  { name: 'remember', description: 'Write what this chat taught (your corrections, what failed) into AGENTS.md for later runs', icon: Lightbulb, agent: true },
];
export const commandsFor = (at: { notebook: boolean; agent: boolean }) => COMMANDS.filter((c) => (!c.notebook && !c.agent) || (c.notebook && at.notebook) || (c.agent && at.agent));
export const commandIcon = (name: string) => COMMANDS.find((c) => c.name === name)?.icon ?? Minimize2;
export type Option = { kind: 'command' | 'skill'; name: string; description: string; dir?: string; manual?: boolean };
const TITLE = { command: 'Commands', skill: 'Skills' };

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
            {(() => {
              const Icon = o.kind === 'skill' ? Puzzle : commandIcon(o.name);
              return <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />;
            })()}
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <span>/{o.name}</span>
                {o.kind === 'skill' && o.manual && (
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">manual</span>
                )}
              </span>
              {o.description && <span className="block truncate text-xs text-muted-foreground">{o.description}</span>}
            </span>
          </button>
        </div>
      ))}
      {skills && !options.length && (
        <div className="px-2 py-2 text-sm text-muted-foreground">
          {skills.length > 0 ? 'No matching commands or skills.' : 'No skills available here.'}{' '}
          <button className="text-primary underline-offset-4 hover:underline" onMouseDown={(e) => e.preventDefault()} onClick={() => navigate('/tools/skills')}>
            Manage skills
          </button>
        </div>
      )}
      {!skills && <Spinner className="m-2 size-4 text-muted-foreground" />}
    </div>
  );
}
