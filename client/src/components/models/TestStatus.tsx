import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { CheckCircle2, Copy, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { TestResult } from '@/state/store.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export default function TestStatus({ r, model }: { r?: TestResult; model: string }) {
  const [open, setOpen] = useState(false);
  if (!r) return <span className="text-xs text-muted-foreground">Not tested</span>;
  if (r.status === 'busy')
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Spinner kind="busy" className="size-3.5" /> Testing…
      </span>
    );
  if (r.status === 'ok')
    return (
      <Badge variant="success" title={`Reply: ${r.reply || '(empty)'}`}>
        <CheckCircle2 /> Works · {(r.ms / 1000).toFixed(1)}s
      </Badge>
    );
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex max-w-xs flex-col items-start gap-0.5 rounded-md text-left outline-none hover:opacity-80 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        aria-label={`View error for ${model}`}
      >
        <Badge variant="destructive">
          <XCircle /> Error · view details
        </Badge>
        <span className="w-full truncate text-xs text-destructive">{r.error}</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Error testing {model}</DialogTitle>
            <DialogDescription>Sau {(r.ms / 1000).toFixed(1)}s</DialogDescription>
          </DialogHeader>
          <pre className="max-h-80 overflow-y-auto rounded-md border bg-muted p-3 font-mono text-xs break-all whitespace-pre-wrap text-destructive">{r.error}</pre>
          <DialogFooter>
            <Button variant="outline" onClick={() => void navigator.clipboard.writeText(r.error).then(() => toast.success('Error copied'))}>
              <Copy /> Copy
            </Button>
            <DialogClose asChild>
              <Button>Close</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
