import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ArrowUp, BookOpenText, BookmarkPlus, Cat, Cloud, FileText, Paperclip, Plus, Puzzle, SearchCheck, ShieldCheck, Square, UserRound, Wrench, X, type LucideIcon } from 'lucide-react';
import { api } from '@/api/client.ts';
import { dropTaskTemplate, MAX_QUEUED, saveTaskTemplate, showError, toggleOverview, toggleSearchFirst, toggleShareProfile, toggleShowPet, toggleTools, useStore } from '@/state/store.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import { compact, queueMessage, say, send, setConversationApproval, stop } from '@/state/chat.ts';
import QueuedMessages from '@/components/chat/QueuedMessages.tsx';
import { selectedModel } from '@/state/models.ts';
import { conversationQuery, notebookQuery, projectQuery, skillsQuery } from '@/api/queries.ts';
import { confirmCloudSend, confirmLargePaidPrompt, confirmSecretSend, useDestination } from '@/state/privacy.ts';
import { estTokens } from '@/lib/tokens.ts';
import { onCompose, onReply, takeCompose, takeReply } from '@/components/ui-intelligent/compose.ts';
import { addProjectFiles } from '@/state/projects.ts';
import { addSources } from '@/state/notebooks.ts';
import type { AgentOptions, Attachment, OcrStatus } from '@/types.ts';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { chatPath } from '@/lib/paths.ts';
import { findCommand, slashAt, takeSlash } from '@/lib/slash';
import { parseApproval } from '@/lib/approval.ts';
import ApprovalPicker from '@/components/chat/ApprovalPicker.tsx';
import { CHAT_ACCEPT, FileChip, rejectReason } from '@/components/chat/FileChip.tsx';
import { projectFilesOnly } from '@/components/projects/NewProjectDialog.tsx';
import { sourceFilesOnly } from '@/components/notebooks/sources.ts';
import { DROP_RING, DropOverlay, useFileDrop } from '@/components/chat/FileDrop.tsx';
import SlashMenu, { commandIcon, commandsFor, ranked, type Option } from '@/components/chat/SlashMenu.tsx';
import { skillAllowedIn } from '@/components/skills/ToolPermissions.tsx';
import ModelPicker from '@/components/chat/ModelPicker.tsx';
import ChatStrip from '@/components/chat/ChatStrip.tsx';
import EffortPicker from '@/components/chat/EffortPicker.tsx';
import { addPictures, boardQuery, shortId } from '@/components/generation/boards.ts';
import { NamedPictures, useMentions } from '@/components/generation/Mentions.tsx';
import AskCard from '@/components/chat/AskCard.tsx';
import { ComposerPet } from '@/components/mascot/Mascot.tsx';

// A chip above the text: a picked skill or command, in the accent colour.
const CHIP = 'inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary';

// `projectId` / `notebookId`: a new chat started here is created in that project or notebook; `agentDir`: as an agent
// run working in that folder (with `agent`: its approval mode and limits; a project or notebook then is what it may read).
// `strip`: what the page adds to the strip over the box (an agent run's folder and buttons), after the provider.
// `boardId`: with the agent of that generation; a picture given to it goes on the board.
export default function Composer({ conversationId, projectId, notebookId, boardId, agentDir, agentProjectId, agent, onApprovalChange, placeholder, strip }: { conversationId?: string; projectId?: string; notebookId?: string; boardId?: string; agentDir?: string; agentProjectId?: string; agent?: AgentOptions; onApprovalChange?: (approval: AgentOptions['approval']) => void; placeholder?: string; strip?: React.ReactNode }) {
  const toolsEnabled = useStore((s) => s.toolsEnabled);
  const overview = useStore((s) => s.overview);
  const searchFirst = useStore((s) => s.searchFirst);
  const shareProfile = useStore((s) => s.shareProfile);
  const shareWithCloud = useStore((s) => s.shareWithCloud);
  const showPet = useStore((s) => s.showPet);
  const convData = useQuery({ ...conversationQuery(conversationId ?? ''), enabled: !!conversationId }).data;
  const chat = convData?.conversation;
  const inProject = projectId ?? chat?.project_id ?? undefined; // files dropped here go to this project, not into a message
  const inNotebook = notebookId ?? chat?.notebook_id ?? undefined; // …or become this notebook's sources
  const inBoard = boardId ?? chat?.board_id ?? undefined;
  const boardItems = useQuery({ ...boardQuery(inBoard ?? ''), enabled: !!inBoard }).data?.items;
  // the picture or clip open beside the chat (BoardPage keeps it in the address) goes with every message, until it is closed
  const [params] = useSearchParams();
  const attached = inBoard ? boardItems?.find((i) => i.id === params.get('item') && i.status === 'done') : undefined;
  const { provider, cloud, blocked } = useDestination(inProject);
  const projectTokens = useQuery({ ...projectQuery(inProject ?? ''), enabled: !!inProject }).data?.tokens ?? 0;
  const notebookData = useQuery({ ...notebookQuery(inNotebook ?? ''), enabled: !!inNotebook }).data;
  const prepared = notebookData?.sources.some((s) => s.selected && s.summary?.status === 'done' && !s.summary.stale);
  const notebookTokens = searchFirst
    ? 0
    : Math.min(
        (notebookData?.sources ?? []).filter((s) => s.selected).reduce((n, s) => n + s.tokens, 0),
        overview ? 12_000 : 8_000,
      );
  const navigate = useNavigate();
  const streaming = useStore((s) => !!s.streaming);
  // an agent run working here takes messages without being stopped: they go in before its next step
  const runBusy = useStore((s) => chat?.agent_dir != null && !!conversationId && s.streaming?.conversationId === conversationId);
  const subWaiting = useStore((s) => chat?.agent_dir != null && !!conversationId && s.streaming?.conversationId === conversationId && s.streaming?.phase?.key === 'sub_wait');
  // the thinking effort and the approval mode of an answer stay as it started (a new chat has no id until it answers)
  const locked = useStore((s) => !!s.streaming && (!s.streaming.conversationId || s.streaming.conversationId === conversationId));
  const [text, setText] = useState('');
  const [userTyping, setUserTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const templates = useStore((s) => s.taskTemplates);
  const [quote, setQuote] = useState(''); // Reply in the chat's right-click menu: sent as a Markdown quote before the text
  const [files, setFiles] = useState<Attachment[]>([]);
  const [ocrMap, setOcrMap] = useState<Record<string, OcrStatus>>({});
  const fileBytes = useRef(new Map<string, number>());
  const [pending, setPending] = useState<string[]>([]); // names still uploading
  const [adding, setAdding] = useState(''); // progress of files going to the project
  const fileInput = useRef<HTMLInputElement>(null);
  const uploading = pending.length > 0;
  const area = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(false); // the slash menu opens under the box when the box sits too high for it above
  const [more, setMore] = useState(false); // the + menu: attach and the switches (its + turns into an X while open)

  // Slash menu: a "/word" being typed anywhere (start of the text or after whitespace) lists commands and skills.
  // The server inlines each named skill's SKILL.md; commands run here.
  const { data: skills = null, refetch: refetchSkills } = useQuery(skillsQuery);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false); // Esc pressed
  const at = slashAt(text, caret);
  const slash = at?.query;
  const menuOpen = !!at && !dismissed;
  const q = slash?.toLowerCase() ?? '';
  const isAgent = agentDir !== undefined || agentProjectId !== undefined || chat?.agent_dir != null;
  const eligibleSkills = skills ? skills.filter((s) => skillAllowedIn(s, isAgent)) : null;
  const available = commandsFor({ notebook: !!inNotebook, agent: isAgent });
  const commands = menuOpen && at ? ranked(available, q) : [];
  const skillMatches = menuOpen && at ? ranked(eligibleSkills ?? [], q) : [];
  const options: Option[] = [...commands.map((c) => ({ ...c, kind: 'command' as const })), ...skillMatches.map((s) => ({ ...s, kind: 'skill' as const, manual: s.manual }))];
  // Skills and a command picked from the menu leave the text for a chip above it; skills go out as "/name" ahead of
  // the message, a command runs with the text as its instructions.
  const [chosen, setChosen] = useState<string[]>([]);
  const [cmd, setCmd] = useState<string | null>(null);
  // Same rule as the server's expandSkillCommand: "/name" of an enabled skill as a word of its own.
  const named = new Set([...chosen, ...[...text.matchAll(/(?<=^|\s)\/(\S+)/g)].map((m) => m[1])]);
  const picked = eligibleSkills?.filter((s) => named.has(s.name)) ?? [];
  const typedMatch = !cmd ? findCommand(text, available) : null;
  const command = cmd ? available.find((c) => c.name === cmd) : typedMatch?.command;
  const CommandIcon = commandIcon(command?.name ?? '');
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
      onCompose((t, add) => {
        setText((was) => (add && was.trim() ? `${was.trimEnd()} ${t}` : t));
        requestAnimationFrame(() => {
          const el = area.current;
          el?.focus();
          el?.setSelectionRange(el.value.length, el.value.length);
        });
      }),
    [],
  );
  useEffect(
    () =>
      onReply((away) => {
        if (away) return;
        setQuote(takeReply());
        area.current?.focus();
      }),
    [],
  );
  useEffect(() => {
    const t = takeReply(); // a Reply that opened this chat
    if (t) {
      setQuote(t);
      area.current?.focus();
    }
    const d = takeCompose(); // a skill's Use now that opened this chat
    if (d) {
      setText(d);
      requestAnimationFrame(() => (area.current?.focus(), area.current?.setSelectionRange(d.length, d.length)));
    }
    return () => {
      if (typingTimer.current) clearTimeout(typingTimer.current);
    };
  }, []);
  const markTyping = () => {
    setUserTyping(true);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      setUserTyping(false);
      typingTimer.current = null;
    }, 1200);
  };
  const clearTyping = () => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = null;
    setUserTyping(false);
  };
  // Typing after Esc brings the menu back; Esc only hides it for the current text.
  useEffect(() => {
    setActive(0);
    setDismissed(false);
  }, [slash]);
  const pick = (o: Option) => {
    if (!at) return;
    // the pick becomes a chip and its "/word" leaves the text
    const r = takeSlash(text, at);
    if (o.kind === 'skill') setChosen((c) => (c.includes(o.name) ? c : [...c, o.name]));
    else setCmd(o.name);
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
    if (inBoard) return addToBoard(inBoard, all);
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
          const added = await api<Attachment[]>('/uploads?ocr=pdf', 'POST', form);
          for (const a of added) fileBytes.current.set(a.id, f.size);
          setFiles((prev) => [...prev, ...added]);
          const ocrAdded = added.filter((a) => a.ocr);
          if (ocrAdded.length) {
            setOcrMap((prev) => {
              const next = { ...prev };
              for (const a of ocrAdded) next[a.id] = { status: 'queued', error: null, done: 0, total: 1, low: 0 };
              return next;
            });
          }
        } catch (e) {
          showError((e as Error).message);
        } finally {
          setPending((p) => p.toSpliced(p.indexOf(f.name), 1));
        }
      }),
    );
  };

  const activeOcrIds = files.filter((f) => {
    const st = ocrMap[f.id]?.status;
    return st === 'queued' || st === 'running';
  }).map((f) => f.id);
  const anyOcrBusy = activeOcrIds.length > 0;

  useEffect(() => {
    if (!activeOcrIds.length) return;
    let stop = false;
    const poll = async () => {
      const updates = await Promise.all(
        activeOcrIds.map(async (id) => {
          try {
            const r = await api<{ ocr: OcrStatus | null; tokens: number }>(`/uploads/${id}/ocr`);
            return r.ocr ? ([id, r.ocr] as const) : null;
          } catch {
            return null;
          }
        }),
      );
      if (stop) return;
      setOcrMap((prev) => {
        const next = { ...prev };
        for (const u of updates) if (u) next[u[0]] = u[1];
        return next;
      });
    };
    void poll();
    const timer = setInterval(() => void poll(), 1500);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [activeOcrIds.join(',')]);

  // A project's chats share its files, so a file given to one of them goes to the project.
  const addToProject = async (id: string, list: File[]) => {
    const ok = projectFilesOnly(list);
    if (!ok.length) return;
    setAdding(`Adding 0/${ok.length} to the Trev…`);
    const n = await addProjectFiles(id, ok, (done) => setAdding(`Adding ${done}/${ok.length} to the Trev…`));
    setAdding('');
    if (n) toast.success(`Added ${n} file${n > 1 ? 's' : ''} to the Trev`);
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

  // A generation's agent works with what is on the board, so a picture given to it goes there first.
  const addToBoard = async (id: string, list: File[]) => {
    const ok = list.filter((f) => f.type.startsWith('image/'));
    if (ok.length < list.length) showError('Only pictures can be given to the agent');
    if (!ok.length || !(await confirmCloudSend(provider, ok.length))) return;
    setAdding(`Adding ${ok.length} picture${ok.length > 1 ? 's' : ''}…`);
    try {
      const added = await addPictures(id, ok);
      setText((t) => `${t}${t && !/\s$/.test(t) ? ' ' : ''}${added.map(shortId).join(' ')} `);
    } catch (e) {
      showError(e as Error);
    } finally {
      setAdding('');
    }
  };

  const mentions = useMentions({ text, caret, items: boardItems, pictures: true, area, onChange: (t, c) => (setText(t), setCaret(c)) });
  const { dragging, dropProps } = useFileDrop((list) => void upload(list), !!inProject);

  const skillsAhead = chosen.map((n) => `/${n} `).join('');
  // while the run works: Enter queues the message for after it, Ctrl+Enter (`now`) tells the run at once (or immediately while waiting on subagents)
  const submit = async (now = false) => {
    if (subWaiting && files.length) return showError('Wait for running background tasks to finish before sending file attachments.');
    if (runBusy && (text.trim() || chosen.length) && !files.length) {
      if (!(await confirmSecretSend(provider, text))) return;
      const body = skillsAhead + (quote ? `${quote.split('\n').map((l) => `> ${l}`).join('\n')}\n\n${text.trim()}` : text.trim());
      if (now || subWaiting) void say(body);
      else if (!queueMessage(conversationId!, body)) return showError(`${MAX_QUEUED} messages already wait for the run: send one now (→) or remove one first. Ctrl+Enter tells the agent at once.`);
      clearTyping();
      setText('');
      setQuote('');
      setChosen([]);
      return;
    }
    if (streaming || uploading || (!text.trim() && !files.length && !chosen.length && !cmd)) return;
    if (anyOcrBusy) return showError('Wait for scanned PDF OCR to finish before sending.');
    if (!useStore.getState().model) return showError('No model selected');
    if (blocked) return showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`);
    const rest = command ? (cmd ? text.trim() : (typedMatch?.rest ?? '')) : '';
    if (command?.name === 'compact') {
      if (!conversationId) return showError('Nothing to compact yet: start a chat first.');
      void compact(conversationId, rest);
      setText('');
      setCmd(null);
      return;
    }
    const bodyRest = [skillsAhead.trim(), quote ? `${quote.split('\n').map((l) => `> ${l}`).join('\n')}\n\n${rest}`.trim() : rest].filter(Boolean).join(' ').trim();
    // /tutor and /guide go out as a message of its own: the server reads it as the start of a tutoring session (chat/tutor.ts)
    const body = command ? `/${command.name}${bodyRest ? ` ${bodyRest}` : ''}` : text;
    setCmd(null);
    // a project's files go along once its first chat starts; attached files every time they are new
    if (!(await confirmCloudSend(provider, files.length, conversationId ? undefined : projectId, conversationId ? undefined : notebookId))) return;
    if (!(await confirmSecretSend(provider, text))) return;
    const about = attached && !text.includes(shortId(attached)) ? `${shortId(attached)} ` : '';
    const said = command ? body : skillsAhead + (quote ? `${quote.split('\n').map((l) => `> ${l}`).join('\n')}\n\n${about}${text}` : about + text);
    const lastPrompt = [...(convData?.messages ?? [])].reverse().find((m) => m.role === 'assistant' && m.stats?.promptTokens)?.stats?.promptTokens;
    const historyEst = lastPrompt ?? (convData?.messages ?? []).reduce((a, m) => a + estTokens(m.content), 0);
    const filesEst = files.reduce((a, f) => a + (f.mime.startsWith('image/') ? 1000 : Math.ceil((fileBytes.current.get(f.id) ?? 4000) / 4)), 0);
    const estTotal = historyEst + estTokens(said) + filesEst + (!conversationId ? projectTokens + notebookTokens : 0);
    const threshold = provider?.category === 'paid' && provider.guard && !provider.guard.unrestricted ? provider.guard.largePromptThreshold : 0;
    let confirmedLargePrompt = false;
    if (threshold > 0 && estTotal > threshold) {
      if (!(await confirmLargePaidPrompt(provider, estTotal))) return;
      confirmedLargePrompt = true;
    }
    void send(conversationId, said, files.map((f) => f.id), (id) => {
      const kept = new URLSearchParams(params); // the item and folder open beside it
      kept.set('chat', id);
      navigate(boardId ? `/generation/${boardId}?${kept}` : chatPath(id, projectId, notebookId, agentDir));
    }, projectId, notebookId, agentDir, agent, agentProjectId, confirmedLargePrompt || undefined, boardId);
    clearTyping();
    setText('');
    setQuote('');
    setFiles([]);
    setOcrMap({});
    setChosen([]);
  };
  // An answer from the card above the box (AskCard), with the checks of a message typed here; the box's own text stays.
  const answer = async (t: string) => {
    if (streaming) return;
    if (!useStore.getState().model) return showError('No model selected');
    if (blocked) return showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`);
    if (!(await confirmSecretSend(provider, t))) return;
    void send(conversationId, t, []);
  };

  // The + menu's switches: what the AI may use and know (the notebook's two only in a notebook chat)
  const notebookChat = inNotebook && chat?.agent_dir == null && agentDir === undefined && agentProjectId === undefined;
  const allSwitches: { label: string; hint: string; title: string; icon: LucideIcon; on: boolean; flip: () => void }[] = [
    {
      label: 'Tools',
      hint: notebookChat ? 'A /skill may read its files' : 'MCP and skills',
      title: notebookChat
        ? toolsEnabled ? 'A skill you call with /name may read its files. Notebook chats never use MCP or other skills.' : 'Skills called with /name only get their SKILL.md.'
        : toolsEnabled ? 'The AI can use MCP + skills (each tool call asks you first).' : 'The AI uses no tools.',
      icon: Wrench,
      on: toolsEnabled,
      flip: toggleTools,
    },
    {
      label: 'Profile',
      hint: 'Your name and bio',
      title: !shareProfile ? 'The AI does not know who you are.'
        : cloud && !shareWithCloud ? `Local models get your profile name + bio; ${provider?.name} (cloud) does not (Settings → Privacy).`
        : 'The AI gets your profile name + bio (Settings → Profile).',
      icon: UserRound,
      on: shareProfile,
      flip: toggleShareProfile,
    },
    {
      label: 'Mascot pet',
      hint: 'Banana cat on the chat bar',
      title: showPet ? 'Hide Trev the banana cat on the chat bar.' : 'Show Trev the banana cat on the chat bar.',
      icon: Cat,
      on: showPet,
      flip: toggleShowPet,
    },
    ...(inNotebook
      ? [
          {
            label: 'Overview',
            hint: 'From summaries of whole sources',
            title: `Answer from the prepared summaries of whole sources (for questions about the whole book); off: from the passages that match the question.${prepared ? '' : ' None of the selected sources has summaries yet: prepare them on the sources panel.'}`,
            icon: BookOpenText,
            on: overview,
            flip: toggleOverview,
          },
          {
            label: 'Search first',
            hint: 'The AI searches the sources',
            title: searchFirst
              ? 'No passages are sent with your message; the AI must search the sources with its tools first (fewer tokens, one more step).'
              : 'The app searches the sources and sends the best passages with your message. On: the AI searches with its tools instead (fewer tokens).',
            icon: SearchCheck,
            on: searchFirst,
            flip: toggleSearchFirst,
          },
        ]
      : []),
  ];

  const switches = inBoard ? allSwitches.filter((s) => s.label !== 'Tools') : allSwitches; // its agent always has its tools

  const approval = agent?.approval ?? parseApproval(chat?.agent_json);
  const changeApproval = (v: AgentOptions['approval']) => {
    if (onApprovalChange) onApprovalChange(v);
    else if (conversationId) void setConversationApproval(conversationId, v);
  };

  const canSend = !uploading && !!(text.trim() || files.length || chosen.length || cmd);

  return (
    <div className="relative px-4 pb-4">
      {/* over the chat's last lines, not in the column: coming and going, it pushed the chat up and back down */}
      {conversationId && (
        <div className="absolute inset-x-4 bottom-full z-20">
          <AskCard conversationId={conversationId} onAnswer={answer} />
        </div>
      )}
      {/* the strip and the box in one frame, as Antigravity's: three layers apart, the page, the frame and the box,
          tinted softly by the theme's accent while keeping background-picture blur intact */}
      <div className="relative mx-auto max-w-4xl">
        <ComposerPet conversationId={conversationId} typing={userTyping} />
        {conversationId && <QueuedMessages conversationId={conversationId} onEdit={(t) => setText((cur) => (cur.trim() ? `${cur}\n${t}` : t))} />}
        <div className="composer-frame rounded-[1.75rem] border p-1">
      <ChatStrip lockedProviderId={conversationId ? chat?.provider_id : null} projectId={inProject}>
        {strip}
      </ChatStrip>
      <div
        ref={box}
        data-dragging={dragging || undefined}
        className={cn(
          '@container composer-box relative rounded-3xl border transition-[color,box-shadow,border-color,background-color]',
          dragging && DROP_RING,
        )}
        {...dropProps}
      >
        {mentions.menu}
        {menuOpen && <SlashMenu options={options} active={active} skills={eligibleSkills} below={below} onHover={setActive} onPick={pick} />}
        {dragging && <DropOverlay label={inProject ? 'Drop files or folders to add them to the Trev' : inNotebook ? 'Drop documents to add them as sources' : inBoard ? 'Drop pictures to give them to the agent' : 'Drop files here to attach'} className="rounded-3xl" />}
        {adding && (
          <div className="flex items-center gap-1.5 px-3 pt-3 text-xs text-muted-foreground">
            <Spinner kind="busy" className="size-3.5" /> {adding}
          </div>
        )}
        {(command || picked.length > 0) && (
          <div className="flex flex-wrap gap-1.5 px-3 pt-3">
            {command && (
              <span className={CHIP} title={command.description}>
                <CommandIcon className="size-3.5" /> {command.name}
                {cmd && (
                  <button type="button" className="-mr-1 cursor-pointer rounded-full p-0.5 hover:bg-primary/15" onClick={() => setCmd(null)} aria-label={`Don't run /${command.name}`}>
                    <X className="size-3" />
                  </button>
                )}
              </span>
            )}
            {picked.map((s) => (
              <span key={s.dir} className={CHIP} title={s.description}>
                <Puzzle className="size-3.5" /> {s.name}
                {chosen.includes(s.name) && (
                  <button type="button" className="-mr-1 cursor-pointer rounded-full p-0.5 hover:bg-primary/15" onClick={() => setChosen((c) => c.filter((n) => n !== s.name))} aria-label={`Don't use the skill ${s.name}`}>
                    <X className="size-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
        {(files.length > 0 || uploading) && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {files.map((f) => {
              const st = ocrMap[f.id];
              const statusText =
                st && (st.status === 'queued' || st.status === 'running')
                  ? `Reading scan ${st.done}/${st.total}`
                  : st?.status === 'error'
                    ? 'OCR failed'
                    : undefined;
              const warnText =
                st?.status === 'error'
                  ? st.error ?? 'Could not read scan'
                  : st?.status === 'done' && st.low > 0
                    ? `${st.low} ${st.low === 1 ? 'page was' : 'pages were'} read poorly`
                    : undefined;
              return (
                <FileChip key={f.id} name={f.name} thumb={f.mime.startsWith('image/') ? `/api/uploads/${f.id}` : undefined} status={statusText} warn={warnText}>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="absolute top-1 right-1 size-5"
                    onClick={() => {
                      setFiles(files.filter((x) => x.id !== f.id));
                      setOcrMap((prev) => {
                        if (!(f.id in prev)) return prev;
                        const next = { ...prev };
                        delete next[f.id];
                        return next;
                      });
                    }}
                    aria-label={`Remove ${f.name}`}
                  >
                    <X />
                  </Button>
                </FileChip>
              );
            })}
            {pending.map((n, i) => (
              <FileChip key={`${n}-${i}`} name={n} busy />
            ))}
          </div>
        )}
        {quote && (
          <div className="flex items-start gap-2 px-4 pt-3">
            <p className="line-clamp-2 min-w-0 flex-1 border-l-2 border-muted-foreground/40 pl-2.5 text-sm whitespace-pre-line text-muted-foreground">{quote}</p>
            <Button variant="ghost" size="icon-xs" className="shrink-0" onClick={() => setQuote('')} aria-label="Remove the quote" title="Remove the quote">
              <X />
            </Button>
          </div>
        )}
        {boardItems && (
          <NamedPictures
            text={attached ? `${shortId(attached)} ${text}` : text}
            items={boardItems}
            open={attached?.id}
            onRemove={(w) => setText((t) => t.replaceAll(w, '').replace(/ {2,}/g, ' ').trimStart())}
            className="px-3 pt-3"
          />
        )}
        <textarea
          ref={area}
          rows={1}
          aria-controls={menuOpen ? 'skill-menu' : undefined}
          aria-activedescendant={menuOpen && options.length ? `slash-opt-${active}` : undefined}
          value={text}
          placeholder={runBusy && !subWaiting ? 'Enter: queue it for after the run · Ctrl+Enter: tell the agent now…' : quote ? 'Reply…' : (placeholder ?? (inBoard ? 'What do you want to see?  @ a character, # a picture' : 'Message…  / for commands and skills'))}
          aria-label="Message"
          title="Enter to send, Shift+Enter for a new line, / for commands and skills; drop or paste files"
          className="field-sizing-content block max-h-60 min-h-12 w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[0.9375rem] outline-none placeholder:text-muted-foreground/80"
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            markTyping();
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => {
            if (mentions.onKeyDown(e)) return;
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
            // Backspace at the very start takes off the last chip
            if (e.key === 'Backspace' && (chosen.length || cmd) && e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0) {
              e.preventDefault();
              return chosen.length ? setChosen((c) => c.slice(0, -1)) : setCmd(null);
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit(e.ctrlKey || e.metaKey);
            }
          }}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              void upload(e.clipboardData.files);
            }
          }}
        />
        {/* under the text, as Antigravity's: the + menu and the model on the left, the effort and Send on the right */}
        <div className="flex min-w-0 items-center gap-1 px-2 pb-2">
          <DropdownMenu open={more} onOpenChange={setMore} modal={false}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="shrink-0 rounded-full hover:bg-muted dark:hover:bg-muted" aria-label={more ? 'Close the menu' : 'Attach files and switches'} title="Attach files, tools, profile…">
                {uploading ? <Spinner kind="busy" /> : <Plus className={cn('size-5 transition-transform duration-200', more && 'rotate-45')} />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-72 rounded-xl p-1.5">
              {!inProject && !inNotebook && (
                <>
                  <DropdownMenuItem disabled={uploading} onSelect={() => fileInput.current?.click()} className="gap-3 rounded-lg px-2.5 py-2" title={inBoard ? 'They go on the board, and the agent is told about them' : 'Images or documents: PDF, Word, Excel, PowerPoint, text, Markdown, CSV (up to 20 MB). Code and folders go in a Trev.'}>
                    <Paperclip /> {inBoard ? 'Add pictures' : 'Attach files'}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              {switches.map((w) => (
                <DropdownMenuItem
                  key={w.label}
                  role="menuitemcheckbox"
                  aria-checked={w.on}
                  aria-label={w.label}
                  title={w.title}
                  // a switch flips and the menu stays, to flip another
                  onSelect={(e) => (e.preventDefault(), w.flip())}
                  className="gap-3 rounded-lg px-2.5 py-2"
                >
                  <w.icon className={w.on ? 'text-primary' : undefined} />
                  <span className="min-w-0 flex-1">
                    <span className="block">{w.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{w.hint}</span>
                  </span>
                  <Switch checked={w.on} tabIndex={-1} aria-hidden className="pointer-events-none" />
                </DropdownMenuItem>
              ))}
              {isAgent && (
                <>
                  <DropdownMenuSeparator />
                  {templates.map((t) => (
                    <DropdownMenuItem key={t.name} onSelect={() => setText(t.text)} className="group gap-3 rounded-lg px-2.5 py-2" title={t.text.slice(0, 300)}>
                      <FileText />
                      <span className="min-w-0 flex-1 truncate">{t.name}</span>
                      <button
                        type="button"
                        className="rounded p-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus:opacity-100 hover:text-destructive"
                        onClick={(e) => (e.stopPropagation(), e.preventDefault(), dropTaskTemplate(t.name))}
                        aria-label={`Delete the template ${t.name}`}
                        title="Delete this template"
                      >
                        <X className="size-3.5" />
                      </button>
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuItem
                    disabled={!text.trim()}
                    onSelect={() =>
                      void ask({ title: 'Save this task as a template', description: 'It shows in this menu in every agent run; picking it puts the text in the chat box.', input: text.trim().split('\n')[0].slice(0, 40), confirm: 'Save' }).then(
                        (name) => name?.trim() && saveTaskTemplate(name.trim(), text),
                      )
                    }
                    className="gap-3 rounded-lg px-2.5 py-2"
                    title={text.trim() ? 'Keep what is in the chat box, to give it again later' : 'Write the task in the chat box first'}
                  >
                    <BookmarkPlus /> Save as a task template
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            accept={inBoard ? 'image/png,image/jpeg,image/webp' : CHAT_ACCEPT}
            onChange={(e) => {
              if (e.target.files) void upload(e.target.files);
              e.target.value = '';
            }}
          />
          <ModelPicker />
          <span className="min-w-0 flex-1" />
          {isAgent && <ApprovalPicker value={approval} onChange={changeApproval} locked={locked} />}
          <EffortPicker agent={isAgent} board={!!inBoard} locked={locked} />
          {streaming && !subWaiting ? (
            <>
              {runBusy && text.trim() && (
                <Button size="icon" className="shrink-0 rounded-full shadow-sm shadow-primary/30" onClick={() => void submit()} aria-label="Queue it for after the run" title="Queue it for after the run (Enter) · Ctrl+Enter tells the agent now">
                  <ArrowUp />
                </Button>
              )}
              <Button variant="destructive" size="icon" className="shrink-0 rounded-full" onClick={stop} aria-label="Stop" title="Stop">
                <Square className="fill-current" />
              </Button>
            </>
          ) : (
            <Button
              variant={canSend ? 'default' : 'secondary'}
              size="icon"
              className={cn('shrink-0 rounded-full transition-all', canSend && 'shadow-sm shadow-primary/30')}
              onClick={() => void submit()}
              disabled={!canSend}
              aria-label="Send"
            >
              <ArrowUp />
            </Button>
          )}
        </div>
      </div>
      </div>
      </div>
      {provider && (
        <p
          className={cn(
            'mx-auto mt-2 flex min-w-0 max-w-4xl items-center gap-1.5 px-3 text-xs',
            blocked ? 'text-destructive' : cloud ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400',
          )}
        >
          {cloud ? <Cloud className="size-3.5 shrink-0" /> : <ShieldCheck className="size-3.5 shrink-0" />}
          <span className="truncate">
            {blocked
              ? `${blocked}: ${provider.name} is a cloud provider, pick a local one`
              : cloud
                ? `Cloud · messages and files are sent to ${provider.name}`
                : `Local · stays on this computer (${provider.name})`}
          </span>
        </p>
      )}
    </div>
  );
}
