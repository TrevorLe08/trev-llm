import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { Copy, Plus, Terminal as TerminalIcon, X } from 'lucide-react';
import { toast } from 'sonner';
import { closeTerm, listTerms, openTerm, resizeTerm, sendInput, streamTerm, type TermView } from '@/api/terminals.ts';
import { queryClient } from '@/api/queries.ts';
import { guard } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Props = {
  conversationId: string;
};

const DEFAULT_SIZE = { cols: 100, rows: 30 };

function shellShort(shell: string) {
  const clean = (shell.split(/[\\/]/).pop() || shell).replace(/\.exe$/i, '').toLowerCase();
  if (clean === 'powershell') return 'ps';
  return clean;
}

function readTermText(term: Terminal): string {
  const buf = term.buffer.active;
  const lines: string[] = [];
  for (let i = 0; i < buf.length; i++) {
    const line = buf.getLine(i);
    if (!line) continue;
    lines.push(line.translateToString(true));
  }
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines.join('\n');
}

export default function TerminalTab({ conversationId }: Props) {
  const { data: terms = [], isLoading } = useQuery({
    queryKey: ['terminals', conversationId],
    queryFn: () => listTerms(conversationId),
  });

  const [pickedId, setPickedId] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const sizeRef = useRef(DEFAULT_SIZE);
  const tabsRef = useRef<HTMLDivElement | null>(null);

  const activeTerm: TermView | undefined = terms.find((t) => t.id === pickedId) ?? terms[0];
  const activeId = activeTerm?.id ?? null;
  const activeExitedRef = useRef(false);
  activeExitedRef.current = activeTerm?.exit !== null;

  useEffect(() => {
    setPickedId(null);
  }, [conversationId]);

  useEffect(() => {
    if (!activeId || !tabsRef.current) return;
    const el = tabsRef.current.querySelector<HTMLElement>(`[data-term-id="${activeId}"]`);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId, terms.length]);

  useEffect(() => {
    if (!activeId || !containerRef.current) return;
    const host = containerRef.current;

    const term = new Terminal({
      fontFamily: 'Noto Sans Mono, ui-monospace, monospace',
      fontSize: 13,
      cursorBlink: true,
      scrollback: 5000,
      theme: { background: '#0b0d10' },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(host);

    const fitAndMeasure = () => {
      if (host.clientWidth <= 0 || host.clientHeight <= 0) return false;
      try {
        fitAddon.fit();
      } catch {
        return false;
      }
      if (term.cols > 0 && term.rows > 0) {
        sizeRef.current = { cols: term.cols, rows: term.rows };
        return true;
      }
      return false;
    };

    if (fitAndMeasure()) {
      void resizeTerm(conversationId, activeId, term.cols, term.rows).catch(() => {});
    }
    term.focus();
    termRef.current = term;

    let pending = '';
    let flushTimer: number | null = null;
    const flush = () => {
      flushTimer = null;
      if (!pending) return;
      const chunk = pending;
      pending = '';
      void sendInput(conversationId, activeId, chunk).catch(() => {});
    };
    const dataSub = term.onData((d) => {
      pending += d;
      if (flushTimer === null) flushTimer = window.setTimeout(flush, 16);
    });

    let resizeTimer: number | null = null;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!fitAndMeasure()) return;
        if (resizeTimer !== null) window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => {
          resizeTimer = null;
          const { cols, rows } = sizeRef.current;
          if (cols > 0 && rows > 0) {
            void resizeTerm(conversationId, activeId, cols, rows).catch(() => {});
          }
        }, 150);
      });
    });
    ro.observe(host);

    const ac = new AbortController();
    void streamTerm(conversationId, activeId, ac.signal, (event, data) => {
      if (event === 'data' && typeof data.d === 'string' && data.d) {
        term.write(data.d);
      } else if (event === 'exit') {
        const code = typeof data.code === 'number' ? data.code : 0;
        term.write(`\r\n\x1b[2m[process exited with code ${code}]\x1b[0m`);
        if (!activeExitedRef.current) {
          activeExitedRef.current = true;
          void queryClient.invalidateQueries({ queryKey: ['terminals', conversationId] });
        }
      }
    }).catch(() => {
      // ignore stream abort / disconnect when switching or closing tabs
    });

    return () => {
      ac.abort();
      cancelAnimationFrame(raf);
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      ro.disconnect();
      dataSub.dispose();
      termRef.current = null;
      term.dispose();
    };
  }, [conversationId, activeId]);

  const handleOpen = async () => {
    if (opening) return;
    setOpening(true);
    try {
      const created = await guard(() => openTerm(conversationId, sizeRef.current));
      if (!created) return;
      setPickedId(created.id);
      await queryClient.invalidateQueries({ queryKey: ['terminals', conversationId] });
    } finally {
      setOpening(false);
    }
  };

  const handleClose = async (id: string) => {
    const ok = await guard(() => closeTerm(conversationId, id));
    if (!ok) return;
    if (pickedId === id) setPickedId(null);
    await queryClient.invalidateQueries({ queryKey: ['terminals', conversationId] });
  };

  const handleCopy = async () => {
    if (!termRef.current) return;
    const text = readTermText(termRef.current);
    if (!text) {
      toast.info('Terminal buffer is empty');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Copied terminal output');
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {terms.length > 0 && (
        <div className="flex h-9 shrink-0 items-center gap-1.5 border-b bg-sidebar/80 px-2">
          <div
            ref={tabsRef}
            onWheel={(e) => {
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
            }}
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {terms.map((t, i) => {
              const active = t.id === activeId;
              const exited = t.exit !== null;
              return (
                <div
                  key={t.id}
                  data-term-id={t.id}
                  role="tab"
                  aria-selected={active}
                  tabIndex={0}
                  onClick={() => setPickedId(t.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setPickedId(t.id);
                    }
                  }}
                  title={`${shellShort(t.shell)} · ${i + 1} — ${t.cwd}${exited ? ` (exited ${t.exit})` : ''}`}
                  className={cn(
                    'group flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs transition-colors',
                    active
                      ? 'border-border bg-background text-foreground shadow-xs'
                      : 'border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                    exited && 'opacity-60',
                  )}
                >
                  <span className={cn('size-1.5 shrink-0 rounded-full', exited ? 'bg-muted-foreground/50' : 'bg-emerald-500')} />
                  <span className="whitespace-nowrap font-mono text-[11px]">
                    {shellShort(t.shell)} {i + 1}
                    {exited ? ' · exited' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleClose(t.id);
                    }}
                    aria-label="Close terminal"
                    className="-mr-0.5 rounded p-0.5 text-muted-foreground/80 hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-1 border-l border-border/60 pl-1.5">
            {activeId && (
              <Button size="icon-xs" variant="ghost" onClick={() => void handleCopy()} title="Copy terminal output" aria-label="Copy terminal output">
                <Copy className="size-3.5" />
              </Button>
            )}
            <Button size="icon-xs" variant="ghost" onClick={() => void handleOpen()} disabled={opening} title="New terminal" aria-label="New terminal">
              <Plus className="size-3.5" />
            </Button>
          </div>
        </div>
      )}

      {!activeId ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
          <TerminalIcon className="size-8 opacity-40" />
          <div className="space-y-1">
            <p className="font-medium text-foreground">{isLoading ? 'Checking terminals…' : 'No terminal open'}</p>
            <p className="text-xs">Opens an interactive shell in this chat&apos;s folder. The agent does not see or read it.</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void handleOpen()} disabled={opening || isLoading}>
            <Plus className="size-3.5" />
            New terminal
          </Button>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden bg-[#0b0d10] p-2">
          <div ref={containerRef} className="h-full w-full" />
        </div>
      )}
    </div>
  );
}
