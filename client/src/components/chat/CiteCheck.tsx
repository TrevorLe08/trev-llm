import { useState } from 'react';
import { useParams } from 'react-router';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { api } from '@/api/client.ts';
import { AUTO } from '@/state/models.ts';
import { confirmCloudSend, useDestination } from '@/state/privacy.ts';
import { guard, showError, useStore } from '@/state/store.ts';
import type { CiteCheckResult, Message } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/loaders/Spinner.tsx';

// "Check citations" under a notebook answer (server chat/cite-check.ts): the model picked in the top bar reads each
// sentence that cites [n] with those passages; a sentence they do not back is listed, the answer itself left as it is.
export default function CiteCheck({ m }: { m: Message }) {
  const notebookId = useParams().notebookId ?? '';
  const { provider, blocked } = useDestination();
  const [result, setResult] = useState<CiteCheckResult | undefined>(m.stats?.sources?.checked);
  const [running, setRunning] = useState(false);
  if (!notebookId || !Object.keys(m.stats?.sources?.cites ?? {}).length) return null;

  const check = async () => {
    const { providerId, model } = useStore.getState();
    if (!model || model === AUTO) return showError('Pick a model in the top bar first: Auto cannot choose one to check citations.');
    if (blocked) return showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`);
    if (!(await confirmCloudSend(provider, 0, undefined, notebookId))) return;
    setRunning(true);
    const r = await guard(() => api<CiteCheckResult>(`/notebooks/${notebookId}/messages/${m.id}/check-cites`, 'POST', { providerId, model, conversationId: m.conversation_id }));
    setRunning(false);
    if (r) setResult(r);
  };
  const again = (
    <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" disabled={running} onClick={() => void check()}>
      {running ? <Spinner /> : !result && <ShieldCheck />}
      {result ? 'Check again' : 'Check citations'}
    </Button>
  );
  if (!result) return <div className="flex">{again}</div>;
  const off = result.sentences.filter((s) => !s.ok);
  if (!off.length)
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span className="min-w-0 flex-1">
          All {result.sentences.length} cited sentence{result.sentences.length > 1 ? 's match' : ' matches'} the passages they cite (checked by {result.model}).
        </span>
        {again}
      </div>
    );
  return (
    <div role="note" className="space-y-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
      <div className="flex items-center gap-2">
        <ShieldAlert className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 font-medium">
          Not backed by the source: {off.length} of {result.sentences.length} cited sentences (checked by {result.model}). Open their [n] to read the passage.
        </span>
        {again}
      </div>
      <ul className="space-y-1 pl-6">
        {off.map((s, i) => (
          <li key={i} className="list-disc">
            <span className="italic">“{s.text}”</span>
            {s.why && <span className="text-amber-800/80 dark:text-amber-300/80"> — {s.why}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
