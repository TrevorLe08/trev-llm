import { useEffect, useRef, useState, type ReactElement } from 'react';
import { ContextMenu } from 'radix-ui';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import { ClipboardPaste, Copy, Reply } from 'lucide-react';
import { toast } from 'sonner';
import { conversationsQuery } from '@/api/queries.ts';
import { chatPath } from '@/lib/paths.ts';
import { showError } from '@/state/store.ts';
import { replyTo } from '@/components/ui-intelligent/compose.ts';

type Field = HTMLTextAreaElement | HTMLInputElement;
const FIELD = 'textarea, input:is([type=text], [type=search], [type=url], [type=email], [type=number], :not([type]))';
// where selected text can be replied to: chat messages and Studio items, except a quiz (its answers would be asked)
const REPLYABLE = "[data-msg], [data-studio]:not([data-studio='quiz'])";

// Types into a field the way a keyboard would, so React's onChange and Ctrl+Z still work.
function typeInto(el: Field, text: string) {
  el.focus();
  document.execCommand('insertText', false, text);
}

// The clipboard API needs the page focused; the old copy command does not.
function copyOld(text: string) {
  const t = document.createElement('textarea');
  t.value = text;
  t.style.cssText = 'position:fixed;opacity:0';
  document.body.append(t);
  t.select();
  const ok = document.execCommand('copy');
  t.remove();
  return ok;
}

const ITEM =
  'flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground';

// The app's right-click menu, in place of the browser's (dialogs too: React events bubble out of their portals), with
// only what fits where it was opened: Copy on selected text, Paste in a text field, and Reply on text selected in a chat
// message or a Studio item other than a quiz. Reply shows that text above a chat box (Composer) and quotes it in the
// message sent; from a Studio item it goes to the latest chat of the notebook or project, or of the app. With none of
// them, nothing opens. Nothing opens on a left click or a selection either. Links, images and Shift+right-click keep the
// browser's menu.
export function RightClickMenu({ children }: { children: ReactElement }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { data: chats = [] } = useQuery(conversationsQuery('')); // newest first
  const [selected, setSelected] = useState('');
  const [replyable, setReplyable] = useState(false);
  const [field, setField] = useState<Field | null>(null); // the text field right-clicked, if any
  // What a picked item does runs once the menu has closed: while open, the menu keeps the focus, so nothing could be typed
  const after = useRef<(() => void) | null>(null);
  // the right button going down can clear the page's selection before the menu opens, so it is read at that moment
  const before = useRef({ text: '', node: null as Node | null });
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const sel = window.getSelection();
      if (e.button === 2) before.current = { text: sel?.toString() ?? '', node: sel?.anchorNode ?? null };
    };
    // the browser's own menu on a link, an image or a video (open in a new tab, save…), or anywhere with Shift (Inspect):
    // stopped before React sees it, so this menu neither opens nor blocks that one
    const native = (e: MouseEvent) => {
      if (e.shiftKey || (e.target as Element).closest?.('a[href], img, video')) e.stopPropagation();
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('contextmenu', native, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('contextmenu', native, true);
    };
  }, []);

  // false: nothing fits here, so no menu
  const open = (target: EventTarget) => {
    const f = (target as HTMLElement).closest<Field>(FIELD);
    setField(f);
    const sel = window.getSelection();
    const { text, node } = sel?.toString() ? { text: sel.toString(), node: sel.anchorNode } : before.current;
    const picked = f ? f.value.slice(f.selectionStart ?? 0, f.selectionEnd ?? 0) : text;
    const can = !f && !!text.trim() && !!(node instanceof Element ? node : node?.parentElement)?.closest(REPLYABLE);
    setSelected(picked);
    setReplyable(can);
    return !!(f || picked || can);
  };
  const copy = () =>
    void navigator.clipboard.writeText(selected).then(
      () => toast.success('Copied'),
      () => (copyOld(selected) ? toast.success('Copied') : showError('The browser blocked the clipboard: use Ctrl+C')),
    );
  const paste = async () => {
    const to = field;
    if (!to) return;
    try {
      typeInto(to, await navigator.clipboard.readText());
      toast.success('Pasted');
    } catch {
      showError('The browser blocked reading the clipboard: use Ctrl+V');
    }
  };
  const reply = () => {
    const text = selected.trim();
    if (pathname.includes('/chat/') || pathname.startsWith('/generation/')) return replyTo(text); // the open chat
    const [, kind, id] = pathname.split('/');
    const latest = chats.find((c) => c.agent_dir == null && (kind === 'notebooks' ? c.notebook_id === id : kind === 'projects' ? c.project_id === id : true));
    if (!latest) return replyTo(text); // no chat yet: the page's own box starts one
    replyTo(text, true);
    navigate(chatPath(latest.id, latest.project_id, latest.notebook_id, latest.agent_dir));
  };

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild onContextMenu={(e) => void (open(e.target) || e.preventDefault())}>
        {children}
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          onCloseAutoFocus={(e) => {
            const run = after.current;
            after.current = null;
            if (run) {
              e.preventDefault(); // the action places the focus itself
              run();
            }
          }}
          className="z-50 min-w-40 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {selected && (
            <ContextMenu.Item className={ITEM} onSelect={() => (after.current = copy)}>
              <Copy /> Copy
            </ContextMenu.Item>
          )}
          {field && (
            <ContextMenu.Item className={ITEM} onSelect={() => (after.current = () => void paste())}>
              <ClipboardPaste /> Paste
            </ContextMenu.Item>
          )}
          {replyable && (
            <ContextMenu.Item className={ITEM} onSelect={() => (after.current = reply)}>
              <Reply /> Reply
            </ContextMenu.Item>
          )}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
