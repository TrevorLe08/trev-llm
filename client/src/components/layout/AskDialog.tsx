import { useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export interface Ask {
  title: string;
  description?: string;
  input?: string; // set = ask for text, starting with this value
  confirm: string;
  alt?: string; // a second way to go on, beside `confirm`: the dialog then resolves with this label
  checkbox?: string; // optional checkbox shown above footer; passed to onCheck when confirmed
  onCheck?: (checked: boolean) => void;
  destructive?: boolean;
  resolve: (value: string | null) => void;
}

// Questions asked while one is open wait their turn, so every ask() is answered (none is dropped and left hanging).
let queue: Ask[] = [];
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const changed = () => listeners.forEach((l) => l());

// Promise-based replacement for window.prompt/confirm. Resolves null on cancel, the text (or '') on confirm.
// Opens on the next tick so a menu that triggered it can finish closing and not steal focus back.
export const ask = (opts: Omit<Ask, 'resolve'>) =>
  new Promise<string | null>((resolve) =>
    setTimeout(() => {
      queue = [...queue, { ...opts, resolve }];
      changed();
    }),
  );

// Answers `a` if it is the question showing (a double click answers it once, not the next one too).
export function answerAsk(a: Ask | null, value: string | null, checked = false) {
  if (!a || queue[0] !== a) return;
  queue = queue.slice(1);
  if (value !== null && checked) a.onCheck?.(true);
  a.resolve(value);
  changed();
}
export const askShowing = () => queue[0] ?? null;

export function AskDialog() {
  const a = useSyncExternalStore(subscribe, askShowing);
  const [text, setText] = useState('');
  const [checked, setChecked] = useState(false);
  const [shown, setShown] = useState<Ask | null>(null);
  if (shown !== a) {
    // a new question: its own starting text (set while rendering, so the last one's never flashes)
    setShown(a);
    setText(a?.input ?? '');
    setChecked(false);
  }

  const close = (value: string | null) => answerAsk(a, value, checked);
  const canConfirm = a?.input === undefined || text.trim() !== '';

  return (
    <Dialog open={!!a} onOpenChange={(open) => !open && close(null)}>
      <DialogContent className={a?.alt ? 'sm:max-w-lg' : 'sm:max-w-md'}> {/* three buttons need the wider one */}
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
          {a?.checkbox && (
            <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground select-none">
              <Checkbox checked={checked} onCheckedChange={(v) => setChecked(v === true)} />
              <span>{a.checkbox}</span>
            </label>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(null)}>
              Cancel
            </Button>
            {a?.alt && (
              <Button type="button" variant="outline" onClick={() => close(a.alt!)}>
                {a.alt}
              </Button>
            )}
            <Button type="submit" variant={a?.destructive ? 'destructive' : 'default'} disabled={!canConfirm}>
              {a?.confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
