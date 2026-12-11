import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronDown, ListChecks, Maximize2, Sparkles } from 'lucide-react';
import { api } from '@/api/client.ts';
import { queryClient, studioQuery } from '@/api/queries.ts';
import { guard } from '@/state/store.ts';
import type { Podcast, Round, StudioCard, StudioOutput } from '@/types.ts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { compose } from '@/components/ui-intelligent/compose.ts';
import { OutputDialog } from '@/components/notebooks/Studio.tsx';
import OutlineReview from '@/components/notebooks/OutlineReview.tsx';
import { Flashcards, Quiz } from '@/components/notebooks/StudyViews.tsx';
import PodcastPlayer from '@/components/notebooks/PodcastPlayer.tsx';
import { MindMap } from '@/components/notebooks/MindMap.tsx';
import { NotebookIdContext } from '@/components/chat/Citations.tsx';

// studio_create (a notebook chat) and nb_studio (an agent) say which item they started (server chat/studio.ts)
const STARTED = /\(item (\S+), notebook (\S+)\)/;

// [item id, notebook id] of each Studio item the reply started
export const studioItems = (rounds: Round[]) =>
  rounds
    .flatMap((r) => r.calls)
    .filter((c) => (c.name === 'studio_create' || c.name === 'nb_studio') && c.status === 'done')
    .map((c) => STARTED.exec(c.result ?? ''))
    .filter((m) => !!m)
    .map((m) => [m[1], m[2]] as const)
    .filter(([id], i, all) => all.findIndex(([x]) => x === id) === i); // asked for twice: the server named the one already being made

// The Studio items a reply started, shown in the chat so the user takes the quiz, the flashcards or listens to the
// podcast here, without going to the notebook. A question from them, or a quiz's results, goes into the chat box to read and send (compose).
export default function StudioInChat({ rounds }: { rounds: Round[] }) {
  return studioItems(rounds).map(([id, notebookId]) => <StudioItem key={id} id={id} notebookId={notebookId} />);
}

// map: a mind map is drawn in place too (in a research report), not only opened full size
export function StudioItem({ id, notebookId, map = false }: { id: string; notebookId: string; map?: boolean }) {
  const o = useQuery(studioQuery(notebookId)).data?.find((x) => x.id === id);
  const [open, setOpen] = useState(false);
  const [shut, setShut] = useState(false); // folded away: only its title row shows
  const [reviewing, setReviewing] = useState(false);
  if (!o) return null; // deleted from the Studio panel
  const saveCards = async (cards: StudioCard[]) => {
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}`, 'PATCH', { cards }));
    if (list) queryClient.setQueryData(studioQuery(notebookId).queryKey, list);
    return !!list;
  };
  // a quiz, flashcards or a podcast fit in the chat; the other kinds open full size. A podcast whose voices failed still
  // opens: its script is there.
  const podcast = o.kind === 'podcast' && o.content?.lines ? (o.content as unknown as Podcast) : null;
  const mindMap = map && o.content?.root ? o.content.root : null;
  const inline = o.status === 'done' && (o.content?.questions || o.content?.cards || podcast || mindMap);
  const opens = o.status === 'done' || (podcast && o.status === 'error');
  return (
    <NotebookIdContext.Provider value={notebookId}>
    <div className="rounded-xl border bg-card/40">
      <div className="flex items-center gap-2 px-4 py-2.5 text-sm">
        {o.status === 'running' ? <Spinner kind="make" className="size-4 shrink-0 text-muted-foreground" /> : o.status === 'error' ? <AlertTriangle className="size-4 shrink-0 text-destructive" /> : o.status === 'outline' ? <ListChecks className="size-4 shrink-0 text-amber-600 dark:text-amber-400" /> : <Sparkles className="size-4 shrink-0 text-primary" />}
        <span className="min-w-0 flex-1 truncate font-medium">{o.title}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{o.status === 'running' ? o.progress || 'Being made, it shows here when ready…' : o.status === 'error' ? 'Failed' : o.status === 'outline' ? 'Written, waiting for your review' : 'Studio'}</span>
        {o.status === 'outline' && (
          <Button variant="ghost" size="sm" onClick={() => setReviewing(true)}>
            <ListChecks /> Review
          </Button>
        )}
        {opens && (
          <Button variant="ghost" size="sm" onClick={() => setOpen(true)} title="Open it full size">
            <Maximize2 /> {inline ? 'Full size' : 'Open'}
          </Button>
        )}
        {inline && (
          <Button variant="ghost" size="icon-sm" onClick={() => setShut(!shut)} aria-expanded={!shut} aria-label={shut ? 'Show it' : 'Fold it away'} title={shut ? 'Show it' : 'Fold it away'}>
            <ChevronDown className={shut ? '-rotate-90 transition-transform' : 'transition-transform'} />
          </Button>
        )}
      </div>
      {o.status === 'error' && o.error && <p className="px-4 pb-3 text-sm text-destructive">{o.error}</p>}
      {inline && (
        // a mind map sizes its own frame (MindMap.tsx MAX_H): a fixed height let it spill over the text below.
        // Folded: hidden, not unmounted, so a quiz half done keeps its answers.
        <div className={cn('border-t px-4 py-3', !mindMap && 'h-[30rem]', shut && 'hidden')}>
          {mindMap ? (
            <MindMap title={o.title} root={mindMap} onAsk={compose} />
          ) : podcast ? (
            <PodcastPlayer base={`/api/notebooks/${notebookId}/studio/${o.id}`} title={o.title} p={podcast} version={o.updated_at} />
          ) : o.content?.questions ? (
            <Quiz id={o.id} questions={o.content.questions} onExplain={compose} onResults={compose} />
          ) : (
            <Flashcards title={o.title} cards={o.content!.cards!} onSave={saveCards} />
          )}
        </div>
      )}
      {reviewing && <OutlineReview notebookId={notebookId} o={o} onMade={(list) => queryClient.setQueryData(studioQuery(notebookId).queryKey, list)} onClose={() => setReviewing(false)} />}
      {open && <OutputDialog notebookId={notebookId} o={o} onClose={() => setOpen(false)} onSaveCards={saveCards} onExplain={(t) => (setOpen(false), compose(t))} />}
    </div>
    </NotebookIdContext.Provider>
  );
}
