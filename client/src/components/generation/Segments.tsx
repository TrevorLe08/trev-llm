import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { makersQuery, type Makers, type PictureThinking } from '@/components/generation/boards.ts';

// One of a few, all in sight.
export function Segments<T extends string>({ label, value, options, onChange, show = (v) => v }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void; show?: (v: T) => React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg bg-muted p-0.5">
      {options.map((o) => (
        <button key={o} type="button" aria-pressed={o === value} onClick={() => o !== value && onChange(o)} className="flex min-h-8 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-1.5 text-sm text-muted-foreground tabular-nums transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:bg-background aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-xs [&_svg]:size-4 [&_svg]:shrink-0">
          {show(o)}
        </button>
      ))}
    </div>
  );
}

export const Heading = ({ children }: { children: React.ReactNode }) => <p className="px-1 pt-1 text-xs text-muted-foreground">{children}</p>;

const NAMES = { minimal: 'Low', medium: 'Medium', high: 'High' };

// How long the picture model thinks before it draws: one level, kept on the server, for the box, the agent and chats
// alike (server images.ts pictureThinking). Nothing for a model that has no levels.
export function PictureThinkingPicker({ makers }: { makers?: Makers }) {
  const [saving, setSaving] = useState<PictureThinking | null>(null);
  const image = makers?.image;
  if (!image?.thinkingLevel) return null;
  const save = async (thinking: PictureThinking) => {
    setSaving(thinking);
    try {
      await api('/settings/image/thinking', 'PUT', { thinking });
      await queryClient.invalidateQueries({ queryKey: makersQuery.queryKey });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(null);
    }
  };
  return (
    <>
      <Heading>Thinks before it draws</Heading>
      <Segments label="Thinks before it draws" value={saving ?? image.thinkingLevel} options={image.thinking} onChange={(t) => void save(t)} show={(t) => NAMES[t]} />
    </>
  );
}
