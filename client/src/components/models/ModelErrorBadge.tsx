import type { ModelInfo } from '@/types.ts';

// The last error a model answered with (quota, refused, HTTP code…); cleared by its next success or test.
// Auto skips a model while it carries one.
export default function ModelErrorBadge({ error }: { error: ModelInfo['error'] }) {
  if (!error) return null;
  const at = new Date(error.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return (
    <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[0.6875rem] font-medium whitespace-nowrap text-destructive" title={`${at}: ${error.message}`}>
      {error.label} · {at}
    </span>
  );
}
