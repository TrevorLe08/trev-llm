import { memo, useContext } from 'react';
import katex from 'katex';
import { cn } from '@/lib/utils';
import { CITE } from '@/lib/remark-cite';
import Markdown from '@/components/chat/Markdown.tsx';
import { CiteContext, CiteRef } from '@/components/chat/Citations.tsx';
import { splitMath } from './parse.ts';

// Text with the [n] of a notebook answer as the buttons that open the passage, as in the answer around the block.
function Cited({ text }: { text: string }) {
  return text.split(CITE).map((s, i) => (i % 2 ? s.split(',').map((n, k) => <CiteRef key={`${i}.${k}`} n={Number(n)} />) : <span key={i}>{s}</span>));
}

// A block's string with its `code` in monospace and its $…$ maths drawn by KaTeX, as in chat answers (a $ inside `code`
// stays code). KaTeX escapes the text it is given and, not trusted, refuses \href and the like, so its HTML is safe to inject.
export const Tex = memo(function Tex({ text }: { text: string }) {
  const cites = !!useContext(CiteContext) && /\[\d/.test(text);
  if (!cites && !/[$`]|\\\(/.test(text)) return text;
  return text.split(/(`[^`\n]+`)/).map((s, j) =>
    j % 2 ? (
      <code key={j} className="rounded bg-foreground/10 px-1 py-0.5 font-mono text-[0.9em]">
        {s.slice(1, -1)}
      </code>
    ) : (
      splitMath(s).map((p, i) =>
        'text' in p ? (
          cites ? <Cited key={`${j}.${i}`} text={p.text} /> : <span key={`${j}.${i}`}>{p.text}</span>
        ) : (
          <span key={`${j}.${i}`} className={cn(p.display && 'block overflow-x-auto py-1 text-center')} dangerouslySetInnerHTML={{ __html: katex.renderToString(p.tex, { throwOnError: false, displayMode: p.display }) }} />
        ),
      )
    ),
  );
});

// Longer text of a block (a question, an option, a flashcard face) may hold Markdown: code blocks drawn like in chat
// answers, `code`, **bold**, lists. Only text that looks like it goes through the Markdown renderer; the rest stays light.
// Interface blocks are "not-prose" (so the chat's styles stay out of them), which also turns off prose inside: inline code,
// paragraphs and lists are styled here instead. Code blocks have their own look.
const RICH =
  '[&_:not(pre)>code]:rounded [&_:not(pre)>code]:bg-foreground/10 [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:text-[0.9em] [&_p]:my-1 [&_strong]:font-semibold [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_:is(h1,h2,h3,h4)]:mt-3 [&_:is(h1,h2,h3,h4)]:mb-1 [&_:is(h1,h2,h3,h4)]:font-semibold [&_:is(h1,h2,h3,h4):first-child]:mt-0 [&_:is(h1,h2)]:text-base [&_:is(h3,h4)]:text-[0.9375rem]';
export function Rich({ text, className }: { text: string; className?: string }) {
  const cites = useContext(CiteContext); // Markdown provides its own: hand on the answer's
  if (/[`*\n]/.test(text)) return <Markdown text={text} cites={cites} className={cn(RICH, className)} />;
  return className ? <div className={className}><Tex text={text} /></div> : <Tex text={text} />;
}

// A native radio drawn as a ring (picked: a thick blue ring around a white dot), so keyboard and screen readers work as usual.
export function Radio({ className, checked, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  return (
    <span className={cn('relative flex size-5 shrink-0', className)}>
      <input type="radio" checked={checked} className="peer absolute inset-0 m-0 cursor-pointer opacity-0 disabled:cursor-default" {...props} />
      <span className="pointer-events-none size-5 rounded-full border border-input shadow-xs peer-checked:border-[6px] peer-checked:border-primary peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 peer-disabled:opacity-70 peer-checked:bg-white dark:bg-input/30 dark:peer-checked:bg-white" />
    </span>
  );
}
