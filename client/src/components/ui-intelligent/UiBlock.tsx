import { Spinner } from '@/components/loaders/Spinner.tsx';
import { Component, createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, MessageSquarePlus } from 'lucide-react';
import { Button } from '@/components/ui/button.tsx';
import { cn } from '@/lib/utils';
import { parseUi, type Block } from './parse.ts';
import { Rich, Tex } from './Tex.tsx';
import { OLD_TITLE, useCompose } from './compose.ts';
import Chart from './Chart.tsx';
import Calculator from './Calculator.tsx';
import Form from './Form.tsx';
import StudyDeck from './StudyDeck.tsx';
import { Cards, Checklist, Compare, DataTable, Exercises, MindMap, Places, Stats, Timeline } from './Views.tsx';

// True while the reply holding the block is still being written: a half-written block is waited for, not refused.
export const UiLive = createContext(false);
// The text of the ```ui block a reply is still writing (lib/math.ts: openUi). It is drawn only once whole: drawn as it
// grew, its brackets closed by parseUi, it came and went token by token, rebuilt each time, and the chat jumped.
export const UiOpen = createContext<string | null>(null);

function Body({ b }: { b: Block }) {
  switch (b.type) {
    case 'stats':
      return <Stats {...b} />;
    case 'chart':
      return <Chart {...b} />;
    case 'table':
      return <DataTable {...b} />;
    case 'calculator':
      return <Calculator {...b} />;
    case 'cards':
      return <Cards {...b} />;
    case 'checklist':
      return <Checklist {...b} />;
    case 'timeline':
      return <Timeline {...b} />;
    case 'compare':
      return <Compare {...b} />;
    case 'places':
      return <Places {...b} />;
    case 'form':
      return <Form {...b} />;
    case 'study':
      return <StudyDeck {...b} />;
    case 'mindmap':
      return <MindMap {...b} />;
    case 'tabs':
      return <Tabs {...b} />;
    case 'section':
      return (
        <div className="space-y-5">
          {b.blocks.map((x, i) => (
            <Section key={i} b={x} />
          ))}
        </div>
      );
    case 'text':
      return <Rich text={b.text} className="text-sm" />;
    case 'exercises':
      return <Exercises {...b} />;
  }
}

function Tabs({ tabs }: Extract<Block, { type: 'tabs' }>) {
  const [at, setAt] = useState(0);
  return (
    <div className="space-y-4">
      <div role="tablist" className="flex flex-wrap gap-2">
        {tabs.map((t, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            aria-selected={at === i}
            onClick={() => setAt(i)}
            className={cn('rounded-full border px-3 py-1 text-sm transition-colors hover:bg-accent', at === i && 'border-foreground bg-foreground text-background hover:bg-foreground/90')}
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* short content keeps its own height; past the cap it scrolls inside instead of stretching the answer */}
      <div role="tabpanel" tabIndex={0} className="max-h-[min(28rem,65vh)] space-y-5 overflow-y-auto overscroll-contain pr-1 [scrollbar-gutter:stable]">
        {tabs[at].blocks.map((b, i) => (
          <Section key={`${at}-${i}`} b={b} />
        ))}
      </div>
    </div>
  );
}

// One block: its title, what it draws, its note and its buttons.
function Section({ b }: { b: Block }) {
  const send = useCompose();
  return (
    <section className="space-y-3">
      {b.title && <h3 className="text-[0.9375rem] font-semibold"><Tex text={b.title} /></h3>}
      <Body b={b} />
      {b.note && <p className="text-xs text-muted-foreground"><Tex text={b.note} /></p>}
      {b.actions && (
        <div className="flex flex-wrap gap-2">
          {b.actions.map((a, i) => (
            <Button key={i} variant="outline" size="sm" className="h-auto min-h-8 max-w-full shrink rounded-full py-1 text-left whitespace-normal" disabled={!send} onClick={() => send?.(a.prompt)} title={send ? a.prompt : OLD_TITLE}>
              <MessageSquarePlus /> {a.label}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}

function Failed({ reason, fallback }: { reason: string; fallback: ReactNode }) {
  return (
    <div className="not-prose my-3">
      <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
        <AlertTriangle className="size-3.5" /> This interface could not be drawn ({reason}).
      </p>
      {fallback}
    </div>
  );
}

// A block that throws while drawing (a bug, or data the checks let through) shows its code instead of taking the page down.
class Guard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

// A ```ui block in a reply. fallback: the plain code block, shown under the reason when the block can't be drawn.
export default function UiBlock({ text, fallback }: { text: string; fallback: ReactNode }) {
  const live = useContext(UiLive);
  const writing = useContext(UiOpen)?.trim() === text.trim();
  const r = useMemo(() => (writing ? { error: 'still being written' } : parseUi(text)), [text, writing]);
  if ('error' in r)
    return live ? (
      <div className="not-prose my-3 flex items-center gap-2 rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">
        <Spinner kind="reply" className="size-4" /> Building the interface…
      </div>
    ) : (
      <Failed reason={r.error} fallback={fallback} />
    );
  return (
    <Guard key={text} fallback={<Failed reason="it failed to draw" fallback={fallback} />}>
      {/* a long word or link breaks rather than leaving the card (a table keeps its words whole and scrolls); what still cannot shrink, like a long formula, scrolls inside the card */}
      <div className="@container not-prose my-4 overflow-x-auto rounded-xl border bg-card p-4 wrap-anywhere text-card-foreground shadow-xs [&_table]:wrap-normal">
        <Section b={r.block} />
      </div>
    </Guard>
  );
}
