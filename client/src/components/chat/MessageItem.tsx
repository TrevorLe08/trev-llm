import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AlertTriangle, Sparkles, Check, ChevronLeft, ChevronRight, CircleHelp, Copy, CornerDownRight, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { askQuestions, planOf, proceedText, splitAnswers, type AskPlan, type AskQuestion } from '@/lib/ask.ts';
import { helperName } from '@/lib/helpers.ts';
import { PlanCard, PlanChip } from '@/components/chat/PlanCard.tsx';
import { WAIT_LEAD, WaitLine, WaitNote } from '@/components/chat/WaitLine.tsx';
import { guard, toggleParams, useStore } from '@/state/store.ts';
import { useNow } from '@/lib/use-now';
import { deleteMessage, editAndSend, editInPlace, folderKey, regenerate, send, switchBranch, roundsText } from '@/state/chat.ts';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client.ts';
import { AUTO, useModels, usePrices } from '@/state/models.ts';
import ModelIcon from '@/components/models/ModelIcon.tsx';
import { EffortTag, useReplyEffort } from '@/components/chat/ModelSwitch.tsx';
import { modelLabel } from '@/lib/model-name.ts';
import type { Message, ToolCall } from '@/types.ts';
import { argsOf } from '@/lib/tool-label.ts';
import { useBackground } from '@/components/agent/BrowserView.tsx';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn, fmtDuration } from '@/lib/utils';
import { FileChip } from '@/components/chat/FileChip.tsx';
import ZoomImage from '@/components/chat/ZoomImage.tsx';
import Markdown from '@/components/chat/Markdown.tsx';
import Thinking, { Elapsed } from '@/components/chat/Thinking.tsx';
import { UserAvatar } from '@/components/profile/Profile.tsx';
import StepsGroup from '@/components/chat/StepsGroup.tsx';
import { undoRun } from '@/components/agent/RunPanel.tsx';
import SummaryItem from '@/components/chat/SummaryItem.tsx';
import StudioInChat from '@/components/chat/StudioInChat.tsx';
import { FoundInChat } from '@/components/notebooks/WebResearch.tsx';
import CiteCheck from '@/components/chat/CiteCheck.tsx';
import { UiOld } from '@/components/ui-intelligent/compose.ts';
import { cacheHitRate, fmtPct, fmtUsd, replyCost } from '@/lib/cost.ts';
import { PointedAt } from '@/components/generation/Mentions.tsx';
import MakingInChat from '@/components/generation/MakingInChat.tsx';
import CreatedFiles, { ReplyFiles } from '@/components/projects/CreatedFiles.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';

// A command of an agent's reply that has run for a while: the user can let it go on in the background, so the agent works
// on. The server does it by itself after 2 minutes (server agent/tools.ts RUN_MS).
const LONG_MS = 60_000;
function LongCommands({ conversationId, calls }: { conversationId: string; calls: ToolCall[] }) {
  const now = useNow(calls.length > 0);
  const [moving, setMoving] = useState('');
  return calls
    .filter((c) => now - c.startedAt! >= LONG_MS)
    .map((c) => {
      const command = String(argsOf(c).command ?? '');
      const move = () => {
        setMoving(c.id);
        void guard(() => api(`/conversations/${conversationId}/background`, 'POST', { command })).finally(() => setMoving(''));
      };
      return (
        <div key={c.id} role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="min-w-0 truncate" title={command}>
            Still running: <span className="font-mono">{command}</span>
          </span>
          <Button variant="outline" size="sm" className="h-7 shrink-0" disabled={moving === c.id} onClick={move} title="The agent goes on with other work and hears when it ends">
            Run in background
          </Button>
        </div>
      );
    });
}

// Shown under an answer that did not end normally (stats.finishReason, set by the server).
const CUT: Record<string, string> = {
  length: 'The answer was cut off: the model reached its output limit, or the context was full. Raise "Max tokens" in the model\'s Settings, or free up room with /compact.',
  content_filter: "The provider's content filter stopped this answer.",
  dropped: 'The connection closed before the answer was finished.',
};

// The user's answer to an agent's questions, as a table: each question (from the AI) with the answer under it. A
// message typed in the chat box instead of the card answers them all, shown once under the questions.
function AskAnswers({ questions, text }: { questions: AskQuestion[]; text: string }) {
  const answers = splitAnswers(questions, text);
  // both may hold Markdown (`main.cpp`, a list); the AI's question in grey
  const md = (t: string, asking = false) => <Markdown text={t} className={cn('min-w-0 flex-1 text-sm prose-p:my-0', asking && 'prose-p:text-muted-foreground prose-li:text-muted-foreground')} />;
  const said = (t: string) => (t === '(skipped)' ? <span className="text-muted-foreground italic">Skipped</span> : md(t));
  const row = 'flex gap-2.5 px-4 py-2';
  return (
    <div className="w-full max-w-[85%] overflow-hidden rounded-2xl border bg-card text-sm" role="table" aria-label="Your answers to the agent's questions">
      {questions.map((q, i) => (
        <div key={i} role="row" className={cn(i > 0 && 'border-t')}>
          <div role="cell" className={cn(row, 'bg-muted/50 text-muted-foreground')}>
            <CircleHelp className="mt-0.5 size-4 shrink-0 text-primary" />
            {md(q.question, true)}
          </div>
          {answers && (
            <div role="cell" className={cn(row, 'border-t')}>
              <CornerDownRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {said(answers[i])}
            </div>
          )}
        </div>
      ))}
      {!answers && (
        <div role="row" className={cn(row, 'border-t')}>
          <CornerDownRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {md(text)}
        </div>
      )}
    </div>
  );
}

// memo: while a reply streams, only that message re-renders (it subscribes to the stream itself), not the whole history.
// asked: the questions of the reply before, when it ended asking the user (lib/ask.ts askedIn); this message answers them.
// askedPlan: the plan those questions came with; an answer that took it as it was shows as "Approved" with it.
// agent: an agent run's message, whose effort goes up to Ultracode.
export default memo(function MessageItem({ m, isLast, asked, askedPlan, agent = false }: { m: Message; isLast: boolean; asked?: AskQuestion[]; askedPlan?: AskPlan | null; agent?: boolean }) {
  const [, setParams] = useSearchParams();
  const live = useStore((s) => (s.streaming?.id === m.id ? s.streaming : null));
  const busy = useStore((s) => !!s.streaming);
  const prices = usePrices();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const content = live ? roundsText(live.rounds) : m.content;
  const bubble = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [long, setLong] = useState(false); // the user's message is taller than its collapsed height
  useLayoutEffect(() => {
    const el = bubble.current;
    if (el && !full) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [content, full, editing]);
  // a message sent with Reply (ChatMenu) opens with the quoted lines ("> …") and a blank line: drawn as a quote
  const quoted = m.role === 'user' ? /^((?:>.*(?:\n|$))+)\n?/.exec(content) : null;
  const rounds = live?.rounds ?? m.steps;
  const usedTools = !!rounds?.some((r) => r.calls.length);
  // the steps of a finished agent reply that Go back can return to (in the folder's queries: an undo asks again)
  const back = useQuery({
    queryKey: [...folderKey(m.conversation_id), 'steps', m.id],
    queryFn: () => api<number[]>(`/conversations/${m.conversation_id}/steps?reply=${encodeURIComponent(m.id)}`),
    enabled: agent && !live && m.role === 'assistant' && usedTools,
    staleTime: Infinity,
  });
  // it started a Studio item or made a file: an answer about that has nothing to cite
  const madeSomething = !!rounds?.some((r) => r.calls.some((c) => c.name === 'studio_create' || c.name === 'nb_studio' || c.name === 'create_file' || c.name === 'notebook_create_note'));
  const reasoning = live?.reasoning ?? m.reasoning;
  const model = live?.model ?? m.model;
  const icon = useModels().models.find((x) => x.id === model)?.icon; // picked on the provider's Models tab (current provider's list)
  const effort = useReplyEffort(m, agent);
  const isUser = m.role === 'user';
  const idx = m.siblings.indexOf(m.id);
  // Tool replies show each turn's thinking between its tool calls; older ones only have one block for all of it.
  const perRound = usedTools && !!rounds?.some((r) => r.reasoning);
  const first = live?.rounds[0];
  const thinking = !!live && !usedTools && first?.thinkMs === undefined;
  // Between steps the model sends nothing (it is writing a tool call, or the next turn has not started), so after text
  // stops for a moment a "working" line shows; a running tool, a waiting approval or live thinking already shows one.
  const tail = live?.rounds.at(-1);
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    setQuiet(false);
    if (!live) return;
    const t = setTimeout(() => setQuiet(true), 800);
    return () => clearTimeout(t);
  }, [live?.rounds, live?.reasoning]);
  const bgQuery = useBackground(m.conversation_id, !!live, agent && !!live);
  const runningBg = agent && live ? (bgQuery.data ?? []).filter((j) => j.code === null) : [];
  const runningSubs = live ? live.rounds.flatMap((r) => r.calls).filter((c) => c.name === 'sub_agent' && c.status === 'running') : [];
  const subWaitPhase = live?.phase?.key === 'sub_wait' ? live.phase : null;
  const isBgWaiting = subWaitPhase?.waiting === 'bg';
  const showSubStatus = runningSubs.length + runningBg.length > 0 || !!subWaitPhase;
  const longCalls = agent && live ? live.rounds.flatMap((r) => r.calls.flatMap((c) => [c, ...(c.sub?.steps ?? [])])).filter((c) => c.name === 'run_command' && c.status === 'running' && c.startedAt) : [];
  const runningTasks =
    bgQuery.data !== undefined
      ? Math.max(runningSubs.length + runningBg.length, isBgWaiting ? 1 : 0)
      : Math.max(runningSubs.length, subWaitPhase?.tasks ?? 0, isBgWaiting ? 1 : 0);
  const isWaitingCall = (c: ToolCall) => isBgWaiting && c.name === 'command_output' && c.status === 'running' && String(argsOf(c).id ?? '').trim() === subWaitPhase?.bgId;
  const tailBusy = !!tail && (tail.calls.some((c) => (c.status === 'running' && !isWaitingCall(c)) || c.status === 'pending') || (!!tail.reasoning && tail.thinkMs === undefined));
  const working = !!live && !live.phase && !thinking && !tailBusy && (!!content || usedTools || !!reasoning) && (quiet || !tail?.content);
  // Tool replies: the final turn's text is the answer, shown in full; everything before it folds into the steps group.
  const lastRound = rounds?.at(-1);
  // an agent's ask_user: its questions are on the card above the chat box, then with the answer, not in the reply's text
  // a command_wait's news is on the line under the reply (WaitLine), so neither is said again as its answer
  const askedHere = !!rounds?.at(-2)?.calls.some((c) => (c.name === 'ask_user' || c.name === 'command_wait') && c.status === 'done');
  const answer = usedTools && lastRound && !lastRound.calls.length && !askedHere ? lastRound.content : '';
  // the answer is shown below the steps; an ask_user's question is on its card and with the reply to it, so neither repeats in the steps
  const steps = usedTools && rounds ? (answer || askedHere ? [...rounds.slice(0, -1), { ...lastRound!, content: '' }] : rounds) : [];
  // a plan the agent asked to approve (ask_user's "plan", from /plan): a card that opens it in the run panel,
  // with Proceed while it waits (AskCard.tsx leaves the chat box free for changes)
  const askCall = rounds?.flatMap((r) => r.calls).findLast((x) => x.name === 'ask_user' && x.status === 'done');
  const plan = planOf(askCall);
  const proceed = plan && askCall && isLast && !busy && m.stats?.finishReason === 'ask' ? () => void send(m.conversation_id, proceedText(askQuestions(askCall.args)), []) : undefined;
  // a plan has no card above the chat box (AskCard.tsx), so its question stays in the chat as text, the plan under it
  const planAsk = plan && askCall ? askQuestions(askCall.args).map((q) => q.question).join('\n\n') : '';

  const saveEdit = () => {
    setEditing(false);
    if (isUser) void editAndSend(m.id, draft, m.attachments.map((a) => a.id));
    else void editInPlace(m.id, draft);
  };

  const copy = () => {
    void navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (m.role === 'summary') return <SummaryItem m={m} content={content} live={live} busy={busy} />;

  const cost = replyCost(m.stats, m.model, prices);
  const cacheHit = m.stats?.billed?.cached ? cacheHitRate(m.stats.billed.prompt, m.stats.billed.cached) : undefined;
  const stats = m.stats && [
    m.stats.tokensPerSec && `${m.stats.tokensPerSec.toFixed(1)} tok/s`,
    m.stats.completionTokens && `${m.stats.completionTokens} tokens`,
    cost !== undefined && fmtUsd(cost),
    cacheHit !== undefined && `${fmtPct(cacheHit)} cached`,
    m.stats.ttftMs !== undefined && `TTFT ${(m.stats.ttftMs / 1000).toFixed(2)}s`,
    m.stats.finishReason && `stop: ${m.stats.finishReason}`,
    m.stats.totalMs !== undefined && `total ${fmtDuration(m.stats.totalMs)}`,
  ].filter(Boolean);

  return (
    <div data-msg={m.id} className={cn('group flex scroll-mt-4 gap-3', isUser && 'flex-row-reverse')}>
      {isUser && <UserAvatar className="size-8 text-xs" />}
      {!isUser && (
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card">
          <ModelIcon model={model && model !== AUTO ? model : ''} icon={icon} className="size-[1.125rem]" />
        </div>
      )}
      <div className={cn('flex min-w-0 flex-1 flex-col gap-1.5', isUser && 'items-end')}>
        {!isUser && (
          <div className="flex items-center gap-2">
          {m.auto ? (
            <div className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
              <Sparkles className="size-4 shrink-0 text-primary" />
              {model && model !== AUTO ? (
                <span className="truncate" title={model}>
                  Used model <span className="font-medium text-foreground">{modelLabel(model)}</span>
                </span>
              ) : (
                <span className="animate-pulse">Auto is picking a model…</span>
              )}
              {effort && model !== AUTO && <EffortTag effort={effort} />}
            </div>
          ) : (
            <div className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
              <span className="truncate font-medium text-foreground" title={m.model ?? undefined}>{m.model ? modelLabel(m.model) : 'AI'}</span>
              {effort && <EffortTag effort={effort} />}
            </div>
          )}
          {live && <Elapsed start={live.startedAt} />}
          {live?.spent && live.spent.prompt > 0 && (() => {
            const liveHit = cacheHitRate(live.spent.prompt, live.spent.cached);
            return (
              <span
                className={cn(
                  'text-xs tabular-nums',
                  live.spent.cacheDropped
                    ? 'text-amber-600 dark:text-amber-400'
                    : (liveHit ?? 0) >= 0.5
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-muted-foreground',
                )}
                title={
                  live.spent.cacheDropped
                    ? `Prefix cache dropped on the latest step (${live.spent.cached.toLocaleString('en')} / ${live.spent.prompt.toLocaleString('en')} cached overall)`
                    : `${live.spent.cached.toLocaleString('en')} cached of ${live.spent.prompt.toLocaleString('en')} input tokens so far`
                }
              >
                · {fmtPct(liveHit ?? 0)} cached{live.spent.cacheDropped ? ' (dropped)' : ''}
              </span>
            );
          })()}
          </div>
        )}

        {isUser && m.attachments.length > 0 && (
          <div className="flex flex-wrap justify-end gap-2">
            {m.attachments.map((a) =>
              a.mime.startsWith('image/') ? (
                <ZoomImage key={a.id} src={`/api/uploads/${a.id}`} alt={a.name} className="max-h-48 max-w-xs rounded-lg border" />
              ) : (
                <FileChip key={a.id} name={a.name} />
              ),
            )}
          </div>
        )}

        {reasoning && !perRound && <Thinking text={reasoning} ms={live ? first?.thinkMs : m.stats?.thinkMs} start={first?.thinkStart} active={thinking} />}

        {editing ? (
          <div className="w-full space-y-2">
            <Textarea className="min-h-32" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus aria-label="Edit message" />
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={saveEdit}>
                {isUser ? 'Send (new branch)' : 'Save'}
              </Button>
            </div>
          </div>
        ) : isUser && content.startsWith(WAIT_LEAD) ? (
          <WaitNote text={content} />
        ) : isUser && asked?.length && askedPlan && content === proceedText(asked) ? (
          <PlanChip conversationId={m.conversation_id} plan={askedPlan} />
        ) : isUser && asked?.length ? (
          <AskAnswers questions={asked} text={content} />
        ) : isUser ? (
          content && (
            <>
              <PointedAt conversationId={m.conversation_id} text={content} />
              <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-primary px-4 py-2.5 text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-primary-foreground">
                {/* a long message shows its first lines, fading out, until Show more */}
                <div ref={bubble} className={cn(!full && 'max-h-72 overflow-hidden', !full && long && '[mask-image:linear-gradient(to_bottom,#000_65%,transparent)]')}>
                  {quoted && <p className="mb-2 border-l-2 border-primary-foreground/50 pl-2.5 text-primary-foreground/75">{quoted[1].replace(/^> ?/gm, '').trimEnd()}</p>}
                  {quoted ? content.slice(quoted[0].length) : content}
                </div>
                {long && (
                  <button
                    className="mt-1 cursor-pointer text-xs font-medium text-primary-foreground/80 underline-offset-2 hover:text-primary-foreground hover:underline"
                    aria-expanded={full}
                    onClick={() => {
                      setFull(!full);
                      if (full) requestAnimationFrame(() => bubble.current?.scrollIntoView({ block: 'nearest' })); // back to the message, not far below it
                    }}
                  >
                    {full ? 'Show less' : 'Show more'}
                  </button>
                )}
              </div>
            </>
          )
        ) : (
          <UiOld.Provider value={!isLast}>
            <div className="w-full min-w-0">
              {usedTools ? (
                <div className="flex flex-col gap-2">
                  <StepsGroup rounds={steps} live={!!live} perRound={perRound} onBack={agent && !live ? (step) => void undoRun(m.conversation_id, m.id, undefined, { step }) : undefined} back={back.data} waitingBgId={isBgWaiting ? subWaitPhase?.bgId : undefined} />
                  {planAsk && <Markdown text={planAsk} />}
                  {plan && <PlanCard conversationId={m.conversation_id} plan={plan} proceed={proceed} />}
                  {answer &&<Markdown text={answer} cites={m.stats?.sources} live={!!live} />}
                  {rounds && <MakingInChat rounds={rounds} live={!!live} />}
                  {rounds && <CreatedFiles conversationId={m.conversation_id} rounds={rounds} live={!!live} />}
                  {rounds && <StudioInChat rounds={rounds} />}
                  {rounds && <FoundInChat rounds={rounds} />}
                  {m.attachments.length > 0 && <ReplyFiles files={m.attachments} />}
                </div>
              ) : content ? (
                <Markdown text={content} cites={m.stats?.sources} live={!!live} />
              ) : (
                live &&
                !reasoning &&
                !live.phase && (
                  <span className="flex py-2 text-muted-foreground" aria-label="Replying">
                    <Spinner kind="reply" className="h-4 w-6" />
                  </span>
                )
              )}
              {working && (
                <span className="flex py-2 text-muted-foreground" role="status" aria-label="Working">
                  <Spinner kind="reply" className="h-4 w-6" />
                </span>
              )}
              {live?.phase && live.phase.key !== 'sub_wait' && (
                <div className="flex items-center gap-2 py-1 text-sm text-muted-foreground" role="status">
                  <Spinner kind="think" className="size-3.5 shrink-0" />
                  <span>{live.phase.label}</span>
                  <Elapsed start={live.phase.at} />
                </div>
              )}
              {longCalls.length > 0 && <LongCommands conversationId={m.conversation_id} calls={longCalls} />}
              {showSubStatus && (
                <button
                  type="button"
                  onClick={() => {
                    if (!useStore.getState().showParams) toggleParams();
                    setParams((p) => (p.set('tab', runningSubs.length === 0 ? 'commands' : 'helpers'), p));
                  }}
                  title={
                    [
                      subWaitPhase?.label,
                      runningSubs.length > 0 ? `Subagents: ${runningSubs.map(helperName).join(', ')}` : '',
                      runningBg.length > 0 ? `Commands: ${runningBg.map((j) => `${j.id}: ${j.command}`).join(', ')}` : '',
                    ]
                      .filter(Boolean)
                      .join('\n') || undefined
                  }
                  className="flex w-fit cursor-pointer items-center gap-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  role="status"
                >
                  {isBgWaiting ? (
                    <>
                      <span>
                        Waiting for {subWaitPhase.bgId ?? 'background task'} · {runningTasks} {runningTasks === 1 ? 'task' : 'tasks'} running
                      </span>
                      <Elapsed start={subWaitPhase.at} />
                    </>
                  ) : (
                    <>
                      <span>{runningTasks > 0 ? `${runningTasks} ${runningTasks === 1 ? 'task' : 'tasks'} running` : 'Waiting for background tasks…'}</span>
                      {subWaitPhase && <Elapsed start={subWaitPhase.at} />}
                    </>
                  )}
                </button>
              )}
            </div>
          </UiOld.Provider>
        )}

        {!live && !isUser && m.stats?.finishReason === 'wait' && <WaitLine conversationId={m.conversation_id} replyId={m.id} />}

        {!live && !editing && !isUser && CUT[m.stats?.finishReason ?? ''] && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            <AlertTriangle className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">{CUT[m.stats!.finishReason!]}</span>
            {isLast && (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void send(m.conversation_id, 'Continue from where you stopped.', [])}>
                Continue
              </Button>
            )}
          </div>
        )}

        {/* a notebook answer of some length that cites nothing did not come from the sources, whatever it says */}
        {!live && !editing && !!m.stats?.sources && !madeSomething && !Object.keys(m.stats.sources.cites ?? {}).length && m.content.length > 200 && (
          <div role="note" className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            <AlertTriangle className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">This answer cites none of the notebook's sources: it comes from the AI's own knowledge, not your documents.</span>
          </div>
        )}

        {!live && !editing && <CiteCheck m={m} />}

        {!live && !editing && !!m.stats?.sources?.bad?.length && (
          <div role="alert" className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            <AlertTriangle className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              The answer cites {m.stats.sources.bad.map((n) => `[${n}]`).join(', ')}, which {m.stats.sources.bad.length > 1 ? 'are' : 'is'} not among the passages the AI was given: check those parts against the sources.
            </span>
          </div>
        )}

        {!live && !editing && (
          <div className="flex flex-wrap items-center gap-0.5 text-xs text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            {m.siblings.length > 1 && (
              <span className="mr-1 flex items-center tabular-nums">
                <Button variant="ghost" size="icon-xs" disabled={busy || idx === 0} onClick={() => void switchBranch(m.conversation_id, m.siblings[idx - 1])} aria-label="Previous branch">
                  <ChevronLeft />
                </Button>
                {idx + 1}/{m.siblings.length}
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={busy || idx === m.siblings.length - 1}
                  onClick={() => void switchBranch(m.conversation_id, m.siblings[idx + 1])}
                  aria-label="Next branch"
                >
                  <ChevronRight />
                </Button>
              </span>
            )}
            <Button variant="ghost" size="icon-xs" onClick={copy} aria-label="Copy" title="Copy">
              {copied ? <Check /> : <Copy />}
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={busy}
              onClick={() => {
                setDraft(content);
                setEditing(true);
              }}
              aria-label="Edit"
              title="Edit"
            >
              <Pencil />
            </Button>
            {(!isUser || isLast) && (
              <Button variant="ghost" size="icon-xs" disabled={busy} onClick={() => void regenerate(m.id)} aria-label={isUser ? 'Resend' : 'Regenerate'} title={isUser ? 'Resend' : 'Regenerate'}>
                <RefreshCw />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={busy}
              onClick={() => void deleteMessage(m)}
              aria-label="Delete"
              title="Delete"
            >
              <Trash2 />
            </Button>
            {stats && stats.length > 0 && <span className="ml-2 tabular-nums">{stats.join(' · ')}</span>}
          </div>
        )}
      </div>
    </div>
  );
});
