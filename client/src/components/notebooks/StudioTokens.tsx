import { useQuery } from '@tanstack/react-query';
import { studioQuery } from '@/api/queries.ts';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';

// What Studio spent in this notebook: the tokens of its outputs in the list (all tries, also of one that failed), by
// the model that made them. Not part of a chat's context window, which counts what that chat's model receives.
export default function StudioTokens({ notebookId }: { notebookId: string }) {
  const { data: outputs = [] } = useQuery(studioQuery(notebookId));
  const used = outputs.filter((o) => o.tokens);
  const total = used.reduce((n, o) => n + (o.tokens ?? 0), 0);
  return (
    <div className="space-y-1 text-xs">
      <p className="flex items-baseline justify-between gap-2">
        <span className="text-muted-foreground">Studio</span>
        <span className="font-medium tabular-nums">
          {fmtTokens(total)} tokens <span className="font-normal text-muted-foreground">· {used.length} item{used.length === 1 ? '' : 's'}</span>
        </span>
      </p>
      <p className="text-[11px] text-muted-foreground">Spent making things in Studio, on top of the chats. Deleted items are not counted.</p>
    </div>
  );
}
