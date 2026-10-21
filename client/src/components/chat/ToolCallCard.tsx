import { useState } from 'react';
import { BookOpen, Bot, Check, ChevronDown, Loader2, Plug, Terminal, X } from 'lucide-react';
import { decideTool } from '@/state/chat.ts';
import { useCurrentProvider } from '@/state/models.ts';
import type { ToolCall } from '@/types.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useNow } from '@/lib/use-now';
import { cn, fmtDuration } from '@/lib/utils';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';

function parse(args: string): Record<string, unknown> {
  try {
    return JSON.parse(args) ?? {};
  } catch {
    return {};
  }
}

// Human label for the tool name the model used.
function describe(c: ToolCall) {
  const a = parse(c.args);
  if (c.name === 'skill_read') return { Icon: BookOpen, title: `Read skill ${a.skill ?? ''}`, detail: a.path ? String(a.path) : 'SKILL.md' };
  if (c.name === 'skill_run') return { Icon: Terminal, title: `Run script of skill ${a.skill ?? ''}`, detail: [a.script, ...(Array.isArray(a.args) ? a.args : [])].join(' ') };
  if (c.name === 'delegate') {
    const tasks: { helper?: unknown }[] = Array.isArray(a.tasks) ? a.tasks : [];
    const names = [...new Set(tasks.map((t) => String(t?.helper ?? '')))].join(', ');
    return { Icon: Bot, title: `Delegate to ${names}`, detail: tasks.length > 1 ? `${tasks.length} tasks` : '' };
  }
  const m = /^mcp__(.+?)__(.+)$/.exec(c.name);
  return { Icon: Plug, title: m ? `${m[1]} › ${m[2]}` : c.name, detail: '' };
}

const STATUS = {
  pending: { label: 'Awaiting approval', variant: 'warning' },
  running: { label: 'Running', variant: 'secondary' },
  done: { label: 'Done', variant: 'success' },
  error: { label: 'Error', variant: 'destructive' },
  denied: { label: 'Denied', variant: 'outline' },
} as const;

// delegate: one line per helper task, with what it is doing while it runs.
const HelperLines = ({ helpers }: { helpers: NonNullable<ToolCall['helpers']> }) => (
  <ul className="space-y-0.5 text-xs text-muted-foreground">
    {helpers.map((h, i) => (
      <li key={i} className={cn('flex items-center gap-2 tabular-nums', !h.ok && !h.running && 'text-destructive')}>
        {h.running && <Loader2 className="size-3 shrink-0 animate-spin" />}
        <span className="min-w-0 truncate">
          Task {i + 1} · {h.helper} ({h.model})
        </span>
        <span className="ml-auto min-w-0 truncate">
          {h.running ? `${h.step ?? 'working'}…` : fmtDuration(h.ms)}
          {h.tokens ? ` · ${fmtTokens(h.tokens)} tokens` : ''}
          {h.ok || h.running ? '' : ' · failed'}
        </span>
      </li>
    ))}
  </ul>
);

const pretty = (args: string) => {
  try {
    return JSON.stringify(JSON.parse(args), null, 2);
  } catch {
    return args;
  }
};

export default function ToolCallCard({ call, messageId, live }: { call: ToolCall; messageId: string; live: boolean }) {
  const { Icon, title, detail } = describe(call);
  const waiting = live && call.status === 'pending';
  const [open, setOpen] = useState(false);
  const provider = useCurrentProvider(); // a pending call belongs to the reply streaming now, on the current provider
  const [sent, setSent] = useState(false);
  const s = STATUS[call.status];
  const running = live && call.status === 'running'; // helper progress shows even while the card is folded
  const now = useNow(live && call.status === 'running' && !!call.startedAt);
  const ms = call.ms ?? (call.status === 'running' && call.startedAt ? now - call.startedAt : undefined);
  const answer = (d: 'allow' | 'always' | 'deny') => {
    setSent(true);
    void decideTool(messageId, call.id, d);
  };

  return (
    <div className={cn('w-full rounded-lg border bg-muted/30 text-sm', waiting && 'border-amber-500/60 bg-amber-500/5')}>
      <button className="flex w-full items-center gap-2 px-3 py-2 text-left" onClick={() => setOpen(!open)} aria-expanded={open || waiting}>
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        {/* baseline, not centre: the monospace path has different font metrics and would sit too high */}
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 font-medium">{title}</span>
          {detail && <code className="min-w-0 truncate text-xs text-muted-foreground">{detail}</code>}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {ms !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{fmtDuration(ms)}</span>}
          <Badge variant={s.variant}>
            {call.status === 'running' && <Loader2 className="animate-spin" />}
            {s.label}
          </Badge>
        </span>
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', (open || waiting) && 'rotate-180')} />
      </button>
      {running && call.helpers && (
        <div className="border-t px-3 py-2">
          <HelperLines helpers={call.helpers} />
        </div>
      )}
      {(open || waiting) && (
        <div className="space-y-2 border-t px-3 py-2">
          <div>
            <div className="mb-1 text-xs text-muted-foreground">Arguments · {call.name}</div>
            <pre className="max-h-48 overflow-auto rounded-md bg-background p-2 font-mono text-xs whitespace-pre-wrap">{pretty(call.args)}</pre>
          </div>
          {call.helpers && !running && <HelperLines helpers={call.helpers} />}
          {call.result !== undefined && (
            <div>
              <div className="mb-1 text-xs text-muted-foreground">Result</div>
              <pre className={cn('max-h-64 overflow-auto rounded-md bg-background p-2 font-mono text-xs whitespace-pre-wrap', call.status === 'error' && 'text-destructive')}>
                {call.result}
              </pre>
            </div>
          )}
        </div>
      )}
      {waiting && (
        <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2">
          <span className="mr-auto text-xs text-muted-foreground">
            {call.name === 'delegate' ? (
              // only asked when a cloud helper would get work from a local chat (server: helperTools)
              <>
                The AI wants to hand this to a helper.{' '}
                <span className="text-amber-700 dark:text-amber-400">The task and the project files the helper reads are sent to a cloud model.</span> Allow?
              </>
            ) : (
              <>
                The AI wants to run this tool. Allow?
                {provider?.location === 'cloud' && <span className="text-amber-700 dark:text-amber-400"> The result will be sent to {provider.name} (cloud).</span>}
              </>
            )}
          </span>
          <Button size="sm" variant="outline" disabled={sent} onClick={() => answer('deny')}>
            <X /> Deny
          </Button>
          <Button size="sm" variant="outline" disabled={sent} onClick={() => answer('always')} title="Don't ask again for this tool">
            Always allow
          </Button>
          <Button size="sm" disabled={sent} onClick={() => answer('allow')} autoFocus>
            <Check /> Allow
          </Button>
        </div>
      )}
    </div>
  );
}
