import { useState } from 'react';
import { api } from '@/api/client.ts';
import { guard } from '@/state/store.ts';
import type { StudioOutput } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/loaders/Spinner.tsx';

// Slides or a video waiting for review (StudioOptions.review): the Markdown the model wrote, to change before the
// pictures and voice are made (server studio.ts continueStudio). A bad edit is refused with why, the dialog left open.
export default function OutlineReview({ notebookId, o, onMade, onClose }: { notebookId: string; o: StudioOutput; onMade: (list: StudioOutput[]) => void; onClose: () => void }) {
  const [title, setTitle] = useState(o.content?.title ?? o.title);
  const [markdown, setMarkdown] = useState(o.content?.markdown ?? '');
  const [busy, setBusy] = useState(false);
  const video = o.kind === 'video';
  const make = async () => {
    setBusy(true);
    const list = await guard(() => api<StudioOutput[]>(`/notebooks/${notebookId}/studio/${o.id}/continue`, 'POST', { title, markdown }));
    setBusy(false);
    if (list) (onMade(list), onClose());
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Review the {video ? 'video' : 'slides'}</DialogTitle>
          <DialogDescription>
            Each <code>##</code> line starts a slide; <code>Note:</code> is {video ? 'what the narrator reads aloud' : 'what the speaker says'}. Change what you like, then Make it: {video ? 'the pictures and the voice are' : 'the pictures are'} made only then.
          </DialogDescription>
        </DialogHeader>
        {o.error && <p className="text-xs text-destructive">{o.error}</p>}
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} aria-label="Title" />
        <textarea
          value={markdown}
          onChange={(e) => setMarkdown(e.target.value)}
          rows={20}
          spellCheck={false}
          aria-label={video ? 'Slides and narration' : 'Slides'}
          className="w-full resize-y rounded-lg border bg-transparent px-3 py-2 font-mono text-xs leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Later
          </Button>
          <Button disabled={busy || !title.trim() || !markdown.trim()} onClick={() => void make()}>
            {busy && <Spinner />} Make it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
