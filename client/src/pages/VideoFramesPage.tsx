import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { studioQuery } from '@/api/queries.ts';
import { HtmlSlide, VideoOutro, type DeckView } from '@/components/notebooks/HtmlSlide.tsx';

// What the server's headless browser photographs to make a video's MP4 (server chat/video-render.ts): the slides at
// 1920 px, the cover first, one under another, each in a [data-slide], then the animated last scene in [data-outro];
// <html data-frames-ready> once fonts and pictures are in.
export default function VideoFramesPage() {
  const { notebookId, outputId } = useParams();
  const { data } = useQuery(studioQuery(notebookId!));
  const o = data?.find((x) => x.id === outputId);
  const count = o?.content?.slides ? (o.content.narration?.length ?? 0) : 0;

  useEffect(() => {
    if (!count) return;
    void document.fonts.ready
      .then(() => Promise.all([...document.images].map((img) => img.decode().catch(() => undefined))))
      .then(() => (document.documentElement.dataset.framesReady = '1'));
  }, [count]);

  if (!o || !count) return null;
  const deck = { ...(o.content as DeckView), pictures: `/api/notebooks/${notebookId}/studio/${o.id}` };
  return (
    <div className="w-[1920px]">
      {Array.from({ length: count }, (_, n) => (
        <div key={n} data-slide>
          <HtmlSlide deck={deck} n={n} className="w-[1920px]" brand />
        </div>
      ))}
      <div data-outro className="w-[1920px]">
        <VideoOutro deck={deck} />
      </div>
    </div>
  );
}
