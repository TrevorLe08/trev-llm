import { memo } from 'react';
import katex from 'katex';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import Markdown from '@/components/chat/Markdown.tsx';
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

// Longer text of a block (a question, an option, a flashcard face) may hold Markdown: code blocks drawn like in chat
// answers, `code`, **bold**, lists. Only text that looks like it goes through the Markdown renderer; the rest stays light.
// Interface blocks are "not-prose" (so the chat's styles stay out of them), which also turns off prose inside: inline code,
// paragraphs and lists are styled here instead. Code blocks have their own look.
const RICH =
  '[&_:not(pre)>code]:rounded [&_:not(pre)>code]:bg-foreground/10 [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:text-[0.9em] [&_p]:my-1 [&_strong]:font-semibold [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-5';
export function Rich({ text, className }: { text: string; className?: string }) {
  return /[`*\n]/.test(text) ? <Markdown text={text} className={cn(RICH, className)} /> : <Tex text={text} />;
}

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
