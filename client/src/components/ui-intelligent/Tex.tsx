import { memo } from 'react';
import katex from 'katex';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { splitMath } from './parse.ts';

// A block's string with its $…$ maths drawn by KaTeX, as in chat answers. KaTeX escapes the text it is given and, not
// trusted, refuses \href and the like, so its HTML is safe to inject.
export const Tex = memo(function Tex({ text }: { text: string }) {
  if (!/\$|\\\(/.test(text)) return text;
  return splitMath(text).map((p, i) =>
    'text' in p ? (
      <span key={i}>{p.text}</span>
    ) : (
      <span key={i} className={cn(p.display && 'block overflow-x-auto py-1 text-center')} dangerouslySetInnerHTML={{ __html: katex.renderToString(p.tex, { throwOnError: false, displayMode: p.display }) }} />
    ),
  );
});

// A native radio drawn like the round checkboxes (ticked: filled, with a check), so keyboard and screen readers work as usual.
export function Radio({ className, checked, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  return (
    <span className={cn('relative flex size-5 shrink-0', className)}>
      <input type="radio" checked={checked} className="peer absolute inset-0 m-0 cursor-pointer opacity-0 disabled:cursor-default" {...props} />
      <span className="pointer-events-none flex size-5 items-center justify-center rounded-full border border-input text-primary-foreground shadow-xs peer-checked:border-primary peer-checked:bg-primary peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 peer-disabled:opacity-70 dark:bg-input/30 dark:peer-checked:bg-primary">
        {checked && <Check className="size-3" strokeWidth={3} />}
      </span>
    </span>
  );
}
