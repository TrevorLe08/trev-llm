import { api, sse } from '@/api/client.ts';
import { conversationQuery, queryClient, refreshAgentProjects, refreshConversations, setConversation } from '@/api/queries.ts';
import { isLocal, isOnline } from '@/api/network.ts';
import type { AgentOptions, ConvView, Round, Stats, ToolCall } from '@/types.ts';
import { effortOf } from '@/types.ts';
import { estTokens } from '@/lib/tokens.ts';
import { get, guard, set, showError } from '@/state/store.ts';
import { AUTO, currentProvider, loadModels, selectedModel } from '@/state/models.ts';
import { askToNotify, notifyAgent } from '@/lib/notify.ts';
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

async function stream(path: string, body: object) {
  if (get().streaming || following) return; // one reply at a time: a double click on Send would start two
  const { providerId, model, toolsEnabled, overview, searchFirst, shareProfile, shareWithCloud, profile, effort, agentEffort, style, intelligentUi } = get();
  if (!model) return showError('No model selected');
  const p = currentProvider();
  if (!isOnline() && !isLocal(p)) return showError(`No internet connection: ${p?.name ?? 'this provider'} can't be reached. Local models (llama.cpp) still work.`);
  // Who you are goes to local models only, unless allowed in Settings → Privacy.
  const personal = isLocal(p) || shareWithCloud;
  const user = shareProfile && personal ? { name: profile.name, bio: profile.bio } : undefined; // email stays in the browser
  // the server fits it to the model that answers (Auto's pick too)
  // (the slider's levels: chats up to high, agent runs up to ultra; the server uses the one for this conversation)
  const thinks = model === AUTO || !!selectedModel()?.reasoning?.length;
  // a chat with Auto and no level picked sends none: the decision model picks it per message (server: Medium without one)
  const levels = thinks ? { ...(model === AUTO && !effort ? {} : { effort: effortOf(effort, false) }), agentEffort: effortOf(agentEffort, true) } : {};
  await follow(path, { providerId, model, tools: toolsEnabled, overview, searchFirst, ui: intelligentUi, user, ...levels, style, ...body }); // prompt + params: the server uses the model's saved settings
}

// Re-attaches to a reply the server is still generating (after a reload, or coming back to that chat).
export async function resume(conversationId: string, messageId: string) {
  // `streaming` is only set once the stream's first event arrives, so a second call before that (React runs effects
  // twice in development, a reload races a send) would follow the same reply twice and write every piece twice.
  if (get().streaming || following) return;
  // It may have finished in between: then just load the final state.
  await follow(`/messages/${messageId}/stream`, null, () => void queryClient.invalidateQueries({ queryKey: conversationQuery(conversationId).queryKey }));
}

let following = false; // a stream is open (set before its first event arrives)

// Reads a reply's event stream into the store. With a body it starts the reply; without, it follows one already running.
async function follow(path: string, body: object | null, onFail: (message: string) => void = showError) {
  const ac = new AbortController();
  abort = ac;
  following = true;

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
      waiting.push(() => (clearTimeout(late), done()));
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
          return { streaming: { ...s.streaming, phase: { label: data.label, key: data.key, at: since } } };
        });
        // the model is writing a tool call (generate.ts `writing`): its thinking is over
        if (String(data.key ?? '').startsWith('call:')) lastRound((r) => ({ ...r, thinkMs: r.thinkMs ?? (r.thinkStart !== undefined ? at - r.thinkStart : undefined) }));
      } else if (event === 'tool') {
        clearPhase();
        const call = data as ToolCall;
        // the AI started a Studio output from a notebook chat: show it in Studio now (it then polls itself until done)
        if (call.name === 'studio_create' && call.status === 'done') void queryClient.invalidateQueries({ queryKey: ['studio'] });
        // …or saved a note: it shows in Sources at once
        if (call.name === 'notebook_create_note' && call.status === 'done') void queryClient.invalidateQueries({ queryKey: ['notebook'] });
        // an agent changed a notebook (a note, a source, a new notebook, a Studio item): its pages show it at once
        if (/^nb_(note|note_edit|add_source|tick|create|studio)$/.test(call.name) && call.status === 'done') for (const key of ['notebook', 'notebooks', 'studio']) void queryClient.invalidateQueries({ queryKey: [key] });
        const run = get().streaming?.conversationId;
        const pendingSub = call.sub?.steps.find((s) => s.status === 'pending');
        if ((call.status === 'pending' || pendingSub) && run && queryClient.getQueryData(conversationQuery(run).queryKey)?.conversation.agent_dir != null) {
          const target = pendingSub ?? call;
          notifyAgent('Agent: waiting for your approval', `${target.name} ${target.args}`);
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
        lastRound(
          (r) => ({
            ...r,
            thinkMs: r.thinkMs ?? (r.thinkStart !== undefined ? at - r.thinkStart : undefined), // a tool call also ends thinking
            calls: r.calls.some((c) => c.id === call.id) ? r.calls.map((c) => (c.id === call.id ? call : c)) : [...r.calls, call],
          }),
          '',
          grow,
        );
      } else if (event === 'round') set((s) => (s.streaming ? { streaming: { ...s.streaming, rounds: [...s.streaming.rounds, { content: '', calls: [] }] } } : {}));
      else if (event === 'context') set((s) => (s.streaming ? { streaming: { ...s.streaming, ctx: data as Stats, live: 0 } } : {}));
      else if (event === 'model') set((s) => (s.streaming ? { streaming: { ...s.streaming, model: data.model, effort: data.effort } } : {}));
      else if (event === 'said') lastRound((r) => ({ ...r, said: [...(r.said ?? []), data.text] }));
      else if (event === 'error') showError(data.message);
      else if (event === 'done' && data) {
        setConversation(data); // null: the chat was deleted meanwhile
        // the AI may have created files in the project
        if (data.conversation.project_id) void queryClient.invalidateQueries({ queryKey: ['project', data.conversation.project_id] });
        const end = (data as ConvView).messages.at(-1);
        if (data.conversation.agent_dir != null && end?.role === 'assistant') notifyAgent(end.stats?.finishReason === 'ask' ? 'Agent: it asked you a question' : 'Agent: the run ended', end.content);
      }
    });
  } catch (e) {
    if (!ac.signal.aborted) onFail((e as Error).message);
  } finally {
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
    set({ streaming: null });
    abort = null;
    following = false;
    void refreshConversations();
    void loadModels(); // model error flags may have changed, and so may what llama.cpp has loaded
  }
}

// Stop happens on the server (the reply keeps running when this page goes away); the stream then ends with `done`.
// Only if the server can't be reached is the local stream cut.
export async function stop() {
  const st = get().streaming;
  if (st)
    await api(`/messages/${st.id}/stop`, 'POST').catch(() => {
      abort?.abort();
      showError('Could not reach the server to stop the reply: it may still be running there.');
    });
}

// A message to the agent run being written, without stopping it: it shows in the steps once the run takes it in.
export async function say(content: string) {
  const st = get().streaming;
  if (st) await guard(() => api(`/messages/${st.id}/say`, 'POST', { content }));
}

// Answers a pending tool call; the server is waiting on it inside the open stream.
export async function decideTool(messageId: string, callId: string, decision: 'allow' | 'always' | 'deny') {
  await guard(() => api('/tool-calls/decide', 'POST', { messageId, callId, decision }));
}

// Without a conversation, creates one first (inside `projectId` if given) and reports its id (the caller moves the URL there).
export async function send(
  conversationId: string | undefined,
  content: string,
  attachmentIds: string[],
  onCreated?: (id: string) => void,
  projectId?: string,
  notebookId?: string,
  agentDir?: string,
  agent?: AgentOptions,
  agentProjectId?: string,
) {
  let id = conversationId;
  if (agentDir !== undefined || agentProjectId !== undefined) askToNotify(); // an agent run takes a while: say when it ends or waits, if the user lets us
  if (!id) {
    // agentDir '': an agent run with no folder, in the app only
    const v = await guard(() =>
      api<ConvView>('/conversations', 'POST', {
        projectId,
        notebookId,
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
  await stream(`/conversations/${id}/messages`, { content, attachmentIds });
}

export async function deleteAgentProject(id: string) {
  await guard(async () => {
    await api(`/agent-projects/${id}`, 'DELETE');
    await Promise.all([refreshAgentProjects(), refreshConversations()]);
  });
}

export const regenerate = (messageId: string) => stream(`/messages/${messageId}/regenerate`, {});

// /compact [instructions]: the model summarizes the chat; later replies send the summary instead of the messages before it.
export const compact = (conversationId: string, instructions: string) => stream(`/conversations/${conversationId}/compact`, { instructions });

export const editAndSend = (messageId: string, content: string, attachmentIds: string[]) =>
  stream(`/messages/${messageId}/edit`, { content, attachmentIds });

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
