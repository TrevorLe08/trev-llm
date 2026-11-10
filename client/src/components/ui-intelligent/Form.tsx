import { useId, useState } from 'react';
import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { Checkbox } from '@/components/ui/checkbox.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select.tsx';
import { fillPrompt, type Block } from './parse.ts';
import { Radio, Tex } from './Tex.tsx';
import { OLD_TITLE, useCompose } from './compose.ts';

// Questions the AI asks back: what is filled in becomes the next message, put in the chat box to send.
export default function Form({ fields, submit }: Extract<Block, { type: 'form' }>) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(fields.filter((f) => f.kind === 'checkbox').map((f) => [f.id, 'no'])));
  const set = (id: string, v: string) => setVals((x) => ({ ...x, [id]: v }));
  const [picked, setPicked] = useState<Record<string, string[]>>({}); // 'checks' fields
  const uid = useId(); // a chat can hold several forms with the same field ids
  const send = useCompose();

  return (
    <form
      className="divide-y"
      onSubmit={(e) => {
        e.preventDefault();
        send?.(fillPrompt(submit.prompt, { ...vals, ...Object.fromEntries(Object.entries(picked).map(([k, v]) => [k, v.join(', ')])) }));
      }}
    >
      {fields.map((f) => {
        const fid = `${uid}-${f.id}`;
        if (f.kind === 'checkbox')
          return (
            <label key={f.id} className="flex items-center gap-2 py-3 text-sm first:pt-0">
              <Checkbox aria-label={f.label} checked={vals[f.id] === 'yes'} onCheckedChange={(c) => set(f.id, c === true ? 'yes' : 'no')} />
              <Tex text={f.label} />
            </label>
          );
        return (
          <div key={f.id} className="space-y-1.5 py-3 first:pt-0">
            <label htmlFor={fid} className="text-sm font-medium">
              <Tex text={f.label} />
            </label>
            {f.kind === 'select' ? (
              <Select value={vals[f.id] ?? ''} onValueChange={(v) => set(f.id, v)}>
                <SelectTrigger id={fid} className="w-full">
                  <SelectValue placeholder={f.placeholder ?? 'Choose…'} />
                </SelectTrigger>
                <SelectContent>
                  {f.options.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : f.kind === 'choice' ? (
              <div id={fid} role="radiogroup" aria-label={f.label} className="space-y-0.5">
                {f.options.map((o) => (
                  <label key={o} className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1.5 text-sm hover:bg-accent/50">
                    <Radio name={fid} checked={vals[f.id] === o} onChange={() => set(f.id, o)} />
                    <Tex text={o} />
                  </label>
                ))}
              </div>
            ) : f.kind === 'checks' ? (
              <div id={fid} role="group" aria-label={f.label} className="space-y-0.5">
                {f.options.map((o) => (
                  <label key={o} className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1.5 text-sm hover:bg-accent/50">
                    <Checkbox
                      checked={picked[f.id]?.includes(o) ?? false}
                      onCheckedChange={(c) => setPicked((p) => ({ ...p, [f.id]: f.options.filter((x) => (x === o ? c === true : p[f.id]?.includes(x))) }))}
                    />
                    <Tex text={o} />
                  </label>
                ))}
              </div>
            ) : f.kind === 'textarea' ? (
              <Textarea id={fid} placeholder={f.placeholder} value={vals[f.id] ?? ''} onChange={(e) => set(f.id, e.target.value)} className="min-h-24" />
            ) : (
              <Input id={fid} type={f.kind === 'number' ? 'number' : 'text'} placeholder={f.placeholder} value={vals[f.id] ?? ''} onChange={(e) => set(f.id, e.target.value)} />
            )}
          </div>
        );
      })}
      <div className="pt-3">
        <Button type="submit" className="h-auto min-h-9 w-full rounded-full py-1.5 whitespace-normal" disabled={!send} title={send ? undefined : OLD_TITLE}>
          <Send /> {submit.label}
        </Button>
      </div>
    </form>
  );
}
