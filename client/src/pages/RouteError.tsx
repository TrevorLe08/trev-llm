import { Link, useRouteError } from 'react-router';
import { Button } from '@/components/ui/button';

// Shown in place of a page whose loader failed, e.g. a deleted conversation's URL.
export function RouteError() {
  const err = useRouteError() as { message?: string } | undefined;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-lg font-semibold">Could not open this page</p>
      <p className="max-w-md text-sm text-muted-foreground">{err?.message ?? 'Unknown error'}</p>
      <Button asChild>
        <Link to="/chat">Back to a new chat</Link>
      </Button>
    </div>
  );
}
