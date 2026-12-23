import { api, sse } from '@/api/client.ts';
import { conversationQuery, notebookQuery, projectQuery, providersQuery, queryClient, refreshAgentProjects, refreshConversations, setConversation } from '@/api/queries.ts';
import { isLocal, isOnline } from '@/api/network.ts';
import type { AgentOptions, ConvView, Round, Stats, ToolCall } from '@/types.ts';
import { effortOf } from '@/types.ts';
import { estTokens } from '@/lib/tokens.ts';
import { get, guard, MAX_QUEUED, set, showError, type Streaming } from '@/state/store.ts';
import { AUTO, currentProvider, loadModels, selectedModel } from '@/state/models.ts';
import { confirmLargePaidPrompt } from '@/state/privacy.ts';
import { askToNotify, notifyAgent } from '@/lib/notify.ts';
import { helperName } from '@/lib/helpers.ts';
import { toolNotifyBody } from '@/lib/tool-label.ts';
import { toast } from 'sonner';
import { ask } from '@/components/layout/AskDialog.tsx';

export const roundsText = (rounds: Round[]) =>
  rounds
    .map((r) => r.content)
    .filter(Boolean)
    .join('\n\n');

let abort: AbortController | null = null;

// ---------- conversations ----------
// Opening a conversation restores the provider, model and settings it was last used with.
export function applyConversationSettings(v: ConvView) {
  const c = v.conversation;
  if (c.provider_id) set({ providerId: c.provider_id, ...(c.model && { model: c.model }) });
}

export async function renameConversation(id: string, title: string) {
  await guard(async () => {
    setConversation(await api<ConvView>(`/conversations/${id}`, 'PATCH', { title }));
    await refreshConversations();
  });
}

export async function setConversationApproval(id: string, approval: AgentOptions['approval']) {
  await guard(async () => setConversation(await api<ConvView>(`/conversations/${id}`, 'PATCH', { approval })));
}

export const deleteConversation = (id: string) => deleteConversations([id]);

export async function deleteConversations(ids: string[]) {
  await guard(async () => {
    for (const id of ids) {
      await api(`/conversations/${id}`, 'DELETE');
      queryClient.removeQueries({ queryKey: conversationQuery(id).queryKey });
    }
    await refreshConversations();
  });
}

const loadedChat = (opts: { conversationId?: string; messageId?: string }) =>
  (opts.conversationId ? queryClient.getQueryData(conversationQuery(opts.conversationId).queryKey) : undefined) ??
  (opts.messageId ? queryClient.getQueriesData<ConvView>({ queryKey: ['conversation'] }).find(([, v]) => v?.messages.some((m) => m.id === opts.messageId))?.[1] : undefined);

function estimateStreamTokens(opts: { conversationId?: string; messageId?: string; content?: string; filesEst?: number; projectId?: string; notebookId?: string }): number {
  const convView = loadedChat(opts);
  const lastPrompt = [...(convView?.messages ?? [])].reverse().find((m) => m.role === 'assistant' && m.stats?.promptTokens)?.stats?.promptTokens;
  const historyEst = lastPrompt ?? (convView?.messages ?? []).reduce((a, m) => a + estTokens(m.content), 0);
  const projectEst = !convView && opts.projectId ? (queryClient.getQueryData(projectQuery(opts.projectId).queryKey)?.tokens ?? 0) : 0;
  let notebookEst = 0;
  if (!convView && opts.notebookId && !get().searchFirst) {
    const nb = queryClient.getQueryData(notebookQuery(opts.notebookId).queryKey);
    const selectedTokens = (nb?.sources ?? []).filter((s) => s.selected).reduce((n, s) => n + s.tokens, 0);
    notebookEst = Math.min(selectedTokens, get().overview ? 12_000 : 8_000);
  }
  return historyEst + estTokens(opts.content ?? '') + (opts.filesEst ?? 0) + projectEst + notebookEst;
}

async function stream(
  path: string,
  body: object,
  opts?: { conversationId?: string; messageId?: string; content?: string; filesEst?: number; confirmedLargePrompt?: boolean },
) {
  if (get().streaming || following) return; // one reply at a time: a double click on Send would start two
  const { providerId, model, toolsEnabled, overview, searchFirst, shareProfile, shareWithCloud, profile, agentEffort, style, intelligentUi } = get();
  const onBoard = !!loadedChat(opts ?? {})?.conversation.board_id;
  const effort = onBoard ? get().boardEffort : get().effort;
  if (!model) return showError('No model selected');
  const p = currentProvider();
  if (!isOnline() && !isLocal(p)) return showError(`No internet connection: ${p?.name ?? 'this provider'} can't be reached. Local models (llama.cpp) still work.`);
  let confirmLargePrompt = opts?.confirmedLargePrompt;
  const threshold = p?.category === 'paid' && p.guard && !p.guard.unrestricted ? p.guard.largePromptThreshold : 0;
  if (!confirmLargePrompt && threshold > 0) {
    const est = estimateStreamTokens(opts ?? {});
    if (est > threshold) {
      if (!(await confirmLargePaidPrompt(p, est))) return;
      confirmLargePrompt = true;
    }
  }
  // Who you are goes to local models only, unless allowed in Settings → Privacy.
  const personal = isLocal(p) || shareWithCloud;
  const user = shareProfile && personal ? { name: profile.name, bio: profile.bio } : undefined; // email stays in the browser
  // the server fits it to the model that answers (Auto's pick too)
  // (the slider's levels: chats up to high, agent runs up to ultra; the server uses the one for this conversation)
  const thinks = model === AUTO || !!selectedModel()?.reasoning?.length;
  // a chat with Auto and no level picked sends none: the decision model picks it per message (server: Medium without one)
  const levels = thinks ? { ...(model === AUTO && !effort ? {} : { effort: effortOf(effort, false) }), agentEffort: effortOf(agentEffort, true) } : {};
  await follow(path, {
    providerId,
    model,
    tools: toolsEnabled,
    overview,
    searchFirst,
    ui: intelligentUi,
    user,
    ...levels,
    style,
    ...(confirmLargePrompt && { confirmLargePrompt: true }),
    ...body,
  }); // prompt + params: the server uses the model's saved settings
}

// Between a Send and its stream opening (making the chat, the paid-prompt check): a double Enter would start two.
let starting = false;
async function once(fn: () => Promise<void>) {
  if (starting || get().streaming || following) return;
  starting = true;
  try {
    await fn();
  } finally {
    starting = false;
  }
}

// Re-attaches to a reply the server is still generating (after a reload, or coming back to that chat).
export async function resume(conversationId: string, messageId: string) {
  // `streaming` is only set once the stream's first event arrives, so a second call before that (React runs effects
  // twice in development, a reload races a send) would follow the same reply twice and write every piece twice.
  if (starting || get().streaming || following) return;
  // It may have finished in between: then just load the final state.
  await follow(`/messages/${messageId}/stream`, null, () => void queryClient.invalidateQueries({ queryKey: conversationQuery(conversationId).queryKey }));
}

let following = false; // a stream is open (set before its first event arrives)
let turn = 0; // which follow() owns `streaming`, `abort` and `following`: an older one ending must not clear a newer one's

// Reads a reply's event stream into the store. With a body it starts the reply; without, it follows one already running.
async function follow(path: string, body: object | null, onFail: (message: string) => void = showError, allowQuotaPrompt = true, allowLargePrompt = true) {
  const ac = new AbortController();
  const mine = ++turn;
  let ranOut = false; // the reply ended by itself (not Stop, not an error): the chat's queue may go on
  abort = ac;
  following = true;
  const release = () => {
    if (turn !== mine) return;
    set({ streaming: null });
    abort = null;
    following = false;
  };

  // Tokens arrive far faster than the screen refreshes: buffer them and apply once per frame.
  // contentAt/reasoningAt: server time of the first buffered piece of each (timers stay right when replaying)
  let buffered: { content: string; reasoning: string; contentAt?: number; reasoningAt?: number } = { content: '', reasoning: '' };
  let frame = 0;
  const counted = new Set<string>();
  const flush = () => apply(buffered.content, true);
  // Puts `text` (a start of the buffered answer text; all of it with `all`) on screen with all the buffered thinking text, and keeps the rest.
  const apply = (text: string, all = false) => {
    cancelAnimationFrame(frame);
    frame = 0;
    const { reasoning, contentAt = Date.now(), reasoningAt = Date.now() } = buffered;
    const content = all ? buffered.content : text;
    buffered = { content: buffered.content.slice(content.length), reasoning: '', contentAt: buffered.content.length > content.length ? buffered.contentAt : undefined, reasoningAt: undefined };
    if (!buffered.content) for (const done of waiting.splice(0)) done();
    if (content || reasoning)
      lastRound((r) => {
        const thinkStart = r.thinkStart ?? (reasoning ? reasoningAt : undefined);
        // thinking ends with the first answer text of the turn
        const thinkMs = r.thinkMs ?? (content && thinkStart !== undefined ? contentAt - thinkStart : undefined);
        return { ...r, content: r.content + content, reasoning: (r.reasoning ?? '') + reasoning, thinkStart, thinkMs };
      }, reasoning, estTokens(content + reasoning));
    if (content || reasoning) clearPhase(); // tokens are flowing: the thinking block / text says what happens now
  };
  // Rounds are only ever appended to or updated at the end, so this rebuilds just the last one.
  const lastRound = (fn: (r: Round) => Round, reasoning = '', grow = 0) =>
    set((s) =>
      s.streaming
        ? { streaming: { ...s.streaming, reasoning: s.streaming.reasoning + reasoning, live: s.streaming.live + grow, rounds: [...s.streaming.rounds.slice(0, -1), fn(s.streaming.rounds.at(-1)!)] } }
        : {},
    );

  // Providers send text in uneven bursts (a gateway may hold it back, then hand over a paragraph at once), and showing
  // each burst whole looks jerky. So the text is let out at a pace that follows the backlog: a trickle when little
  // waits, everything within about a fifth of a second when a lot does.
  const waiting: (() => void)[] = [];
  const tick = () => {
    frame = 0;
    const text = buffered.content;
    let n = Math.min(text.length, Math.max(2, Math.ceil(text.length / 12)));
    if (n < text.length && /[\uD800-\uDBFF]/.test(text[n - 1])) n++; // not between the halves of one emoji
    apply(text.slice(0, n));
    if (buffered.content) frame = requestAnimationFrame(tick);
  };
  // Resolves once the buffered text is all on screen (at once if Stop was pressed or the tab is hidden and frames stop).
  const drained = () =>
    new Promise<void>((done) => {
      if (!buffered.content || ac.signal.aborted) {
        flush();
        return done();
      }
      // a hidden tab gets no frames: shown at once after a moment, unless the frames got there first
      const late = setTimeout(flush, 1500);
      ac.signal.addEventListener('abort', flush, { once: true }); // Stop: no waiting for the frames
      waiting.push(() => (clearTimeout(late), ac.signal.removeEventListener('abort', flush), done()));
    });

  const clearPhase = () => set((s) => (s.streaming?.phase ? { streaming: { ...s.streaming, phase: undefined } } : {}));

  try {
    await sse(path, body, ac.signal, async (event, data, at) => {
      if (event === 'delta') {
        if (data.content) buffered.contentAt ??= at;
        if (data.reasoning) buffered.reasoningAt ??= at;
        buffered.content += data.content ?? '';
        buffered.reasoning += data.reasoning ?? '';
        frame ||= requestAnimationFrame(tick);
        return;
      }
      await drained(); // keep order: text written before a tool call shows before its card
      if (event === 'start') {
        setConversation(data);
        set({ streaming: { conversationId: data.conversation.id, id: data.messages.at(-1).id, reasoning: '', rounds: [{ content: '', calls: [] }], startedAt: at, live: 0 } });
        void refreshConversations(); // sidebar shows this chat as busy
      } else if (event === 'phase') {
        // progress updates of one phase (same key) keep its timer running
        set((s) => {
          if (!s.streaming) return {};
          const prev = s.streaming.phase;
          const since = data.key && prev && prev.key === data.key ? prev.at : at;
          return {
            streaming: {
              ...s.streaming,
              phase: { label: data.label, key: data.key, at: since, draft: data.draft, waiting: data.waiting, bgId: data.bgId, tasks: data.tasks },
            },
          };
        });
        // the model is writing a tool call (generate.ts `writing`): its thinking is over
        if (String(data.key ?? '').startsWith('call:')) lastRound((r) => ({ ...r, thinkMs: r.thinkMs ?? (r.thinkStart !== undefined ? at - r.thinkStart : undefined) }));
      } else if (event === 'tool') {
        const { _messageId, ...call } = data as ToolCall & { _messageId?: string };
        const run = get().streaming?.conversationId;
        const pendingSub = call.sub?.steps.find((s) => s.status === 'pending');
        const runConv = run ? queryClient.getQueryData(conversationQuery(run).queryKey)?.conversation : undefined;
        if ((call.status === 'pending' || pendingSub) && run && runConv?.agent_dir != null) {
          const target = pendingSub ?? call;
          const who = pendingSub ? `[${helperName(call)}] ` : '';
          notifyAgent(`Agent needs your OK · ${runConv.title || 'New task'}`, `${who}${toolNotifyBody(target)}`, { key: `ok:${target.id}`, path: `/agent/${run}` });
        }
        if (_messageId && _messageId !== get().streaming?.id) {
          if (run) {
            queryClient.setQueryData(conversationQuery(run).queryKey, (v) =>
              v && {
                ...v,
                messages: v.messages.map((m) =>
                  m.id === _messageId && m.steps
                    ? { ...m, steps: m.steps.map((r) => ({ ...r, calls: r.calls.map((c) => (c.id === call.id ? call : c)) })) }
                    : m,
                ),
              },
            );
          }
          return;
        }
        const prevRounds = get().streaming?.rounds ?? [];
        const existingIdx = prevRounds.findLastIndex((r) => r.calls.some((c) => c.id === call.id));
        const isBackgroundPatch = (existingIdx >= 0 && existingIdx < prevRounds.length - 1) || (call.name === 'sub_agent' && get().streaming?.phase?.key === 'sub_wait');
        if (!isBackgroundPatch) clearPhase();
        // the AI started a Studio output from a notebook chat: show it in Studio now (it then polls itself until done)
        if (call.name === 'studio_create' && call.status === 'done') void queryClient.invalidateQueries({ queryKey: ['studio'] });
        // a generation's agent is making something, or has: its board shows it
        if (['image_create', 'video_create', 'board_move', 'board_note'].includes(call.name) && call.status !== 'pending') void queryClient.invalidateQueries({ queryKey: ['board'] });
        // …or saved a note: it shows in Sources at once
        if (call.name === 'notebook_create_note' && call.status === 'done') void queryClient.invalidateQueries({ queryKey: ['notebook'] });
        // the AI searches the web for sources: the Sources panel's card and the list under the reply show it
        if (call.name === 'notebook_find_sources' || call.name === 'nb_find_sources') void queryClient.invalidateQueries({ queryKey: ['web-research'] });
        // an agent changed a notebook (a note, a source, a new notebook, a Studio item): its pages show it at once
        if (/^nb_(note|note_edit|add_source|tick|create|studio)$/.test(call.name) && call.status === 'done') for (const key of ['notebook', 'notebooks', 'studio', 'note-history']) void queryClient.invalidateQueries({ queryKey: [key] });
        if ((call.name === 'command_remove' || call.name === 'sub_agent_close') && call.status === 'done' && run) {
          void queryClient.invalidateQueries({ queryKey: conversationQuery(run).queryKey });
          void queryClient.invalidateQueries({ queryKey: [...folderKey(run), 'background'] });
        }
        // a Trev artifact finished writing/editing: refresh its project files immediately instead of waiting for `done`
        if (['project_create_file', 'project_edit_file', 'project_replace'].includes(call.name) && call.status === 'done' && run) {
          const pid = queryClient.getQueryData(conversationQuery(run).queryKey)?.conversation.project_id;
          if (pid) void queryClient.invalidateQueries({ queryKey: ['project', pid] });
        }
        let grow = 0;
        const argsKey = `${call.id}:args`;
        if (!counted.has(argsKey)) {
          counted.add(argsKey);
          grow += estTokens(call.args);
        }
        const resultKey = `${call.id}:result`;
        if ((call.status === 'done' || call.status === 'error' || call.status === 'denied') && call.result && !counted.has(resultKey)) {
          counted.add(resultKey);
          grow += estTokens(call.result);
        }
        set((s) => {
          if (!s.streaming) return {};
          const idx = s.streaming.rounds.findLastIndex((r) => r.calls.some((c) => c.id === call.id));
          if (idx < 0) {
            return {
              streaming: {
                ...s.streaming,
                live: s.streaming.live + grow,
                rounds: [
                  ...s.streaming.rounds.slice(0, -1),
                  {
                    ...s.streaming.rounds.at(-1)!,
                    thinkMs: s.streaming.rounds.at(-1)!.thinkMs ?? (s.streaming.rounds.at(-1)!.thinkStart !== undefined ? at - s.streaming.rounds.at(-1)!.thinkStart! : undefined),
                    calls: [...s.streaming.rounds.at(-1)!.calls, call],
                  },
                ],
              },
            };
          }
          const lastIdx = s.streaming.rounds.length - 1;
          return {
            streaming: {
              ...s.streaming,
              live: s.streaming.live + grow,
              rounds: s.streaming.rounds.map((r, i) =>
                i === idx
                  ? {
                      ...r,
                      ...(i === lastIdx ? { thinkMs: r.thinkMs ?? (r.thinkStart !== undefined ? at - r.thinkStart : undefined) } : {}),
                      calls: r.calls.map((c) => (c.id === call.id ? call : c)),
                    }
                  : r,
              ),
            },
          };
        });
      } else if (event === 'round') set((s) => (s.streaming ? { streaming: { ...s.streaming, rounds: [...s.streaming.rounds, { content: '', calls: [] }] } } : {}));
      else if (event === 'spent') set((s) => (s.streaming ? { streaming: { ...s.streaming, spent: data as NonNullable<Streaming['spent']> } } : {}));
      else if (event === 'context') set((s) => (s.streaming ? { streaming: { ...s.streaming, ctx: data as Stats, live: 0 } } : {}));
      else if (event === 'model') set((s) => (s.streaming ? { streaming: { ...s.streaming, model: data.model, effort: data.effort } } : {}));
      else if (event === 'split') {
        const splitData = data as { view: ConvView; said: string[]; model?: string; effort?: string };
        setConversation(splitData.view);
        set((s) => {
          let pending = s.streaming?.pending ?? [];
          for (const t of splitData.said) pending = dropFirst(pending, t);
          return {
            streaming: {
              conversationId: splitData.view.conversation.id,
              id: splitData.view.messages.at(-1)!.id,
              model: splitData.model ?? s.streaming?.model,
              effort: (splitData.effort as Streaming['effort']) ?? s.streaming?.effort,
              reasoning: '',
              rounds: [{ content: '', calls: [] }],
              startedAt: at,
              live: 0,
              ctx: s.streaming?.ctx,
              ...(pending.length ? { pending } : {}),
            },
          };
        });
      } else if (event === 'said') {
        lastRound((r) => ({ ...r, said: [...(r.said ?? []), data.text] }));
        set((s) => (s.streaming?.pending ? { streaming: { ...s.streaming, pending: dropFirst(s.streaming.pending, data.text) } } : {}));
      } else if (event === 'unread') {
        // the run ended before a step read it: it goes out as the next message instead
        const st = get().streaming;
        if (st) (set({ streaming: { ...st, pending: dropFirst(st.pending ?? [], data.text) } }), setQueue(st.conversationId, [data.text, ...queueOf(st.conversationId)]));
      }
      else if (event === 'note')
        set((s) => {
          if (!s.streaming) return {};
          const r = s.streaming.rounds.at(-1)!;
          const promoted = String(data.content ?? r.reasoning ?? '');
          const nextRounds = [...s.streaming.rounds.slice(0, -1), { ...r, content: promoted, reasoning: '', thinkMs: undefined, thinkStart: undefined }];
          return {
            streaming: {
              ...s.streaming,
              rounds: nextRounds,
              reasoning: nextRounds.map((x) => x.reasoning ?? '').filter(Boolean).join('\n\n'),
            },
          };
        });
      else if (event === 'warning') toast.warning(data.message);
      else if (event === 'error') showError(data.message);
      else if (event === 'done' && data) {
        ranOut = (data as ConvView).messages?.at(-1)?.stats?.finishReason !== 'stopped'; // after Stop the queue waits
        setConversation(data); // null: the chat was deleted meanwhile
        // the AI may have created files in the project
        if (data.conversation.project_id) void queryClient.invalidateQueries({ queryKey: ['project', data.conversation.project_id] });
        const end = (data as ConvView).messages.at(-1);
        if (data.conversation.agent_dir != null && end?.role === 'assistant' && end.stats?.finishReason !== 'stopped')
          notifyAgent(`${end.stats?.finishReason === 'ask' ? 'Agent asks you' : 'Agent finished'} · ${data.conversation.title || 'New task'}`, end.content || 'The run ended.', {
            key: `end:${end.id}`,
            path: `/agent/${data.conversation.id}`,
          });
      }
    });
  } catch (e) {
    const err = e as Error & {
      code?: string;
      data?: { providerId?: string; providerName?: string; used?: number; limit?: number; estimatedTokens?: number; threshold?: number };
    };
    // While the question is open another reply may start (`following` is let go): the retry then waits for the user.
    const free = () => !get().streaming && !following;
    if (!ac.signal.aborted && body && allowQuotaPrompt && err.code === 'PAID_DAILY_QUOTA' && err.data?.providerId) {
      release();
      const d = err.data;
      const ok = await ask({
        title: `Daily token limit reached for ${d.providerName ?? 'Paid provider'}`,
        description: `${(d.used ?? 0).toLocaleString()} / ${(d.limit ?? 0).toLocaleString()} billable tokens used today. Allow this one request past the limit, or adjust limits in Settings → Providers.`,
        confirm: 'Allow once',
        destructive: true,
      });
      if (ok === null || !free()) return;
      try {
        await api(`/providers/${d.providerId}/allow-once`, 'POST');
      } catch (e) {
        return onFail((e as Error).message);
      }
      void queryClient.invalidateQueries({ queryKey: providersQuery.queryKey });
      await follow(path, body, onFail, false, allowLargePrompt);
      return;
    }
    if (!ac.signal.aborted && body && allowLargePrompt && err.code === 'PAID_LARGE_PROMPT') {
      release();
      const d = err.data ?? {};
      const ok = await ask({
        title: `Send ~${Math.round(d.estimatedTokens ?? 0).toLocaleString()} tokens to ${d.providerName ?? 'Paid provider'}?`,
        description: `This Paid API request exceeds your ${(d.threshold ?? 0).toLocaleString()}-token confirmation threshold. Continue sending, or adjust thresholds in Settings → Providers.`,
        confirm: 'Send anyway',
        destructive: true,
      });
      if (ok !== null && free()) await follow(path, { ...body, confirmLargePrompt: true }, onFail, allowQuotaPrompt, false);
      return;
    }
    if (!ac.signal.aborted) onFail(err.message);
  } finally {
    const ended = turn === mine ? get().streaming?.conversationId : undefined;
    if (turn === mine) {
      flush();
      // After Stop the server saves the partial reply; mirror it locally to avoid racing that save.
      const st = get().streaming;
      if (ac.signal.aborted && st)
        queryClient.setQueryData(conversationQuery(st.conversationId).queryKey, (v) =>
          v && {
            ...v,
            messages: v.messages.map((m) =>
              m.id === st.id
                ? { ...m, model: st.model ?? m.model, content: roundsText(st.rounds), reasoning: st.reasoning, steps: st.rounds.some((r) => r.calls.length) ? st.rounds : null, stats: { finishReason: 'stopped' } }
                : m,
            ),
          },
        );
      release();
    }
    // the next queued message of that chat, once this reply has let go of the stream
    if (ended && ranOut && queueOf(ended).length) setTimeout(() => void sendQueued(ended));
    void refreshConversations();
    void loadModels(); // model error flags may have changed, and so may what llama.cpp has loaded
    if (currentProvider()?.category === 'paid') void queryClient.invalidateQueries({ queryKey: providersQuery.queryKey });
  }
}

// Stop happens on the server (the reply keeps running when this page goes away); the stream then ends with `done`.
// Only if the server can't be reached is the local stream cut.
export async function stop() {
  const st = get().streaming;
  if (!st) return void abort?.abort(); // before the reply's first event there is no message to stop yet: just let go
  await api(`/messages/${st.id}/stop`, 'POST').catch(() => {
      abort?.abort();
      showError('Could not reach the server to stop the reply: it may still be running there.');
    });
}

// A message to the agent run being written, without stopping it (Ctrl+Enter): it shows under the reply at once, and in
// the steps once the run reads it before its next step. One the run ended before reading goes out as the next message.
export async function say(content: string) {
  const st = get().streaming;
  if (!st) return;
  set({ streaming: { ...st, pending: [...(st.pending ?? []), content] } });
  try {
    await api(`/messages/${st.id}/say`, 'POST', { content });
  } catch (e) {
    const now = get().streaming;
    if (now?.id === st.id) set({ streaming: { ...now, pending: dropFirst(now.pending ?? [], content) } });
    if ((e as { status?: number }).status === 409) setQueue(st.conversationId, [content, ...queueOf(st.conversationId)]);
    else showError((e as Error).message);
  }
}

const dropFirst = (list: string[], text: string) => {
  const i = list.indexOf(text);
  return i < 0 ? list : [...list.slice(0, i), ...list.slice(i + 1)];
};

// Enter while a chat's run works: the message waits, and goes out as a new one when the run ends (MAX_QUEUED at most).
export const queueOf = (conversationId: string) => get().queued[conversationId] ?? [];
const setQueue = (conversationId: string, list: string[]) => set((s) => ({ queued: { ...s.queued, [conversationId]: list } }));
export function queueMessage(conversationId: string, text: string) {
  const list = queueOf(conversationId);
  if (list.length >= MAX_QUEUED) return false;
  setQueue(conversationId, [...list, text]);
  return true;
}
export const unqueue = (conversationId: string, index: number) => setQueue(conversationId, queueOf(conversationId).filter((_, i) => i !== index));
// → on a queued one: tell the run now if it still works, else send it now
export function sendQueuedNow(conversationId: string, index: number) {
  const text = queueOf(conversationId)[index];
  if (text === undefined) return;
  unqueue(conversationId, index);
  if (get().streaming?.conversationId === conversationId) void say(text);
  else void send(conversationId, text, []);
}
async function sendQueued(conversationId: string) {
  if (get().streaming || following) return; // another reply started meanwhile: it sends the queue when it ends
  const [next, ...rest] = queueOf(conversationId);
  if (next === undefined) return;
  setQueue(conversationId, rest);
  await send(conversationId, next, []);
}

// Answers a pending tool call; the server is waiting on it inside the open stream. `note`: what the user typed with a
// No, which the model gets in that call's result (not a message in the chat).
export async function decideTool(messageId: string, callId: string, decision: 'allow' | 'always' | 'deny', note = '') {
  await guard(() => api('/tool-calls/decide', 'POST', { messageId, callId, decision, note }));
}

// Without a conversation, creates one first (inside `projectId` if given) and reports its id (the caller moves the URL there).
export const send = (...args: Parameters<typeof sendNow>) => once(() => sendNow(...args));
async function sendNow(
  conversationId: string | undefined,
  content: string,
  attachmentIds: string[],
  onCreated?: (id: string) => void,
  projectId?: string,
  notebookId?: string,
  agentDir?: string,
  agent?: AgentOptions,
  agentProjectId?: string,
  confirmedLargePrompt?: boolean,
  boardId?: string, // a chat with the agent of this generation
) {
  let id = conversationId;
  let confirmed = confirmedLargePrompt;
  if (!id && !confirmed) {
    const p = currentProvider();
    const threshold = p?.category === 'paid' && p.guard && !p.guard.unrestricted ? p.guard.largePromptThreshold : 0;
    if (threshold > 0) {
      const est = estimateStreamTokens({ content, projectId, notebookId });
      if (est > threshold) {
        if (!(await confirmLargePaidPrompt(p, est))) return;
        confirmed = true;
      }
    }
  }
  if (agentDir !== undefined || agentProjectId !== undefined) void askToNotify(); // an agent run takes a while: say when it ends or waits, if the user lets us
  if (!id) {
    // agentDir '': an agent run with no folder, in the app only
    const v = await guard(() =>
      api<ConvView>('/conversations', 'POST', {
        projectId,
        notebookId,
        boardId,
        agentDir: agentProjectId ? undefined : agentDir || undefined,
        agentProjectId: agentProjectId || undefined,
        agent,
      }),
    );
    if (!v) return;
    setConversation(v);
    if (projectId) void queryClient.invalidateQueries({ queryKey: ['projects'] }); // chat counts
    if (notebookId) void queryClient.invalidateQueries({ queryKey: ['notebooks'] });
    if (agentProjectId) void refreshAgentProjects();
    id = v.conversation.id;
    onCreated?.(id);
  }
  await stream(`/conversations/${id}/messages`, { content, attachmentIds }, { conversationId: id, content, confirmedLargePrompt: confirmed });
}

export async function deleteAgentProject(id: string) {
  await guard(async () => {
    await api(`/agent-projects/${id}`, 'DELETE');
    await Promise.all([refreshAgentProjects(), refreshConversations()]);
  });
}

export const regenerate = (messageId: string) => once(() => stream(`/messages/${messageId}/regenerate`, {}, { messageId }));

// /compact [instructions]: the model summarizes the chat; later replies send the summary instead of the messages before it.
export const compact = (conversationId: string, instructions: string, confirmedLargePrompt?: boolean) =>
  once(() => stream(`/conversations/${conversationId}/compact`, { instructions }, { conversationId, content: instructions, confirmedLargePrompt }));

export const editAndSend = (messageId: string, content: string, attachmentIds: string[]) =>
  once(() => stream(`/messages/${messageId}/edit`, { content, attachmentIds }, { messageId, content }));

export async function editInPlace(messageId: string, content: string) {
  await guard(async () => setConversation(await api<ConvView>(`/messages/${messageId}`, 'PATCH', { content })));
}

// What an Undo did to the folder, for a toast: "2 file(s) put back, 1 new file(s) deleted. Kept as you changed them: a.txt".
export type Undone = { restored: string[]; removed: string[]; kept: string[] };
export const undoneText = (r: Undone) =>
  (r.restored.length + r.removed.length ? `${r.restored.length} file(s) put back, ${r.removed.length} new file(s) deleted` : 'No file had to change') + (r.kept.length ? `. Kept as you changed them: ${r.kept.join(', ')}` : '');
// The queries about an agent run's folder (its changed files, its tree, a file's diff): asked again after anything that changes it.
export const folderKey = (conversationId: string) => ['agent-folder', conversationId] as const;

const KEEP_FILES = 'Delete, keep files';
// Asks, then deletes the message and everything after it. In an agent run with a folder the folder goes back to how it
// was before the message (the server undoes the deleted runs), unless the user keeps the files.
export async function deleteMessage(m: { id: string; conversation_id: string }, what = 'message') {
  const conv = queryClient.getQueryData(conversationQuery(m.conversation_id).queryKey)?.conversation;
  const folder = !!conv?.agent_dirs?.length || !!conv?.agent_dir;
  const ok = await ask({
    title: `Delete ${what}?`,
    description: `This ${what} and everything after it will be deleted.${folder ? ' The folder goes back to how it was before it: files those runs changed or deleted come back, and files they created are deleted. Files you changed yourself since are kept; what commands did outside the folder stays.' : ''}`,
    confirm: folder ? 'Delete and restore files' : 'Delete',
    alt: folder ? KEEP_FILES : undefined,
    destructive: true,
  });
  if (ok === null) return;
  await guard(async () => {
    const { undone, ...v } = await api<ConvView & { undone?: Undone | { skipped: string } }>(`/messages/${m.id}${ok === KEEP_FILES ? '?files=keep' : ''}`, 'DELETE');
    setConversation(v);
    void queryClient.invalidateQueries({ queryKey: folderKey(m.conversation_id) });
    if (!undone) return;
    if ('skipped' in undone) toast.warning(`Deleted, but the files were not restored: ${undone.skipped}`);
    else toast.success(`Deleted. Folder restored: ${undoneText(undone)}`);
  });
}

export async function switchBranch(conversationId: string, messageId: string) {
  if (get().streaming) return;
  await guard(async () => setConversation(await api<ConvView>(`/conversations/${conversationId}/leaf`, 'PUT', { messageId })));
}
