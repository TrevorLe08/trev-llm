import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { ArrowUp, Brain, Check, Loader2, Minimize2, Paperclip, Puzzle, Square, Upload, UserRound, Wrench, X } from 'lucide-react';
import { api } from '../api.ts';
import { AUTO, compact, selectedModel, send, setEffort, showError, stop, toggleShareProfile, toggleTools, useSelectedModel, useStore } from '../store.ts';
import { skillsQuery } from '../queries.ts';
import type { Attachment, Effort } from '../types.ts';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { insertSlash, slashAt } from '@/lib/slash';
import { ACCEPT, FileChip, rejectReason } from './FileChip.tsx';

// Built-in slash commands; only offered at the start of the message.
const COMMANDS = [{ name: 'compact', description: 'Summarize the chat so far to free up context (add instructions after it)' }];
type Option = { kind: 'command' | 'skill'; name: string; description: string; dir?: string };

const hasFiles = (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes('Files');

const EFFORT_LABEL: Record<Effort, string> = { none: 'Off', low: 'Low', medium: 'Medium', high: 'High' };

export default function Composer({ conversationId }: { conversationId?: string }) {
  const toolsEnabled = useStore((s) => s.toolsEnabled);
  const shareProfile = useStore((s) => s.shareProfile);
  const isAuto = useStore((s) => s.model === AUTO);
  const own = useSelectedModel()?.reasoning;
  // Off is offered for every thinking model (the server uses the lowest level where thinking can't stop); Auto gets all.
  const efforts: Effort[] | undefined = isAuto ? ['none', 'low', 'medium', 'high'] : own?.length ? ['none', ...own.filter((e) => e !== 'none')] : undefined;
  const chosen = useStore((s) => s.effort);
  const effort = chosen && efforts?.includes(chosen) ? chosen : '';
  const navigate = useNavigate();
  const streaming = useStore((s) => !!s.streaming);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [pending, setPending] = useState<string[]>([]); // names still uploading
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0); // dragenter/leave also fire for children; count to know when we really left
  const fileInput = useRef<HTMLInputElement>(null);
  const uploading = pending.length > 0;
  const area = useRef<HTMLTextAreaElement>(null);

  // Slash menu: a "/word" being typed anywhere (start of the text or after a space) lists skills; at the very start
  // it also lists commands. The server inlines each named skill's SKILL.md; commands run here.
  const { data: skills = null, refetch: refetchSkills } = useQuery(skillsQuery);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false); // Esc pressed
  const at = slashAt(text, caret);
  const slash = at?.query;
  const menuOpen = !!at && !dismissed;
  const q = slash?.toLowerCase() ?? '';
  const ranked = <T extends { name: string }>(list: T[]) =>
    list.filter((s) => s.name.toLowerCase().includes(q)).sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)));
  const commands = menuOpen && at.start === 0 ? ranked(COMMANDS) : [];
  const skillMatches = menuOpen ? ranked((skills ?? []).filter((s) => s.enabled)) : [];
  const options: Option[] = [...commands.map((c) => ({ ...c, kind: 'command' as const })), ...skillMatches.map((s) => ({ ...s, kind: 'skill' as const }))];
  // Same rule as the server's expandSkillCommand: "/name" of an enabled skill as a word of its own.
  const named = new Set([...text.matchAll(/(?<=^|\s)\/(\S+)/g)].map((m) => m[1]));
  const picked = skills?.filter((s) => s.enabled && named.has(s.name)) ?? [];
  const command = COMMANDS.find((c) => new RegExp(`^/${c.name}(\\s|$)`).test(text.trimStart()));
  useEffect(() => {
    if (menuOpen) void refetchSkills(); // pick up skills added in another tab
  }, [menuOpen, refetchSkills]);
  // Typing after Esc brings the menu back; Esc only hides it for the current text.
  useEffect(() => {
    setActive(0);
    setDismissed(false);
  }, [slash]);
  const pick = (o: Option) => {
    if (!at) return;
    const r = insertSlash(text, at, o.name);
    setText(r.text);
    setCaret(r.caret);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(r.caret, r.caret);
    });
  };

  // A file dropped outside the box would make the browser open it and leave the chat.
  useEffect(() => {
    const block = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => {
      window.removeEventListener('dragover', block);
      window.removeEventListener('drop', block);
    };
  }, []);

  const upload = async (list: FileList | File[]) => {
    const all = [...list];
    if (!all.length) return;
    const rejected = all.map(rejectReason).filter((r): r is string => !!r);
    rejected.forEach(showError);
    let arr = all.filter((f) => !rejectReason(f));
    // LM Studio and 9router report vision support; when a provider doesn't (undefined), allow.
    if (arr.some((f) => f.type.startsWith('image/')) && selectedModel()?.vision === false) {
      showError('The selected model does not support images (not a vision model).');
      arr = arr.filter((f) => !f.type.startsWith('image/'));
    }
    // One request per file so a file the server can't read doesn't sink the others.
    await Promise.all(
      arr.map(async (f) => {
        setPending((p) => [...p, f.name]);
        const form = new FormData();
        form.append('files', f);
        try {
          const added = await api<Attachment[]>('/uploads', 'POST', form);
          setFiles((prev) => [...prev, ...added]);
        } catch (e) {
          showError((e as Error).message);
        } finally {
          setPending((p) => p.toSpliced(p.indexOf(f.name), 1));
        }
      }),
    );
  };

  const submit = () => {
    if (streaming || uploading || (!text.trim() && !files.length)) return;
    if (!useStore.getState().model) return showError('No model selected');
    if (command) {
      if (!conversationId) return showError('Nothing to compact yet: start a chat first.');
      void compact(conversationId, text.trimStart().slice(command.name.length + 1).trim());
      setText('');
      return;
    }
    void send(conversationId, text, files.map((f) => f.id), (id) => navigate(`/chat/${id}`));
    setText('');
    setFiles([]);
  };

  return (
    <div className="px-4 pb-4">
      <div
        className={cn(
          'relative mx-auto max-w-5xl rounded-2xl border bg-card shadow-sm transition-[color,box-shadow,border-color] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30 dark:bg-input/20',
          dragging && 'border-dashed border-primary ring-[3px] ring-primary/30 focus-within:border-primary',
        )}
        onDragEnter={(e) => {
          if (!hasFiles(e)) return;
          depth.current++;
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!hasFiles(e)) return;
          if (--depth.current <= 0) {
            depth.current = 0;
            setDragging(false);
          }
        }}
        onDragOver={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          depth.current = 0;
          setDragging(false);
          void upload(e.dataTransfer.files);
        }}
      >
        {menuOpen && (
          <div
            id="skill-menu"
            role="listbox"
            aria-label="Commands and skills"
            className="absolute right-0 bottom-full left-0 z-20 mb-2 max-h-72 overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
          >
            {options.map((o, i) => (
              <div key={`${o.kind}-${o.dir ?? o.name}`}>
                {(i === 0 || options[i - 1].kind !== o.kind) && (
                  <div className="px-2 py-1 text-xs font-medium text-muted-foreground">{o.kind === 'command' ? 'Commands' : 'Skills'}</div>
                )}
                <button
                  id={`slash-opt-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()} // keep focus in the textarea
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(o)}
                  className={cn('flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left', i === active && 'bg-accent text-accent-foreground')}
                >
                  {o.kind === 'command' ? <Minimize2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : <Puzzle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">/{o.name}</span>
                    {o.description && <span className="block truncate text-xs text-muted-foreground">{o.description}</span>}
                  </span>
                </button>
              </div>
            ))}
            {skills && !options.length && (
              <div className="px-2 py-2 text-sm text-muted-foreground">
                {skills.some((s) => s.enabled) ? 'No matching skills.' : 'No skills are enabled.'}{' '}
                <button className="text-primary underline-offset-4 hover:underline" onMouseDown={(e) => e.preventDefault()} onClick={() => navigate('/skills')}>
                  Manage skills
                </button>
              </div>
            )}
            {!skills && <Loader2 className="m-2 size-4 animate-spin text-muted-foreground" />}
          </div>
        )}
        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-2xl bg-primary/10 text-sm font-medium text-primary backdrop-blur-[1px]">
            <Upload className="size-5" /> Drop files here to attach
          </div>
        )}
        {(command || picked.length > 0) && (
          <div className="flex flex-wrap gap-1.5 px-3 pt-3">
            {command && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary" title={command.description}>
                <Minimize2 className="size-3.5" /> Compact this chat
              </span>
            )}
            {picked.map((s) => (
              <span key={s.dir} className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary" title={s.description}>
                <Puzzle className="size-3.5" /> Using skill {s.name}
              </span>
            ))}
          </div>
        )}
        {(files.length > 0 || uploading) && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {files.map((f) => (
              <FileChip key={f.id} name={f.name} thumb={f.mime.startsWith('image/') ? `/api/uploads/${f.id}` : undefined}>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="absolute top-1 right-1 size-5"
                  onClick={() => setFiles(files.filter((x) => x.id !== f.id))}
                  aria-label={`Remove ${f.name}`}
                >
                  <X />
                </Button>
              </FileChip>
            ))}
            {pending.map((n, i) => (
              <FileChip key={`${n}-${i}`} name={n} busy />
            ))}
          </div>
        )}
        <textarea
          ref={area}
          rows={1}
          aria-controls={menuOpen ? 'skill-menu' : undefined}
          aria-activedescendant={menuOpen && options.length ? `slash-opt-${active}` : undefined}
          value={text}
          placeholder="Message… (Enter to send, Shift+Enter for a new line, / for commands and skills, drop files here)"
          aria-label="Message"
          className="field-sizing-content block max-h-60 min-h-12 w-full resize-none bg-transparent px-4 py-3 text-sm outline-none placeholder:text-muted-foreground"
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => {
            if (menuOpen && e.key === 'Escape') {
              e.preventDefault();
              return setDismissed(true);
            }
            if (menuOpen && options.length) {
              const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
              if (step) {
                e.preventDefault();
                return setActive((a) => (a + step + options.length) % options.length);
              }
              // Enter on a name already typed in full sends the message; Tab always completes
              if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && options[active].name !== slash)) {
                e.preventDefault();
                return pick(options[active]);
              }
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              void upload(e.clipboardData.files);
            }
          }}
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => fileInput.current?.click()}
            disabled={uploading}
            aria-label="Attach files"
            title="Attach images, PDFs, text / code files (up to 20 MB)"
          >
            {uploading ? <Loader2 className="animate-spin" /> : <Paperclip />}
          </Button>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            accept={ACCEPT}
            onChange={(e) => {
              if (e.target.files) void upload(e.target.files);
              e.target.value = '';
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleTools}
            aria-pressed={toolsEnabled}
            title={toolsEnabled ? 'The AI can use MCP + skills (each tool call asks you first). Click to turn off.' : 'The AI uses no tools. Click to turn on MCP + skills.'}
            className={cn('h-8 gap-1.5 px-2 text-xs', toolsEnabled ? 'text-primary' : 'text-muted-foreground')}
          >
            <Wrench /> Tools {toolsEnabled ? 'on' : 'off'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleShareProfile}
            aria-pressed={shareProfile}
            title={shareProfile ? 'The AI gets your profile name + bio (Settings → Profile). Click to turn off.' : 'The AI does not know who you are. Click to send your name + bio.'}
            className={cn('h-8 gap-1.5 px-2 text-xs', shareProfile ? 'text-primary' : 'text-muted-foreground')}
          >
            <UserRound /> Profile {shareProfile ? 'on' : 'off'}
          </Button>
          {!!efforts?.length && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" title="How much the model thinks before answering" className={cn('h-8 gap-1.5 px-2 text-xs', effort && effort !== 'none' ? 'text-primary' : 'text-muted-foreground')}>
                  <Brain /> Thinking: {effort ? EFFORT_LABEL[effort] : 'Default'}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {(['', ...efforts] as const).map((e) => (
                  <DropdownMenuItem
                    key={e}
                    onSelect={() => setEffort(e)}
                    title={
                      isAuto ? 'Applied to the model Auto picks, if it supports it'
                      : e === 'none' && !own?.includes('none') ? "This model can't stop thinking fully: uses its lowest level"
                      : undefined
                    }
                  >
                    <Check className={cn(e !== effort && 'invisible')} /> {e ? EFFORT_LABEL[e] : "Default (model's settings)"}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <span className="flex-1" />
          {streaming ? (
            <Button variant="destructive" size="icon-sm" className="rounded-full" onClick={stop} aria-label="Stop" title="Stop">
              <Square className="fill-current" />
            </Button>
          ) : (
            <Button size="icon-sm" className="rounded-full" onClick={submit} disabled={uploading || (!text.trim() && !files.length)} aria-label="Send">
              <ArrowUp />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
