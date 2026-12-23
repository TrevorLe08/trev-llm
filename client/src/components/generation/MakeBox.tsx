import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUp, ImagePlus, Plus, UserRound, X } from 'lucide-react';
import { charactersOf, EMPTY, fitAspect, fitOptions, ITEM_TYPE, lastFrame, makersQuery, shortId, type BoardItem, type Draft, type Options } from '@/components/generation/boards.ts';
import ChatModelPicker from '@/components/chat/ModelPicker.tsx';
import { AgentSwitch } from '@/components/generation/AgentPanel.tsx';
import { useMentions } from '@/components/generation/Mentions.tsx';
import MakeOptions from '@/components/generation/MakeOptions.tsx';
import { ask } from '@/components/layout/AskDialog.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { modelLabel } from '@/lib/model-name.ts';
import { cn } from '@/lib/utils';
import { showError } from '@/state/store.ts';

const KEY = 'generation-options';
const START: Options = { kind: 'image', aspect: '16:9', size: '1K', resolution: '720p', seconds: 5, count: 2, agent: false };
export function useOptions() {
  const [options, set] = useState<Options>(() => {
    try {
      return { ...START, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    } catch {
      return START;
    }
  });
  const save = (o: Options) => {
    set(o);
    localStorage.setItem(KEY, JSON.stringify(o));
  };
  return [options, save] as const;
}

// The box a picture or clip is asked for in: the words, then one button for how it is made (MakeOptions).
// onAgent: the switch, with what the box holds; `agent`: it is on, and the box takes a message for the agent instead.
export default function MakeBox({ items = [], draft, setDraft, options: saved, setOptions, onAdd, onMake, onAgent, agent = false, big }: { items?: BoardItem[]; draft: Draft; setDraft: (d: Draft) => void; options: Options; setOptions: (o: Options) => void; onAdd?: (pictures: File[]) => Promise<string[]>; onMake: (o: Options) => Promise<void>; onAgent: (text: string) => void; agent?: boolean; big?: boolean }) {
  const { data: makers } = useQuery(makersQuery);
  const options = fitOptions(saved, makers);
  const [busy, setBusy] = useState(false);
  const [caret, setCaret] = useState(0);
  const [over, setOver] = useState(false); // something is dragged over the box
  const file = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const video = options.kind === 'video';
  const maker = video ? makers?.video : makers?.image;
  const characters = charactersOf(items);
  const starts = [...new Set([...(draft.edit ? [draft.edit] : []), ...draft.refs])].map((id) => items.find((i) => i.id === id)).filter((i) => !!i);

  const named = characters.filter((c) => draft.prompt.toLowerCase().includes(`@${c.character!.toLowerCase()}`));
  const ignored = !video && !!makers?.image?.wordsOnly && (starts.length > 0 || named.length > 0);
  // most video models start from one picture; some film who is in several (server boards.ts make)
  const several = new Set([...starts, ...named]).size > 1;
  const tooMany = video && !agent && several && !makers?.video?.refs;

  const mentions = useMentions({ text: draft.prompt, caret, items: onAdd && items, area: text, onChange: (prompt, at) => (setDraft({ ...draft, prompt }), setCaret(at)) });
  const canGo = !busy && !!draft.prompt.trim() && (agent || (!!maker && !ignored && !tooMany));

  const setKind = (kind: Options['kind']) => {
    setOptions({ ...options, kind, count: kind === 'video' ? 1 : options.count, aspect: fitAspect(options.aspect, makers?.aspects[kind] ?? [options.aspect]) }); // several clips cost the most: asked for, never carried over
    if (kind === 'video') setDraft({ prompt: draft.prompt, refs: [...new Set([...(draft.edit ? [draft.edit] : []), ...draft.refs])] });
  };
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      showError(e as Error);
    } finally {
      setBusy(false);
    }
  };
  const startFrom = (ids: string[]) => setDraft({ ...draft, refs: [...new Set([...draft.refs, ...ids])].slice(0, 4) });
  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const item = items.find((i) => i.id === e.dataTransfer.getData(ITEM_TYPE));
    if (!item) return add([...e.dataTransfer.files]);
    if (item.kind === 'image') return startFrom([item.id]);
    void run(async () => upload([await lastFrame(`/api/uploads/${item.attachment_id}`)]));
  };
  const add = (files: File[]) => {
    const pictures = files.filter((f) => f.type.startsWith('image/'));
    if (pictures.length) void run(() => upload(pictures));
  };
  const upload = async (pictures: File[]) => {
    if (onAdd) startFrom(await onAdd(pictures));
  };
  const newCharacter = async () => {
    const name = await ask({ title: 'New character', description: 'Its name: write @name in a prompt to draw them again.', input: '', confirm: 'Next' });
    if (!name?.trim()) return;
    setOptions({ ...options, kind: 'image', aspect: '16:9' });
    setDraft({ ...EMPTY, character: name.trim() });
    text.current?.focus();
  };
  const go = () => {
    if (canGo) void run(() => onMake(options));
  };

  return (
    <form
      onSubmit={(e) => (e.preventDefault(), go())}
      onDragOver={(e) => (e.preventDefault(), setOver(!!onAdd))}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={drop}
      data-dragging={over || undefined}
      className={cn('@container composer-box relative w-full rounded-3xl border p-2 text-left transition-[color,box-shadow,border-color,background-color]', over && 'ring-2 ring-primary')} // the chat box's look (index.css)
    >
      {mentions.menu}
      {(starts.length > 0 || draft.character) && (
        <div className="flex flex-wrap items-center gap-2 px-1 pb-2">
          {starts.map((i) => (
            <span key={i.id} className="group relative">
              <img src={`/api/uploads/${i.attachment_id}`} alt={i.character ?? i.prompt} className="h-12 w-16 rounded-md border object-cover object-top" />
              <button type="button" onClick={() => setDraft({ ...draft, edit: draft.edit === i.id ? undefined : draft.edit, refs: draft.refs.filter((r) => r !== i.id) })} className="absolute -top-1.5 -right-1.5 cursor-pointer rounded-full bg-foreground p-0.5 text-background" aria-label="Remove this picture">
                <X className="size-3" />
              </button>
            </span>
          ))}
          <span className="text-xs text-muted-foreground">{draft.character ? `New character: ${draft.character}` : draft.edit ? 'Say what to change: it becomes a new version' : tooMany ? '' : video && !(makers?.video?.refs && (several || starts[0]?.character)) ? 'The clip starts from this picture' : video ? 'They will be in the clip' : 'Drawn from these'}</span>
          {draft.character && (
            <Button type="button" variant="ghost" size="icon-xs" onClick={() => setDraft({ ...draft, character: undefined })} aria-label="Not a character">
              <X />
            </Button>
          )}
        </div>
      )}
      {ignored && <p className="px-2 pb-1 text-xs text-amber-600 dark:text-amber-400">{modelLabel(makers!.image!.model)} only draws from words, so it cannot use this picture. Choose another model, such as a Gemini image model.</p>}
      {tooMany && (
        <div className="flex flex-wrap items-center gap-2 px-2 pb-1 text-xs text-amber-600 dark:text-amber-400">
          <p className="min-w-0 flex-1 basis-60">{makers?.video ? modelLabel(makers.video.model) : 'This model'} starts a clip from one picture. Draw everyone in one picture first, then press Make video on it; or keep only one here.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setKind('image')}>
            <ImagePlus /> Draw them together
          </Button>
        </div>
      )}
      <textarea
        ref={text}
        value={draft.prompt}
        onChange={(e) => (setDraft({ ...draft, prompt: e.target.value }), setCaret(e.target.selectionStart))}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onPaste={(e) => e.clipboardData.files.length > 0 && onAdd && (e.preventDefault(), add([...e.clipboardData.files]))}
        onKeyDown={(e) => {
          if (mentions.onKeyDown(e)) return;
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            go();
          }
        }}
        maxLength={4000}
        aria-label="Description"
        placeholder={agent ? 'Tell the agent what you want, in any language…' : draft.character ? 'Describe the character: age, hair, clothes, style…' : draft.edit ? 'What should change?' : video ? 'Describe what happens in the clip…' : 'A fox in the snow at dusk, storybook style…'}
        className={cn('field-sizing-content max-h-40 block w-full resize-none bg-transparent px-2 py-1.5 outline-none placeholder:text-muted-foreground', big ? 'min-h-16 text-base' : 'text-sm')}
      />
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        {!agent && <>
          {onAdd && (
            <>
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => (add([...(e.target.files ?? [])]), (e.target.value = ''))} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" className="group rounded-full hover:bg-muted dark:hover:bg-muted" aria-label="Add a picture or character" title="Add a picture or character">
                    <Plus className="size-5 transition-transform duration-200 group-data-[state=open]:rotate-45" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-60 rounded-xl p-1.5">
                  <DropdownMenuItem className="gap-3 rounded-lg px-2.5 py-2" onSelect={() => file.current?.click()}>
                    <ImagePlus /> Upload a picture
                  </DropdownMenuItem>
                  <DropdownMenuItem className="gap-3 rounded-lg px-2.5 py-2" onSelect={() => void newCharacter()}>
                    <UserRound /> New character
                  </DropdownMenuItem>
                  {characters.length > 0 && <DropdownMenuSeparator />}
                  {characters.map((c) => (
                    <DropdownMenuItem className="gap-3 rounded-lg px-2.5 py-2" key={c.id} onSelect={() => setDraft({ ...draft, prompt: `${draft.prompt}${draft.prompt && !/\s$/.test(draft.prompt) ? ' ' : ''}@${c.character} ` })}>
                      <img src={`/api/uploads/${c.attachment_id}`} alt="" className="size-6 rounded object-cover" /> @{c.character}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </>}
        {agent && <ChatModelPicker />}
        <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          {!agent && <MakeOptions options={options} setOptions={setOptions} setKind={setKind} makers={makers} one={!!draft.character} />}
          <AgentSwitch on={agent} onChange={() => onAgent([...starts.map(shortId), draft.prompt].join(' ').trimStart())} />
          <Button type="submit" size="sm" className="rounded-full" disabled={!canGo} title={agent ? 'Send to the agent (Enter)' : !maker ? 'Choose a model first' : ignored ? 'This model cannot use a picture' : tooMany ? 'A clip starts from one picture' : !draft.prompt.trim() ? 'Describe it first' : 'Make (Enter)'}>
            {busy ? <Spinner /> : <ArrowUp />} {agent ? 'Send' : 'Make'}
          </Button>
        </span>
      </div>
    </form>
  );
}
