import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

interface Ask {
  title: string;
  description?: string;
  input?: string; // set = ask for text, starting with this value
  confirm: string;
  destructive?: boolean;
  resolve: (value: string | null) => void;
}

let show: (a: Ask) => void = () => {};

// Promise-based replacement for window.prompt/confirm. Resolves null on cancel, the text (or '') on confirm.
// Opens on the next tick so a menu that triggered it can finish closing and not steal focus back.
export const ask = (opts: Omit<Ask, 'resolve'>) => new Promise<string | null>((resolve) => setTimeout(() => show({ ...opts, resolve })));

export function AskDialog() {
  const [a, setA] = useState<Ask | null>(null);
  const [text, setText] = useState('');
  show = (next) => {
    setText(next.input ?? '');
    setA(next);
  };

  const close = (value: string | null) => {
    a?.resolve(value);
    setA(null);
  };
  const canConfirm = a?.input === undefined || text.trim() !== '';

  return (
    <Dialog open={!!a} onOpenChange={(open) => !open && close(null)}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canConfirm) close(text.trim());
          }}
        >
          <DialogHeader>
            <DialogTitle>{a?.title}</DialogTitle>
            <DialogDescription className={a?.description ? '' : 'sr-only'}>{a?.description ?? a?.title}</DialogDescription>
          </DialogHeader>
          {a?.input !== undefined && <Input autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label={a.title} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(null)}>
              Cancel
            </Button>
            <Button type="submit" variant={a?.destructive ? 'destructive' : 'default'} disabled={!canConfirm}>
              {a?.confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
