import { Fragment, memo, useEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactElement } from 'react';
import ReactMarkdown, { type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { bundledLanguages, bundledLanguagesAlias, codeToHtml } from 'shiki';
import { Check, Copy, ImageOff } from 'lucide-react';
import { normalizeMath, openUi } from '@/lib/math';
import remarkBr from '@/lib/remark-br';
import remarkCite from '@/lib/remark-cite';
import type { Stats } from '@/types.ts';
import { CiteContext, CiteRef } from '@/components/chat/Citations.tsx';
import ZoomImage from '@/components/chat/ZoomImage.tsx';
import { hostOf, isOwnImage } from '@/lib/images';
import { PLAIN, indentStarts, stripLineNumbers } from '@/lib/code-lines';
import UiBlock, { UiLive, UiOpen } from '@/components/ui-intelligent/UiBlock.tsx';
import { cn } from '@/lib/utils';

// Light colours are inlined; index.css swaps in the --shiki-dark ones under .dark.
const THEMES = { light: 'one-light', dark: 'one-dark-pro' };

// Shiki uses VS Code's grammars (JSX comments, template strings… all right) and loads each language on first use.
function CodeBlock({ children }: ComponentProps<'pre'> & ExtraProps) {
  const code = children as ReactElement<{ className?: string; children?: string }>;
  const lang = /language-(\S+)/.exec(code?.props?.className ?? '')?.[1];
  const raw = String(code?.props?.children ?? '').replace(/\n$/, '');
  const plain = PLAIN.has(lang ?? 'text');
  const { text, start } = plain ? { text: raw, start: 1 } : stripLineNumbers(raw);
  // code of 3 lines or more gets numbered lines (CSS in index.css), so the AI need not write them in nor the reader count
  return <Code lang={lang} text={text} start={!plain && text.split('\n').length >= 3 ? start : undefined} />;
}

// One block of code in the app's code colours (One Light, One Dark Pro), with a Copy button: an answer's code blocks,
// and what a tool call read, ran, wrote or found (lib/tool-view.ts). `start`: the lines are numbered from it. `gutter`:
// each line's own number instead. `marks`: per line, '+' for a line an edit added and '-' for one it removed.
// `bare`: no bar with the language and Copy above the code (a tool call's blocks: the step's line already names them).
// show: spaces and tabs (whitespace) and the indent levels (guides) as spans the caller's CSS draws (.show-ws,
// .code-guides in index.css): the text itself is not changed, so a copy gets the real characters
type Show = { whitespace?: boolean; guides?: boolean; tabSize?: number };
export function Code({ lang, text, start, bare, gutter, marks, show, className }: { lang?: string; text: string; start?: number; bare?: boolean; gutter?: string[]; marks?: string; show?: Show; className?: string }) {
  const lines = text.split('\n');
  const numbered = start !== undefined || !!gutter;
  const first = start ?? 1;
  const gutterKey = gutter?.join('\n'); // a new array on every render of the caller must not highlight again
  const markOf = (i: number) => (marks?.[i] === '+' ? 'diff-add' : marks?.[i] === '-' ? 'diff-del' : '');
  const [hl, setHl] = useState<{ text: string; html: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const ran = useRef(false);
  // The highlighted HTML belongs to the text it was made from: while the block is still being written, the newest
  // text shows plain instead of an out-of-date highlight lagging behind it.
  const html = hl?.text === text ? hl.html : '';

  useEffect(() => {
    let alive = true;
    const guideStarts: Set<number>[] = [];
    const known = !!lang && (lang in bundledLanguages || lang in bundledLanguagesAlias);
    // A block that grows every frame is highlighted once its text holds still (shiki on each frame would stall the
    // stream); the first run, for a finished message, goes straight away.
    const timer = setTimeout(
      () => {
        ran.current = true;
        codeToHtml(text, {
          lang: known ? lang : 'text',
          themes: THEMES,
          transformers: [
            {
              line(node, n) {
                if (gutter) node.properties['data-n'] = gutter[n - 1] ?? '';
                if (markOf(n - 1)) this.addClassToHast(node, markOf(n - 1));
              },
              span(node, n, col) {
                if (!show?.whitespace && !show?.guides) return;
                const t = node.children[0];
                if (node.children.length !== 1 || t.type !== 'text' || !/[ \t]/.test(t.value)) return;
                const starts = show.guides ? (guideStarts[n - 1] ??= indentStarts(lines[n - 1] ?? '', show.tabSize ?? 4)) : null;
                const out: typeof node.children = [];
                let plain = '';
                [...t.value].forEach((ch, i) => {
                  const ws = ch === ' ' || ch === '\t';
                  const guide = !!starts?.has(col + i);
                  if (!guide && !(ws && show.whitespace)) return void (plain += ch);
                  if (plain) out.push({ type: 'text', value: plain });
                  plain = '';
                  const cls = [ws && show.whitespace && 'ws', guide && 'ig', ch === '\t' && 'tab'].filter(Boolean).join(' ');
                  out.push({ type: 'element', tagName: 'span', properties: { class: cls }, children: [{ type: 'text', value: ch }] });
                });
                if (plain) out.push({ type: 'text', value: plain });
                node.children = out;
              },
            },
          ],
        })
          .then((h) => alive && setHl({ text, html: h }))
          .catch(() => {}); // keep the plain fallback
      },
      ran.current ? 150 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- gutter by its text (gutterKey), markOf by marks
  }, [text, lang, gutterKey, marks, show?.whitespace, show?.guides, show?.tabSize]);

  return (
    <div className={cn('not-prose my-3 overflow-hidden rounded-lg border bg-[#fafafa] text-[0.875rem] dark:border-white/10 dark:bg-[#282c34]', className)}>
      {!bare && (
        <div className="flex items-center justify-between bg-[#eaeaeb] px-3 py-1 text-xs text-[#696c77] dark:bg-[#21252b] dark:text-[#7f848e]">
          <span>{lang ?? 'text'}</span>
          <button
            className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-black/5 hover:text-[#383a42] dark:hover:bg-white/10 dark:hover:text-[#abb2bf]"
            onClick={() => {
              void navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      )}
      <div
        // code-rows: each line a row of its own, so an added or removed line is coloured from edge to edge (index.css)
        className={cn(numbered && 'code-lines', marks && 'code-rows')}
        style={numbered ? ({ counterReset: `line ${first - 1}`, '--gutter': `${Math.max(...(gutter ?? [String(first + lines.length - 1)]).map((g) => g.length), 1)}ch` } as CSSProperties) : undefined}
      >
        {html ? (
          // Shiki escapes the code itself, so this HTML is safe to inject.
          <div className="leading-relaxed [&_pre]:overflow-x-auto [&_pre]:p-4" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <pre className="overflow-x-auto p-4 leading-relaxed text-[#383a42] dark:text-[#abb2bf]">
            <code>
              {lines.map((l, i) => (
                <Fragment key={i}>
                  {i > 0 && '\n'}
                  <span className={cn('line', markOf(i))} data-n={gutter ? (gutter[i] ?? '') : undefined}>
                    {l}
                  </span>
                </Fragment>
              ))}
            </code>
          </pre>
        )}
      </div>
    </div>
  );
}

// A ```ui block is an interface the AI drew (components/ui-intelligent); other code blocks are highlighted.
function Pre(props: ComponentProps<'pre'> & ExtraProps) {
  const code = props.children as ReactElement<{ className?: string; children?: string }>;
  if (!/\blanguage-ui\b/.test(code?.props?.className ?? '')) return <CodeBlock {...props} />;
  return <UiBlock text={String(code.props.children ?? '')} fallback={<CodeBlock {...props} />} />;
}

// Bordered, horizontally scrollable table so a wide table doesn't push the chat column sideways.
function Table({ node: _node, ...props }: ComponentProps<'table'> & ExtraProps) {
  return (
    <div className="my-3 overflow-x-auto rounded-lg border bg-card">
      <table {...props} />
    </div>
  );
}

// Web links open in a new tab so the chat stays where it is (in the desktop app: the default browser, desktop
// main.rs on_new_window); footnote and other in-page links keep their default. An address the AI wrote without its
// http:// (www.example.com, localhost:5173) is one too: as a relative link it would have opened inside the app.
// #cite-N is a notebook answer's citation. A link react-markdown emptied (a scheme it does not let through, like the
// sandbox:/file.docx some models write for a file they saved) is only its text: as href="" it reloaded the page.
function Link({ node: _node, href, ...props }: ComponentProps<'a'> & ExtraProps) {
  const cite = /^#cite-(\d+)$/.exec(href ?? '');
  if (cite) return <CiteRef n={Number(cite[1])} />;
  if (!href) return <span>{props.children}</span>;
  const web = /^https?:/i.test(href ?? '') ? href : /^(www\.|localhost:\d|127\.0\.0\.1:\d)/i.test(href ?? '') ? `http://${href}` : null;
  return web ? <a href={web} target="_blank" rel="noopener noreferrer" {...props} /> : <a href={href} {...props} />;
}

// Pictures in an answer open large when clicked. Ones from other sites wait for a click: loading them would tell that
// site whatever the URL carries (see lib/images.ts).
function Img({ node: _node, src, alt }: ComponentProps<'img'> & ExtraProps) {
  const [allowed, setAllowed] = useState(false);
  if (typeof src !== 'string') return null;
  if (allowed || isOwnImage(src))
    return (
      <span className="my-3 flex justify-center">
        <ZoomImage src={src} alt={alt} className="max-h-96 rounded-lg" />
      </span>
    );
  return (
    <button
      type="button"
      onClick={() => setAllowed(true)}
      className="not-prose inline-flex max-w-full items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-left text-xs text-muted-foreground hover:bg-accent"
      title={src}
    >
      <ImageOff className="size-4 shrink-0" />
      <span className="truncate">
        Image from <b className="font-medium text-foreground">{hostOf(src)}</b>
        {alt ? ` (${alt})` : ''} · click to load
      </span>
    </button>
  );
}

// cites: a notebook answer's sources, turning its [n] into buttons that open the passage. live: the reply is still
// being written.
const Markdown = memo(function Markdown({ text, cites, live = false, className }: { text: string; cites?: Stats['sources']; live?: boolean; className?: string }) {
  return (
    <div className={cn('prose prose-neutral dark:prose-invert max-w-none leading-relaxed prose-headings:mt-5 prose-headings:mb-2 prose-h1:text-[1.5em] prose-h1:font-bold prose-h2:text-[1.3em] prose-h3:text-[1.15em] prose-p:my-2 prose-blockquote:my-3 prose-ol:my-2 prose-ul:my-2 prose-li:my-0.5 prose-table:my-0 prose-th:bg-muted/60 prose-th:px-3 prose-th:py-2 prose-td:px-3 prose-td:py-2 prose-td:align-top prose-tr:border-border prose-thead:border-border prose-code:rounded prose-code:bg-muted prose-code:px-1.5 prose-code:py-0.5 prose-code:font-normal prose-code:before:content-none prose-code:after:content-none [&_.katex-display]:my-3 [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_blockquote_p]:before:content-none [&_blockquote_p]:after:content-none [&_li>p]:my-0 [&>:first-child]:mt-0 [&>:last-child]:mb-0', className)}>
      <CiteContext.Provider value={cites}>
        <UiLive.Provider value={live}>
          <UiOpen.Provider value={live ? openUi(text) : null}>
            <ReactMarkdown remarkPlugins={cites ? [remarkGfm, remarkMath, remarkBr, remarkCite] : [remarkGfm, remarkMath, remarkBr]} rehypePlugins={[rehypeKatex]} components={{ pre: Pre, table: Table, a: Link, img: Img }}>
              {normalizeMath(text)}
            </ReactMarkdown>
          </UiOpen.Provider>
        </UiLive.Provider>
      </CiteContext.Provider>
    </div>
  );
});
export default Markdown;

// A Markdown file (README.md, notes): drawn (Preview) or its text with line numbers (Code), switched by two tabs over it.
export function MarkdownFile({ text }: { text: string }) {
  const [code, setCode] = useState(false);
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="How to show the file" className="flex w-fit gap-0.5 rounded-lg bg-muted p-0.5 text-sm">
        {([false, true] as const).map((c) => (
          <button
            key={String(c)}
            role="tab"
            aria-selected={code === c}
            onClick={() => setCode(c)}
            className={cn('cursor-pointer rounded-md px-2.5 py-0.5 text-muted-foreground transition-colors hover:text-foreground', code === c && 'bg-background font-medium text-foreground shadow-xs')}
          >
            {c ? 'Code' : 'Preview'}
          </button>
        ))}
      </div>
      {code ? <Code lang="md" text={text.replace(/\r\n/g, '\n').replace(/\n$/, '')} start={1} bare className="my-0 text-xs" /> : <Markdown text={text} />}
    </div>
  );
}
