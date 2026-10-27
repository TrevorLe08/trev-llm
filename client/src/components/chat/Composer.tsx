import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ArrowUp, Bot, BookOpenText, Cloud, Loader2, Minimize2, Paperclip, Puzzle, ShieldCheck, Square, UserRound, Wrench, X } from 'lucide-react';
import { api } from '@/api/client.ts';
import { showError, toggleOverview, toggleShareProfile, toggleTools, useStore } from '@/state/store.ts';
import { compact, send, stop } from '@/state/chat.ts';
import { selectedModel } from '@/state/models.ts';
import { conversationQuery, notebookQuery, projectQuery, skillsQuery } from '@/api/queries.ts';
import { confirmCloudSend, useDestination } from '@/state/privacy.ts';
import { onCompose } from '@/components/ui-intelligent/compose.ts';
import { addProjectFiles } from '@/state/projects.ts';
import { addSources } from '@/state/notebooks.ts';
import type { Attachment } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { chatPath } from '@/lib/paths.ts';
import { helperTasks, insertSlash, insertWord, slashAt } from '@/lib/slash';
import { CHAT_ACCEPT, FileChip, rejectReason } from '@/components/chat/FileChip.tsx';
import { projectFilesOnly } from '@/components/projects/NewProjectDialog.tsx';
import { sourceFilesOnly } from '@/components/notebooks/sources.ts';
import { DROP_RING, DropOverlay, useFileDrop } from '@/components/chat/FileDrop.tsx';
import SlashMenu, { COMMANDS, HELPER_COMMAND, HELPERS_COMMAND, ranked, type Option } from '@/components/chat/SlashMenu.tsx';
import EffortPicker from '@/components/chat/EffortPicker.tsx';


// `projectId` / `notebookId`: a new chat started here is created in that project or notebook.
export default function Composer({ conversationId, projectId, notebookId, placeholder }: { conversationId?: string; projectId?: string; notebookId?: string; placeholder?: string }) {
  const toolsEnabled = useStore((s) => s.toolsEnabled);
  const overview = useStore((s) => s.overview);
  const shareProfile = useStore((s) => s.shareProfile);
  const shareWithCloud = useStore((s) => s.shareWithCloud);
  const chat = useQuery({ ...conversationQuery(conversationId ?? ''), enabled: !!conversationId }).data?.conversation;
  const inProject = projectId ?? chat?.project_id ?? undefined; // files dropped here go to this project, not into a message
  const inNotebook = notebookId ?? chat?.notebook_id ?? undefined; // …or become this notebook's sources
  const { provider, cloud, blocked } = useDestination(inProject);
  const prepared = useQuery({ ...notebookQuery(inNotebook ?? ''), enabled: !!inNotebook }).data?.sources.some((s) => s.selected && s.summary?.status === 'done' && !s.summary.stale);
  const helpers = useQuery({ ...projectQuery(inProject ?? ''), enabled: !!inProject }).data?.helpers ?? []; // /helper only exists in a project
  const navigate = useNavigate();
  const streaming = useStore((s) => !!s.streaming);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [pending, setPending] = useState<string[]>([]); // names still uploading
  const [adding, setAdding] = useState(''); // progress of files going to the project
  const fileInput = useRef<HTMLInputElement>(null);
  const uploading = pending.length > 0;
  const area = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(false); // the slash menu opens under the box when the box sits too high for it above

  // Slash menu: a "/word" being typed anywhere (start of the text or after a space) lists skills; at the very start
  // it also lists commands. The server inlines each named skill's SKILL.md; commands run here. After "/helper " the
  // project's helpers are listed instead.
  const { data: skills = null, refetch: refetchSkills } = useQuery(skillsQuery);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false); // Esc pressed
  const at = slashAt(text, caret);
  const slash = at?.query;
  const helperArg = helpers.length && !/\S/.test(text[caret] ?? ' ') ? /^\s*\/helper\s+(\S*)$/i.exec(text.slice(0, caret)) : null;
  const helperOptions: Option[] = helperArg
    ? ranked(
        [
          ...helpers.map((h) => ({ kind: 'helper' as const, name: h.name, description: h.when || h.model, providerId: h.providerId, model: h.model })),
          { kind: 'helper' as const, name: 'all', description: 'Every helper once (all*2: each twice)' },
        ],
        helperArg[1].toLowerCase(),
      )
    : [];
  const menuOpen = (!!at || helperOptions.length > 0) && !dismissed;
  const q = slash?.toLowerCase() ?? '';
  const commands = menuOpen && at?.start === 0 ? ranked(helpers.length ? [...COMMANDS, HELPER_COMMAND, HELPERS_COMMAND] : COMMANDS, q) : [];
  const skillMatches = menuOpen && at ? ranked((skills ?? []).filter((s) => s.enabled), q) : [];
  const options: Option[] = helperOptions.length ? helperOptions : [...commands.map((c) => ({ ...c, kind: 'command' as const })), ...skillMatches.map((s) => ({ ...s, kind: 'skill' as const }))];
  // "/helper reader …", "/helper reader*2,writer …" or "/helper all …" typed in full: the helpers it runs, one per task
  const running = helperTasks(/^\s*\/helper\s+(\S+)(?:\s|$)/i.exec(text)?.[1].toLowerCase() ?? '', helpers.map((h) => h.name));
  const allowed = helpers.length ? Number(/^\s*\/helpers\s+(\d{1,2})(?:\s|$)/i.exec(text)?.[1]) || 0 : 0; // "/helpers 6 …": the AI may start up to 6 helper tasks
  // Same rule as the server's expandSkillCommand: "/name" of an enabled skill as a word of its own.
  const named = new Set([...text.matchAll(/(?<=^|\s)\/(\S+)/g)].map((m) => m[1]));
  const picked = skills?.filter((s) => s.enabled && named.has(s.name)) ?? [];
  const command = COMMANDS.find((c) => new RegExp(`^/${c.name}(\\s|$)`).test(text.trimStart()));
  useEffect(() => {
    if (menuOpen) void refetchSkills(); // pick up skills added in another tab
  }, [menuOpen, refetchSkills]);
  useEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (menuOpen && r) setBelow(r.top < 300 && innerHeight - r.bottom > r.top); // 300: the menu's height plus a margin
  }, [menuOpen]);
  // A button in a reply's interface (ui-intelligent) hands its prompt over to be read and sent from here.
  useEffect(
    () =>
      onCompose((t) => {
        setText(t);
        requestAnimationFrame(() => {
          area.current?.focus();
          area.current?.setSelectionRange(t.length, t.length);
        });
      }),
    [],
  );
  // Typing after Esc brings the menu back; Esc only hides it for the current text.
  useEffect(() => {
    setActive(0);
    setDismissed(false);
  }, [slash, helperArg?.[1]]);
  const pick = (o: Option) => {
    // a helper's name replaces the word after "/helper "; anything else replaces the "/word" being typed
    const r = o.kind === 'helper' && helperArg ? insertWord(text, caret - helperArg[1].length, helperArg[1].length, o.name) : at && insertSlash(text, at, o.name);
    if (!r) return;
    setText(r.text);
    setCaret(r.caret);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(r.caret, r.caret);
    });
  };

  const upload = async (list: FileList | File[]) => {
    const all = [...list];
    if (!all.length) return;
    if (inProject) return addToProject(inProject, all);
    if (inNotebook) return addToNotebook(inNotebook, all);
    const rejected = all.map((f) => rejectReason(f, true)).filter((r): r is string => !!r);
    rejected.forEach(showError);
    let arr = all.filter((f) => !rejectReason(f, true));
    // llama.cpp and 9router report vision support; when a provider doesn't (undefined), allow.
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

  // A project's chats share its files, so a file given to one of them goes to the project.
  const addToProject = async (id: string, list: File[]) => {
    const ok = projectFilesOnly(list);
    if (!ok.length) return;
    setAdding(`Adding 0/${ok.length} to the project…`);
    const n = await addProjectFiles(id, ok, (done) => setAdding(`Adding ${done}/${ok.length} to the project…`));
    setAdding('');
    if (n) toast.success(`Added ${n} file${n > 1 ? 's' : ''} to the project`);
  };

  // A notebook's chats read its sources, so a document given to one of them becomes a source.
  const addToNotebook = async (id: string, list: File[]) => {
    const ok = sourceFilesOnly(list);
    if (!ok.length) return;
    setAdding(`Adding 0/${ok.length} sources…`);
    const n = await addSources(id, ok, (done) => setAdding(`Adding ${done}/${ok.length} sources…`));
    setAdding('');
    if (n) toast.success(`Added ${n} source${n > 1 ? 's' : ''} to the notebook`);
  };

  const { dragging, dropProps } = useFileDrop((list) => void upload(list), !!inProject);

  const submit = async () => {
    if (streaming || uploading || (!text.trim() && !files.length)) return;
    if (!useStore.getState().model) return showError('No model selected');
    if (blocked) return showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`);
    if (command) {
      if (!conversationId) return showError('Nothing to compact yet: start a chat first.');
      void compact(conversationId, text.trimStart().slice(command.name.length + 1).trim());
      setText('');
      return;
    }
    // a project's files go along once its first chat starts; attached files every time they are new
    if (!(await confirmCloudSend(provider, files.length, conversationId ? undefined : projectId, conversationId ? undefined : notebookId))) return;
    void send(conversationId, text, files.map((f) => f.id), (id) => navigate(chatPath(id, projectId, notebookId)), projectId, notebookId);
    setText('');
    setFiles([]);
  };

  return (
    <div className="px-4 pb-4">
      <div
        ref={box}
        className={cn(
          'relative mx-auto max-w-5xl rounded-2xl border bg-card shadow-sm transition-[color,box-shadow,border-color] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30 dark:bg-input/20',
          dragging && `${DROP_RING} focus-within:border-primary`,
        )}
        {...dropProps}
      >
        {menuOpen && <SlashMenu options={options} active={active} skills={skills} below={below} onHover={setActive} onPick={pick} />}
        {dragging && <DropOverlay label={inProject ? 'Drop files or folders to add them to the project' : inNotebook ? 'Drop documents to add them as sources' : 'Drop files here to attach'} className="rounded-2xl" />}
        {adding && (
          <div className="flex items-center gap-1.5 px-3 pt-3 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {adding}
          </div>
        )}
        {(command || running || allowed > 0 || picked.length > 0) && (
          <div className="flex flex-wrap gap-1.5 px-3 pt-3">
            {command && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary" title={command.description}>
                <Minimize2 className="size-3.5" /> Compact this chat
              </span>
            )}
            {running && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary" title={helpers.find((h) => h.name === running[0])?.when || helpers.find((h) => h.name === running[0])?.model}>
                <Bot className="size-3.5" /> {running.length > 1 ? `The AI splits this into ${running.length} helper tasks: ${[...new Set(running)].join(', ')}` : `Run helper ${running[0]} yourself`}
              </span>
            )}
            {allowed > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary" title="Without this the AI starts at most 3 helper tasks on its own">
                <Bot className="size-3.5" /> The AI may use up to {Math.min(allowed, 20)} helper tasks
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
          placeholder={placeholder ?? 'Message… (Enter to send, Shift+Enter for a new line, / for commands and skills, drop files here)'}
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
              void submit();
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
          {!inProject && !inNotebook && (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => fileInput.current?.click()}
                disabled={uploading}
                aria-label="Attach files"
                title="Attach images or documents: PDF, Word, Excel, PowerPoint, text, Markdown, CSV (up to 20 MB). Code and folders go in a project."
              >
                {uploading ? <Loader2 className="animate-spin" /> : <Paperclip />}
              </Button>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                accept={CHAT_ACCEPT}
                onChange={(e) => {
                  if (e.target.files) void upload(e.target.files);
                  e.target.value = '';
                }}
              />
            </>
          )}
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
          {inNotebook && (
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleOverview}
              aria-pressed={overview}
              title={`Answer from the prepared summaries of whole sources (for questions about the whole book); off: from the passages that match the question. Click to turn ${overview ? 'off' : 'on'}.${prepared ? '' : ' None of the selected sources has summaries yet: prepare them on the sources panel.'}`}
              className={cn('h-8 gap-1.5 px-2 text-xs', overview ? 'text-primary' : 'text-muted-foreground')}
            >
              <BookOpenText /> Overview {overview ? 'on' : 'off'}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleShareProfile}
            aria-pressed={shareProfile}
            title={
              !shareProfile ? 'The AI does not know who you are. Click to send your name + bio.'
              : cloud && !shareWithCloud ? `Local models get your profile name + bio; ${provider?.name} (cloud) does not (Settings → Privacy). Click to turn off.`
              : 'The AI gets your profile name + bio (Settings → Profile). Click to turn off.'
            }
            className={cn('h-8 gap-1.5 px-2 text-xs', shareProfile ? 'text-primary' : 'text-muted-foreground')}
          >
            <UserRound /> Profile {shareProfile ? 'on' : 'off'}
          </Button>
          <EffortPicker />
          <span className="flex-1" />
          {streaming ? (
            <Button variant="destructive" size="icon-sm" className="rounded-full" onClick={stop} aria-label="Stop" title="Stop">
              <Square className="fill-current" />
            </Button>
          ) : (
            <Button size="icon-sm" className="rounded-full" onClick={() => void submit()} disabled={uploading || (!text.trim() && !files.length)} aria-label="Send">
              <ArrowUp />
            </Button>
          )}
        </div>
      </div>
      {provider && (
        <p
          className={cn(
            'mx-auto mt-1.5 flex max-w-5xl items-center gap-1.5 px-2 text-xs',
            blocked ? 'text-destructive' : cloud ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground',
          )}
        >
          {cloud ? <Cloud className="size-3.5 shrink-0" /> : <ShieldCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-500" />}
          {blocked
            ? `${blocked}: ${provider.name} is a cloud provider, pick a local one`
            : cloud
              ? `Cloud · messages and files are sent to ${provider.name}`
              : `Local · stays on this computer (${provider.name})`}
        </p>
      )}
    </div>
  );
}
