import { useState } from 'react';
import Made from '@/components/generation/Making.tsx';
import type { Round, ToolCall } from '@/types.ts';

const MAKERS = new Set(['image_create', 'video_create']);
export const isMaker = (c: Pick<ToolCall, 'name'>) => MAKERS.has(c.name);

// The shape asked for, from the call's arguments (JSON that may still be arriving).
export const shapeOf = (args: string) => {
  const [, w, h] = /"aspect"\s*:\s*"(\d+):(\d+)"/.exec(args) ?? [];
  return w && h && +h ? +w / +h : null;
};

// Made or being made while the reply is written, and the last try when it failed: one that a later call made up for is not shown.
export const shownMakers = (calls: ToolCall[], live: boolean) => {
  const makers = calls.filter(isMaker);
  return makers.filter((c, n) => (c.status === 'error' ? !makers.slice(n + 1).some((x) => x.name === c.name) : live && (c.status === 'running' || (c.status === 'done' && !!c.file?.id))));
};

function One({ call }: { call: ToolCall }) {
  const video = call.name === 'video_create';
  const [ratio, setRatio] = useState<number | null>(null);
  const shape = ratio ?? shapeOf(call.args) ?? (video ? 16 / 9 : 1);
  const running = call.status === 'running';
  if (call.status === 'error')
    return (
      <div role="alert" title={call.result} style={{ aspectRatio: shape, width: `min(100%, 20rem, ${shape * 16}rem)` }} className="flex flex-col items-center justify-center gap-1.5 overflow-hidden rounded-2xl border border-destructive/40 bg-muted/40 p-4 text-center text-xs text-destructive">
        <span className="text-sm font-medium">The {video ? 'video' : 'picture'} was not made</span>
        <span className="line-clamp-5 max-w-full break-words">{call.result}</span>
      </div>
    );
  return (
    <div role="status" aria-label={running ? `Making the ${video ? 'video' : 'picture'}` : call.file?.path} style={{ aspectRatio: shape, width: `min(100%, 20rem, ${shape * 16}rem)` }} className="relative overflow-hidden rounded-2xl">
      <Made running={running} src={call.file?.id ? `/api/uploads/${call.file.id}` : undefined} video={video} alt={call.file?.path} onRatio={setRatio} />
    </div>
  );
}

// The pictures and clips a reply is making now, in the place where they end up; once the reply is saved its own files
// take over (ReplyFiles, CreatedFiles) and only a failure stays here.
export default function MakingInChat({ rounds, live }: { rounds: Round[]; live: boolean }) {
  const calls = shownMakers(rounds.flatMap((r) => r.calls), live);
  if (!calls.length) return null;
  return (
    <div className="flex flex-wrap items-end gap-2">
      {calls.map((c) => (
        <One key={c.id} call={c} />
      ))}
    </div>
  );
}
