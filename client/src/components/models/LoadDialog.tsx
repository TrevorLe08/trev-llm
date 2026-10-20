import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { loadModel } from '@/state/models.ts';
import type { ModelInfo } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';

export default function LoadDialog({ model, open, onOpenChange }: { model: ModelInfo; open: boolean; onOpenChange: (open: boolean) => void }) {
  const max = model.maxContext ?? 32768;
  const [ctx, setCtx] = useState(Math.min(8192, max));
  const [flash, setFlash] = useState(true);
  const [kvGpu, setKvGpu] = useState(true);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    await loadModel({ model: model.id, context_length: ctx, flash_attention: flash, offload_kv_cache_to_gpu: kvGpu });
    setBusy(false);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Load {model.name ?? model.id}</DialogTitle>
          <DialogDescription>{[model.params, model.quant, model.format].filter(Boolean).join(' · ') || model.id}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="flex items-center justify-between">
            <Label htmlFor="ctx">Context length</Label>
            <span className="text-xs text-muted-foreground">max {max.toLocaleString()}</span>
          </div>
          <Slider min={512} max={max} step={512} value={[ctx]} onValueChange={([v]) => setCtx(v)} aria-label="Context length" />
          <Input id="ctx" type="number" min={512} max={max} value={ctx} onChange={(e) => setCtx(Math.min(max, Math.max(512, +e.target.value)))} />
        </div>
        <div className="flex items-center justify-between">
          <Label htmlFor="flash">Flash attention</Label>
          <Switch id="flash" checked={flash} onCheckedChange={setFlash} />
        </div>
        <div className="flex items-center justify-between">
          <Label htmlFor="kv">Keep KV cache on GPU</Label>
          <Switch id="kv" checked={kvGpu} onCheckedChange={setKvGpu} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Load
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
