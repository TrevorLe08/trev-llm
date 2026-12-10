import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EditorContent, Extension, mergeAttributes, useEditor, type Editor } from '@tiptap/react';
import Image from '@tiptap/extension-image';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { TableKit } from '@tiptap/extension-table';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Markdown } from '@tiptap/markdown';
import { Fragment, type Node as PmNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Bold, Code, Code2, ExternalLink, Heading1, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListChecks, ListOrdered, Minus, Quote, RemoveFormatting, Strikethrough, Table2, Trash2, WandSparkles } from 'lucide-react';
import { isOwnImage } from '@/lib/images.ts';
import { api } from '@/api/client.ts';
import { parseNoteCitations, type NoteCitation, type NoteSourceInfo } from '@/lib/note-citations.ts';
import { cn } from '@/lib/utils';
import { keepSource } from '@/lib/keep-source.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ask } from '@/components/layout/AskDialog.tsx';

interface SlashState {
  from: number;
  to: number;
  query: string;
  top: number;
  left: number;
}

interface SlashCommand {
  id: string;
  label: string;
  hint: string;
  icon: typeof Heading1;
  run: (editor: Editor) => void;
}

const SLASH_COMMANDS: SlashCommand[] = [
  { id: 'h1', label: 'Heading 1', hint: '# Large heading', icon: Heading1, run: (ed) => ed.chain().focus().setHeading({ level: 1 }).run() },
  { id: 'h2', label: 'Heading 2', hint: '## Section heading', icon: Heading2, run: (ed) => ed.chain().focus().setHeading({ level: 2 }).run() },
  { id: 'h3', label: 'Heading 3', hint: '### Subheading', icon: Heading3, run: (ed) => ed.chain().focus().setHeading({ level: 3 }).run() },
  { id: 'ul', label: 'Bulleted list', hint: '- Simple list', icon: List, run: (ed) => ed.chain().focus().toggleBulletList().run() },
  { id: 'ol', label: 'Numbered list', hint: '1. Ordered list', icon: ListOrdered, run: (ed) => ed.chain().focus().toggleOrderedList().run() },
  { id: 'todo', label: 'Checklist', hint: '- [ ] Things to tick off', icon: ListChecks, run: (ed) => ed.chain().focus().toggleTaskList().run() },
  { id: 'table', label: 'Table', hint: '3 × 3, header row on top', icon: Table2, run: (ed) => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: 'quote', label: 'Quote', hint: '> Callout or quote', icon: Quote, run: (ed) => ed.chain().focus().toggleBlockquote().run() },
  { id: 'code', label: 'Code block', hint: '``` Preformatted code', icon: Code2, run: (ed) => ed.chain().focus().toggleCodeBlock().run() },
  { id: 'hr', label: 'Divider', hint: '--- Horizontal rule', icon: Minus, run: (ed) => ed.chain().focus().setHorizontalRule().run() },
];

// Module-level so BubbleMenu props keep one identity: a new object each render makes it dispatch a transaction,
// which re-renders this editor (shouldRerenderOnTransaction) and loops forever.
const BUBBLE_OPTIONS = { strategy: 'fixed', placement: 'top', offset: 6, flip: true, shift: { padding: 8 } } as const;
// In a dialog (a Trev document) the menus go inside it: outside, the modal makes them unclickable and a click closes it.
const bubbleAppendTo = (wrap: React.RefObject<HTMLElement | null>) => () => wrap.current?.closest<HTMLElement>('[role=dialog]') ?? document.body;
const bubbleShouldShow = ({ editor: ed, from, to }: { editor: Editor; from: number; to: number }) =>
  !ed.isDestroyed && from !== to && !ed.isActive('codeBlock') && ed.state.doc.textBetween(from, to).trim().length > 0;
const headingBefore = (ed: Editor) => {
  let last = '';
  const end = Math.min(ed.state.selection.from + 1, ed.state.doc.content.size);
  ed.state.doc.nodesBetween(0, end, (node) => {
    if (node.type.name === 'heading' && Number(node.attrs.level) >= 2 && Number(node.attrs.level) <= 6) last = node.textContent.trim();
  });
  return last || undefined;
};
// The table's rows and columns, while the cursor is in one (a selection gets the text menu above instead).
const TABLE_MENU_KEY = new PluginKey('tableMenu');
const tableShouldShow = ({ editor: ed, from, to }: { editor: Editor; from: number; to: number }) => !ed.isDestroyed && from === to && ed.isActive('table');

const CITE_PLUGIN_KEY = new PluginKey('noteCitations');
const INLINE_CITE_RE = /\[(\d+)\]/g;
const EXCERPT = 3000;

function createCitationsExtension(
  citationsRef: React.RefObject<Map<number, NoteCitation>>,
  onOpenRef: React.RefObject<(c: NoteCitation) => void>,
) {
  return Extension.create({
    name: 'noteCitations',
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: CITE_PLUGIN_KEY,
          props: {
            decorations(state) {
              const map = citationsRef.current;
              if (!map.size) return DecorationSet.empty;
              const decos: Decoration[] = [];
              state.doc.descendants((node, pos) => {
                if (node.type.name === 'codeBlock') return false;
                if (!node.isText || !node.text) return;
                if (node.marks.some((m) => m.type.name === 'code')) return;
                INLINE_CITE_RE.lastIndex = 0;
                let m: RegExpExecArray | null;
                while ((m = INLINE_CITE_RE.exec(node.text))) {
                  const n = Number(m[1]);
                  const cite = map.get(n);
                  if (!cite) continue;
                  const from = pos + m.index;
                  const to = from + m[0].length;
                  decos.push(
                    Decoration.inline(from, to, {
                      class: 'note-cite-pill',
                      'data-note-cite': String(n),
                      title: `${cite.name}${cite.page ? `, p. ${cite.page}` : ''} — click to preview source`,
                    }),
                  );
                }
              });
              return DecorationSet.create(state.doc, decos);
            },
            handleClick(_view, _pos, event) {
              const el = (event.target as HTMLElement | null)?.closest?.('[data-note-cite]') as HTMLElement | null;
              if (!el) return false;
              const n = Number(el.dataset.noteCite);
              const cite = citationsRef.current.get(n);
              if (!cite) return false;
              onOpenRef.current(cite);
              return true;
            },
          },
        }),
      ];
    },
  });
}

function detectSlash(editor: Editor, wrap: HTMLElement | null): SlashState | null {
  const { selection } = editor.state;
  if (!selection.empty || editor.isActive('codeBlock')) return null;
  const { $from } = selection;
  if (!$from.parent.isTextblock) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\0');
  const m = /(?:^|\s)\/([^\s/]*)$/.exec(before);
  if (!m) return null;
  const slashOffset = m[0].startsWith('/') ? m.index : m.index + 1;
  const from = $from.start() + slashOffset;
  const to = selection.from;
  if (!wrap) return { from, to, query: m[1], top: 32, left: 8 };
  const coords = editor.view.coordsAtPos(to);
  const rect = wrap.getBoundingClientRect();
  const top = Math.max(8, coords.bottom - rect.top + wrap.scrollTop + 4);
  const maxLeft = Math.max(8, rect.width - 216);
  const left = Math.min(Math.max(8, coords.left - rect.left), maxLeft);
  return { from, to, query: m[1], top, left };
}

// The table's rows ordered by the column the cursor is in (numbers by value, Vietnamese words as a dictionary does);
// the header row stays on top.
const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
function sortColumn(ed: Editor, desc: boolean) {
  const { $from } = ed.state.selection;
  let d = $from.depth;
  while (d > 0 && $from.node(d).type.name !== 'table') d--;
  if (!d || $from.depth < d + 2) return;
  const table = $from.node(d);
  const pos = $from.before(d);
  const col = TableMap.get(table).colCount($from.before(d + 2) - pos - 1);
  const rows: PmNode[] = [];
  table.forEach((r) => void rows.push(r));
  const head = rows[0]?.firstChild?.type.name === 'tableHeader' ? rows.splice(0, 1) : [];
  const key = (r: PmNode) => r.maybeChild(col)?.textContent.trim() ?? '';
  rows.sort((x, y) => (desc ? -1 : 1) * collator.compare(key(x), key(y)));
  ed.chain()
    .focus()
    .command(({ tr }) => (tr.replaceWith(pos, pos + table.nodeSize, table.copy(Fragment.from([...head, ...rows]))), true))
    .run();
}

// Pictures of the app are drawn; one from another site is not loaded (that would tell the site whatever its address
// carries, see lib/images.ts): its alt text and address show instead, and the Markdown keeps it as written.
const Picture = Image.extend({
  renderHTML({ HTMLAttributes }) {
    const src = String(HTMLAttributes.src ?? '');
    const attrs = isOwnImage(src) ? HTMLAttributes : { ...HTMLAttributes, src: '', title: `Picture from ${src}, not loaded` };
    return ['img', mergeAttributes(this.options.HTMLAttributes, attrs)];
  },
}).configure({ HTMLAttributes: { class: 'max-h-96 rounded-md' } });

const NO_SOURCES: NoteSourceInfo[] = [];

// A notebook's note (notebookId, sources: its [n] citations open the source), or any Markdown, e.g. a Trev document.
export default function NoteDraft({
  notebookId,
  value,
  sources = NO_SOURCES,
  onChange,
  focusRef,
  onImage,
  onEditWithAi,
}: {
  notebookId?: string;
  value: string;
  sources?: NoteSourceInfo[];
  onChange: (markdown: string) => void;
  focusRef?: React.RefObject<(() => void) | null>;
  onImage?: (file: File) => Promise<string | null>; // keeps a picture put in (a Trev's images/): its address
  onEditWithAi?: (picked: { text: string; section?: string }) => void; // floating "Edit with AI" right inside the selection menu
}) {
  const pickRef = useRef<HTMLInputElement>(null);
  const commands = useMemo(
    () => (onImage ? [...SLASH_COMMANDS, { id: 'image', label: 'Image', hint: 'A PNG or JPEG picture from your computer', icon: ImagePlus, run: () => pickRef.current?.click() }] : SLASH_COMMANDS),
    [onImage],
  );
  const wrapRef = useRef<HTMLDivElement>(null);
  const [appendTo] = useState(() => bubbleAppendTo(wrapRef));
  const suppressRef = useRef(true);
  // the text opened and the editor's writing of it: what is saved keeps the blocks not changed as they were written
  const baseRef = useRef({ src: value, norm: '' });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const citations = useMemo(() => parseNoteCitations(value, sources), [value, sources]);
  const citationsRef = useRef(citations);
  citationsRef.current = citations;

  const [openCite, setOpenCite] = useState<NoteCitation | null>(null);
  const onOpenRef = useRef<(c: NoteCitation) => void>(() => {});
  onOpenRef.current = (c) => setOpenCite(c);

  const [slash, setSlash] = useState<SlashState | null>(null);
  const [slashActive, setSlashActive] = useState(0);
  const filteredCommands = useMemo(() => {
    if (!slash) return [];
    const q = slash.query.toLowerCase();
    return commands.filter((c) => c.label.toLowerCase().includes(q) || c.id.includes(q));
  }, [slash, commands]);

  const slashStateRef = useRef<{ slash: SlashState | null; list: SlashCommand[]; active: number; pick: (cmd: SlashCommand) => void }>({
    slash: null,
    list: [],
    active: 0,
    pick: () => {},
  });

  const editor = useEditor({
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] }, // a document's "#### " stays a heading
        link: {
          openOnClick: false,
          autolink: true,
          HTMLAttributes: { class: 'text-primary underline underline-offset-2' },
        },
      }),
      Placeholder.configure({
        placeholder: 'Write here… Type "/" for blocks, or use Markdown shortcuts (#, **, -, >)',
      }),
      TableKit.configure({ table: { resizable: false } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Picture,
      Markdown,
      createCitationsExtension(citationsRef, onOpenRef),
    ],
    content: value,
    contentType: 'markdown',
    editorProps: {
      handleKeyDown(_view, event) {
        if (event.isComposing) return false;
        const st = slashStateRef.current;
        if (!st.slash || !st.list.length) return false;
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setSlashActive((i) => (i + 1) % st.list.length);
          return true;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setSlashActive((i) => (i - 1 + st.list.length) % st.list.length);
          return true;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          st.pick(st.list[st.active] ?? st.list[0]);
          return true;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          setSlash(null);
          return true;
        }
        return false;
      },
    },
    onUpdate({ editor: ed }) {
      const nextSlash = detectSlash(ed, wrapRef.current);
      setSlash(nextSlash);
      setSlashActive(0);
      if (suppressRef.current) return;
      onChangeRef.current(keepSource(baseRef.current.src, baseRef.current.norm, ed.getMarkdown()));
    },
    onSelectionUpdate({ editor: ed }) {
      const nextSlash = detectSlash(ed, wrapRef.current);
      setSlash(nextSlash);
      if (!nextSlash) setSlashActive(0);
    },
  });

  // Enable onUpdate after initial parse finishes so opening a note never marks it dirty.
  useEffect(() => {
    if (!editor) return;
    baseRef.current.norm = editor.getMarkdown();
    suppressRef.current = false;
  }, [editor]);

  // Refresh citation pills whenever parsed citations change.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta(CITE_PLUGIN_KEY, true));
  }, [editor, citations]);

  useEffect(() => {
    if (!focusRef) return;
    focusRef.current = () => editor?.commands.focus();
    return () => {
      focusRef.current = null;
    };
  }, [editor, focusRef]);

  const pickSlashCommand = (cmd: SlashCommand) => {
    if (!editor || !slash) return;
    editor.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run();
    cmd.run(editor);
    setSlash(null);
  };

  slashStateRef.current = {
    slash,
    list: filteredCommands,
    active: Math.min(slashActive, Math.max(0, filteredCommands.length - 1)),
    pick: pickSlashCommand,
  };

  const applyLink = async () => {
    if (!editor) return;
    const prev = String(editor.getAttributes('link').href ?? '');
    const next = await ask({ title: 'Link URL', description: 'Leave empty to remove the link.', input: prev || 'https://', confirm: 'Apply' });
    if (next === null) return;
    const url = next.trim();
    if (!url) editor.chain().focus().extendMarkRange('link').unsetLink().run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  };

  const preventBlur = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div ref={wrapRef} className="note-draft relative min-h-0 flex-1 overflow-y-auto text-sm leading-relaxed">
      {editor && (
        <BubbleMenu
          editor={editor}
          appendTo={appendTo}
          className="z-20"
          options={BUBBLE_OPTIONS}
          shouldShow={bubbleShouldShow}
        >
          <div className="flex max-w-[340px] flex-col rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
            {onEditWithAi && (() => {
              const section = headingBefore(editor);
              const { from, to } = editor.state.selection;
              return (
                <div className="mb-1 flex items-center gap-1.5 border-b pb-1 px-0.5 text-xs">
                  {section && (
                    <span className="max-w-44 truncate rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground" title={section}>
                      {section}
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="ml-auto h-6 gap-1 px-2 text-xs"
                    onMouseDown={preventBlur}
                    onClick={() => {
                      const text = editor.state.doc.textBetween(from, to, '\n').trim().slice(0, 2000);
                      if (text) onEditWithAi({ text, section });
                    }}
                  >
                    <WandSparkles className="size-3" /> Edit with AI
                  </Button>
                </div>
              );
            })()}
            <div className="flex flex-wrap items-center gap-0.5">
            {(
              [
                [Heading1, 'Heading 1', () => editor.chain().focus().toggleHeading({ level: 1 }).run(), editor.isActive('heading', { level: 1 })],
                [Heading2, 'Heading 2', () => editor.chain().focus().toggleHeading({ level: 2 }).run(), editor.isActive('heading', { level: 2 })],
                [Heading3, 'Heading 3', () => editor.chain().focus().toggleHeading({ level: 3 }).run(), editor.isActive('heading', { level: 3 })],
              ] as const
            ).map(([Icon, label, run, active]) => (
              <Button key={label} type="button" variant={active ? 'secondary' : 'ghost'} size="icon-xs" aria-label={label} title={label} onMouseDown={preventBlur} onClick={run}>
                <Icon />
              </Button>
            ))}
            <span className="mx-0.5 h-4 w-px bg-border" />
            {(
              [
                [Bold, 'Bold (Ctrl+B)', () => editor.chain().focus().toggleBold().run(), editor.isActive('bold')],
                [Italic, 'Italic (Ctrl+I)', () => editor.chain().focus().toggleItalic().run(), editor.isActive('italic')],
                [Strikethrough, 'Strikethrough', () => editor.chain().focus().toggleStrike().run(), editor.isActive('strike')],
                [Code, 'Inline code', () => editor.chain().focus().toggleCode().run(), editor.isActive('code')],
              ] as const
            ).map(([Icon, label, run, active]) => (
              <Button key={label} type="button" variant={active ? 'secondary' : 'ghost'} size="icon-xs" aria-label={label} title={label} onMouseDown={preventBlur} onClick={run}>
                <Icon />
              </Button>
            ))}
            <Button type="button" variant={editor.isActive('link') ? 'secondary' : 'ghost'} size="icon-xs" aria-label="Link" title="Link" onMouseDown={preventBlur} onClick={() => void applyLink()}>
              <Link2 />
            </Button>
            <span className="mx-0.5 h-4 w-px bg-border" />
            {(
              [
                [List, 'Bulleted list', () => editor.chain().focus().toggleBulletList().run(), editor.isActive('bulletList')],
                [ListOrdered, 'Numbered list', () => editor.chain().focus().toggleOrderedList().run(), editor.isActive('orderedList')],
                [Quote, 'Quote', () => editor.chain().focus().toggleBlockquote().run(), editor.isActive('blockquote')],
              ] as const
            ).map(([Icon, label, run, active]) => (
              <Button key={label} type="button" variant={active ? 'secondary' : 'ghost'} size="icon-xs" aria-label={label} title={label} onMouseDown={preventBlur} onClick={run}>
                <Icon />
              </Button>
            ))}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Clear formatting"
              title="Clear formatting"
              onMouseDown={preventBlur}
              onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
            >
              <RemoveFormatting />
            </Button>
            </div>
          </div>
        </BubbleMenu>
      )}

      {editor && (
        <BubbleMenu editor={editor} pluginKey={TABLE_MENU_KEY} appendTo={appendTo} className="z-10" options={BUBBLE_OPTIONS} shouldShow={tableShouldShow}>
          <div className="flex items-center gap-0.5 rounded-lg border bg-popover p-1 text-xs text-popover-foreground shadow-md">
            {(
              [
                ['Row above', () => editor.chain().focus().addRowBefore().run()],
                ['Row below', () => editor.chain().focus().addRowAfter().run()],
                ['Column left', () => editor.chain().focus().addColumnBefore().run()],
                ['Column right', () => editor.chain().focus().addColumnAfter().run()],
              ] as const
            ).map(([label, run]) => (
              <Button key={label} type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" title={`Add a ${label.toLowerCase()}`} onMouseDown={preventBlur} onClick={run}>
                + {label}
              </Button>
            ))}
            <span className="mx-0.5 h-4 w-px bg-border" />
            <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" title="Order the rows by this column, A to Z (0 to 9)" onMouseDown={preventBlur} onClick={() => sortColumn(editor, false)}>
              Sort A→Z
            </Button>
            <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" title="Order the rows by this column, Z to A (9 to 0)" onMouseDown={preventBlur} onClick={() => sortColumn(editor, true)}>
              Z→A
            </Button>
            <span className="mx-0.5 h-4 w-px bg-border" />
            <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onMouseDown={preventBlur} onClick={() => editor.chain().focus().deleteRow().run()}>
              − Row
            </Button>
            <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onMouseDown={preventBlur} onClick={() => editor.chain().focus().deleteColumn().run()}>
              − Column
            </Button>
            <Button type="button" variant="ghost" size="icon-xs" aria-label="Delete the table" title="Delete the table" onMouseDown={preventBlur} onClick={() => editor.chain().focus().deleteTable().run()}>
              <Trash2 />
            </Button>
          </div>
        </BubbleMenu>
      )}

      <EditorContent editor={editor} className="h-full min-h-full" />

      {onImage && (
        <input
          ref={pickRef}
          type="file"
          accept="image/png,image/jpeg"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            const src = file && (await onImage(file));
            if (src && editor && !editor.isDestroyed) editor.chain().focus().setImage({ src, alt: file.name.replace(/\.[^.]+$/, '') }).run();
          }}
        />
      )}

      {slash && filteredCommands.length > 0 && (
        <div
          role="listbox"
          aria-label="Insert block"
          style={{ top: slash.top, left: slash.left }}
          className="absolute z-30 w-52 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {filteredCommands.map((cmd, i) => (
            <button
              key={cmd.id}
              type="button"
              role="option"
              aria-selected={i === slashStateRef.current.active}
              onMouseDown={preventBlur}
              onMouseEnter={() => setSlashActive(i)}
              onClick={() => pickSlashCommand(cmd)}
              className={cn('flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs', i === slashStateRef.current.active && 'bg-accent text-accent-foreground')}
            >
              <cmd.icon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{cmd.label}</span>
                <span className="block truncate text-[11px] text-muted-foreground">{cmd.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {openCite && notebookId && <NoteCiteDialog notebookId={notebookId} cite={openCite} onClose={() => setOpenCite(null)} />}
    </div>
  );
}

function NoteCiteDialog({ notebookId, cite, onClose }: { notebookId: string; cite: NoteCitation; onClose: () => void }) {
  const { data, error } = useQuery({
    queryKey: ['notebook-source-text', notebookId, cite.sourceId],
    queryFn: () => api<{ name: string; text: string | null }>(`/notebooks/${notebookId}/sources/${cite.sourceId}/text`),
  });
  const text = data?.text ?? '';
  const excerpt = text.slice(0, EXCERPT);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[80vh] flex-col gap-3 sm:max-w-2xl">
        <DialogHeader className="pr-8">
          <DialogTitle className="truncate text-base" title={cite.name}>
            [{cite.n}] {cite.name}
          </DialogTitle>
          <DialogDescription>{cite.page ? `Page ${cite.page}` : cite.label}</DialogDescription>
        </DialogHeader>
        <Button variant="outline" size="sm" className="w-fit" asChild>
          <a href={`/api/notebooks/${notebookId}/sources/${cite.sourceId}/file${cite.page ? `#page=${cite.page}` : ''}`} target="_blank" rel="noreferrer">
            <ExternalLink /> {cite.page ? `Open PDF at page ${cite.page}` : 'Open source file'}
          </a>
        </Button>
        <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border bg-muted/40 p-3 text-sm">
          {error ? (
            <p className="text-muted-foreground">This source is no longer in the notebook.</p>
          ) : !data ? (
            <Spinner className="size-4" />
          ) : (
            <div className="whitespace-pre-wrap">{excerpt ? excerpt + (text.length > EXCERPT ? '…' : '') : 'No text.'}</div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
