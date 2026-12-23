import { useEffect, useRef, useState } from 'react';
import { Switch as SwitchPrimitive } from 'radix-ui';
import { Film, History, ImageIcon, Info, Lightbulb, Sparkles, SquarePen, UserRound, Wand2 } from 'lucide-react';
import ChatView from '@/components/chat/ChatView.tsx';
import Composer from '@/components/chat/Composer.tsx';
import { useOpenChat } from '@/components/chat/useOpenChat.ts';
import { ITEM_TYPE, type Makers, shortId, type BoardChat, type BoardItem } from '@/components/generation/boards.ts';
import AgentSheet, { type SheetTab } from '@/components/generation/AgentSheet.tsx';
import ModelButton from '@/components/generation/ModelButton.tsx';
import { compose } from '@/components/ui-intelligent/compose.ts';
import { Button } from '@/components/ui/button';

// Between making it yourself and asking the agent, in the same words on both sides.
export const AgentSwitch = ({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) => (
  <SwitchPrimitive.Root
    checked={on}
    onCheckedChange={onChange}
    aria-label="Agent"
    title={on ? 'Agent is on: click to write the prompts yourself' : 'Agent: say it in your own words, an AI thinks up the prompt and makes it'}
    className="inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full bg-input p-0.5 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=checked]:bg-primary"
  >
    <SwitchPrimitive.Thumb className="flex size-6 items-center justify-center rounded-full bg-white text-neutral-500 shadow-sm transition-transform data-[state=checked]:translate-x-5 data-[state=checked]:text-primary">
      <Sparkles className="size-3.5" />
    </SwitchPrimitive.Thumb>
  </SwitchPrimitive.Root>
);

const STARTS = [
  [Lightbulb, 'Think up ideas with me', 'Give me 4 different ideas for a picture of '],
  [Wand2, 'Change a picture here', 'Change this picture: #'],
  [UserRound, 'Make a character to draw again', 'Make a character named '],
] as const;

// The generation's agent, beside its board: a chat (ChatView) whose tools make pictures and clips of this board.
export default function AgentPanel({ boardId, notes, items, chats, chatId, makers, onChat, onOff }: { boardId: string; notes: string; items: BoardItem[]; chats: BoardChat[]; chatId?: string; makers?: Makers; onChat: (id: string | null) => void; onOff: () => void }) {
  useOpenChat(chatId);
  const [over, setOver] = useState(false);
  const title = chats.find((c) => c.id === chatId)?.title ?? 'New chat';
  const isItem = (e: React.DragEvent) => e.dataTransfer.types.includes(ITEM_TYPE);
  const [sheet, setSheet] = useState<SheetTab | null>(null);
  // the open chat was deleted: on to a new one
  const known = useRef('');
  useEffect(() => {
    if (chats.some((c) => c.id === chatId)) known.current = chatId!;
    else if (chatId && known.current === chatId) onChat(null);
  }, [chats, chatId, onChat]);
  useEffect(() => {
    if (!over) return;
    const end = () => setOver(false); // let go outside the panel
    window.addEventListener('dragend', end);
    return () => window.removeEventListener('dragend', end);
  }, [over]);

  return (
    <aside
      aria-label="Agent"
      onDragOver={(e) => isItem(e) && (e.preventDefault(), setOver(true))}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const item = items.find((i) => i.id === e.dataTransfer.getData(ITEM_TYPE));
        if (!item) return;
        e.preventDefault();
        compose(`${shortId(item)} `, true);
      }}
      className="relative flex w-[clamp(22rem,36%,34rem)] shrink-0 animate-in flex-col border-l bg-background duration-200 fade-in slide-in-from-right-4 @max-3xl:absolute @max-3xl:inset-0 @max-3xl:z-40 @max-3xl:w-full"
    >
      {over && <div className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary/10 text-sm font-medium text-primary">Drop to tell the agent about it</div>}
      {sheet && <AgentSheet tab={sheet} onTab={setSheet} boardId={boardId} notes={notes} chats={chats} chatId={chatId} />}
      <header className="flex items-center gap-1 px-3 pt-3 pb-1">
        <h2 className="min-w-0 flex-1 truncate px-1 text-sm font-medium" title={title}>{title}</h2>
        <Button variant="ghost" size="icon-sm" onClick={() => onChat(null)} disabled={!chatId} aria-label="New chat" title="New chat">
          <SquarePen />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => setSheet(sheet === 'info' ? null : 'info')} aria-pressed={sheet === 'info'} aria-label="Context, chats and notes" title="Context, chats and notes">
          <Info />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => setSheet(sheet === 'chats' ? null : 'chats')} aria-pressed={sheet === 'chats'} aria-label="Chats" title="Chats">
          <History />
        </Button>
        <AgentSwitch on onChange={onOff} />
      </header>
      <div className="flex min-w-0 flex-wrap items-center gap-x-1 border-b px-3 pb-2 text-xs text-muted-foreground [&_button]:px-1.5 [&_button>svg]:hidden">
        <span className="flex max-w-full min-w-0 items-center pr-2">
          <ImageIcon className="mr-1 size-4 shrink-0" role="img" aria-label="Draws with" />
          <ModelButton kind="image" makers={makers} />
        </span>
        <span className="flex max-w-full min-w-0 items-center">
          <Film className="mr-1 size-4 shrink-0" role="img" aria-label="Films with" />
          <ModelButton kind="video" makers={makers} />
        </span>
      </div>
      {chatId ? (
        <div className="flex min-h-0 flex-1">
          <ChatView key={chatId} conversationId={chatId} />
        </div>
      ) : (
        <>
          <div className="flex min-h-0 flex-1 flex-col justify-end gap-2 overflow-y-auto p-4">
            <h3 className="pb-2 text-2xl font-semibold tracking-tight text-balance">What shall we make?</h3>
            {STARTS.map(([Icon, label, text]) => (
              <button key={label} type="button" onClick={() => compose(text)} className="flex w-fit cursor-pointer items-center gap-2 rounded-xl border bg-muted/40 px-3 py-2 text-left text-sm transition-colors hover:bg-accent [&_svg]:size-4 [&_svg]:text-muted-foreground">
                <Icon /> {label}
              </button>
            ))}
          </div>
          <Composer boardId={boardId} />
        </>
      )}
    </aside>
  );
}
