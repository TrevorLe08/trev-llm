import type { Round, ToolCall } from '../types.ts';

// How a tool call reads in the steps of a reply: "Edited src/a.cpp +3 −1", "Searched "foo"", "Ran g++ main.cpp".
// `file`: the target is a file, shown with its icon. `kind` groups calls for the summary line of a reply's steps.
export type ToolKind = 'read' | 'list' | 'search' | 'edit' | 'run' | 'plan' | 'other';
export interface ToolAction {
  kind: ToolKind;
  verb: string;
  target: string;
  file?: boolean;
  noun?: 'chat' | 'note' | 'guide' | 'page' | 'picture' | 'video' | 'setup'; // what the summary counts it as, instead of a file
  add?: number;
  del?: number;
  lines?: string; // the lines read, "#L1-29"
}

export const argsOf = (c: Pick<ToolCall, 'args'>): Record<string, unknown> => {
  try {
    return JSON.parse(c.args) ?? {};
  } catch {
    return {};
  }
};
const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));
const lineCount = (s: string) => (s ? s.replace(/\r?\n$/, '').split(/\r?\n/).length : 0);

// Lines added and removed by replacing `a` with `b`, not counting the lines both keep at the start and the end.
export function lineDiff(a: string, b: string) {
  const x = a ? a.split(/\r?\n/) : [];
  const y = b ? b.split(/\r?\n/) : [];
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let end = 0;
  while (end < x.length - start && end < y.length - start && x[x.length - 1 - end] === y[y.length - 1 - end]) end++;
  return { add: y.length - start - end, del: x.length - start - end };
}

// A whole file or note written: what the server measured against the old text when it replaced one ("(+14 −2 lines)",
// server agent/tools.ts lineChange), else every line it wrote is new.
const written = (c: ToolCall, a: Record<string, unknown>) => {
  const m = /\(\+(\d+) −(\d+) lines\)/.exec(c.result ?? '');
  return m ? { add: +m[1], del: +m[2] } : { add: lineCount(str(a.content)) };
};

// What the model wrote between its tool calls, as plain words beside its thinking: a ```ui block drawn there (a small model
// wraps even "drawing it now…" in one) gives its text, or nothing.
export function stepText(content: string) {
  return content
    .replace(/```ui\s*\n([\s\S]*?)```/g, (_, json: string) => {
      try {
        const v = JSON.parse(json) as { text?: unknown; title?: unknown };
        return typeof v.text === 'string' ? v.text : typeof v.title === 'string' ? v.title : '';
      } catch {
        return '';
      }
    })
    .trim();
}

// todo_write's checklist as the call is kept: the server puts the whole list in a done call's args (agent/tools.ts
// todoList), so a move like {"advance": true} is resolved already. Older calls: {text, done}, or the name `items`.
// null: no list in it (a move still running, or one that failed).
// waiting: paused on something slow (a background command, a subagent), `note` saying what
export type TodoStep = { text: string; status: 'pending' | 'in_progress' | 'waiting' | 'completed' | 'cancelled'; note?: string };
const STEP: TodoStep['status'][] = ['pending', 'in_progress', 'waiting', 'completed', 'cancelled'];
export function todoOf(c: ToolCall): TodoStep[] | null {
  if (c.name !== 'todo_write' || c.status === 'error' || c.status === 'denied') return null;
  const a = argsOf(c);
  const list = a.todos ?? a.items;
  if (!Array.isArray(list)) return null;
  return (list as Record<string, unknown>[])
    .map((i): TodoStep => ({ text: str(i?.text).trim(), status: STEP.includes(i?.status as TodoStep['status']) ? (i.status as TodoStep['status']) : i?.done === true ? 'completed' : 'pending', ...(str(i?.note).trim() ? { note: str(i?.note).trim() } : {}) }))
    .filter((i) => i.text);
}
// The reply's checklist now: its latest todo_write that holds a list
export const latestTodo = (calls: ToolCall[]) => calls.filter((c) => c.name === 'todo_write').map(todoOf).findLast((l) => !!l?.length) ?? null;

export type StepItem =
  | { kind: 'said'; text: string; round: number; index: number }
  | { kind: 'think'; text: string; ms?: number; start?: number; round: number }
  | { kind: 'call'; call: ToolCall; round: number };

export type LiveSegment =
  | { kind: 'work'; key: string; items: StepItem[]; calls: ToolCall[] }
  | { kind: 'note'; key: string; text: string; round: number }
  | { kind: 'said'; key: string; text: string; round: number }; // what the user told the run: outside the folded steps

function workKey(first: StepItem) {
  const suffix = first.kind === 'call' ? first.call.id : first.kind === 'said' ? String(first.index) : '0';
  return `work-${first.round}-${first.kind}-${suffix}`;
}

// Splits a live tool-using reply into alternating work segments (thinking + tool calls) and standalone progress notes
// written between tool calls, so live notes can appear outside the work card while keeping chronological order.
export function splitLiveSteps(rounds: Round[], perRound: boolean): LiveSegment[] {
  const segments: LiveSegment[] = [];
  let items: StepItem[] = [];
  let calls: ToolCall[] = [];

  const flush = () => {
    if (!items.length) return;
    segments.push({ kind: 'work', key: workKey(items[0]), items, calls });
    items = [];
    calls = [];
  };

  for (let i = 0; i < rounds.length; i++) {
    const r = rounds[i];
    if (r.said?.length) {
      flush();
      for (let n = 0; n < r.said.length; n++) segments.push({ kind: 'said', key: `said-${i}-${n}`, text: r.said[n], round: i });
    }
    if (perRound && r.reasoning) {
      items.push({ kind: 'think', text: r.reasoning, ms: r.thinkMs, start: r.thinkStart, round: i });
    }
    const note = stepText(r.content);
    if (note) {
      flush();
      segments.push({ kind: 'note', key: `note-${i}`, text: note, round: i });
    }
    for (const call of r.calls) {
      items.push({ kind: 'call', call, round: i });
      calls.push(call);
    }
  }
  flush();
  return segments;
}

// a zoom's part as it was asked: "[600, 40, 300, 120]"
const zoomAt = (z: unknown) => `[${(Array.isArray(z) ? z : [z]).map(str).join(', ')}]`;

// A browser step with the description the agent gave it: "Using browser · Try W to walk forward".
export const browserBusy = (c: ToolCall) => c.status === 'running' || c.status === 'pending';
export const hasBrowserCall = (c: ToolCall) =>
  c.name.startsWith('browser_') ||
  (c.sub?.mode === 'browser' && (c.status === 'running' || c.status === 'pending')) ||
  !!c.sub?.steps?.some((sc) => sc.name.startsWith('browser_'));

export const flattenBrowserCalls = (calls: ToolCall[]): ToolCall[] =>
  calls.flatMap((c) => (c.sub?.steps?.length ? c.sub.steps.filter((sc) => sc.name.startsWith('browser_')) : c.name.startsWith('browser_') ? [c] : []));

export const lastShotOf = (calls: ToolCall[]): string | undefined =>
  calls.flatMap((c) => (c.sub?.steps?.length ? [...c.sub.steps, c] : [c])).findLast((c) => c.shot)?.shot;
function browserStep(c: ToolCall, plain: ToolAction): ToolAction {
  const said = str(argsOf(c).description).trim();
  return said ? { kind: plain.kind, noun: plain.noun, verb: browserBusy(c) ? 'Using browser ·' : 'Browser ·', target: said } : plain;
}

export function toolAction(c: ToolCall): ToolAction {
  const a = argsOf(c);
  switch (c.name) {
    case 'ws_read': {
      // the lines it got, from its result's last line "[lines 1-29 of 120…]" (server agent/tools.ts)
      const got = /\[lines (\d+)-(\d+) of \d+/.exec(c.result ?? '');
      return { kind: 'read', verb: 'Read', target: str(a.path), file: true, ...(got && { lines: got[1] === got[2] ? `#L${got[1]}` : `#L${got[1]}-${got[2]}` }) };
    }
    case 'project_read':
    case 'source_read':
    case 'project_view_image':
      return { kind: 'read', verb: c.name === 'project_view_image' ? 'Viewed' : 'Read', target: str(a.path ?? a.name), file: true };
    case 'source_view_page':
      return { kind: 'read', verb: 'Viewed', target: `${str(a.name)}${a.page ? ` p.${str(a.page)}` : ''}`, file: true };
    case 'source_clip':
      return { kind: 'read', verb: 'Clipped', target: `${str(a.name)}${a.page ? ` p.${str(a.page)}` : ''}`, file: true };
    case 'ws_list':
    case 'project_list':
      return { kind: 'list', verb: 'Listed', target: str(a.path ?? a.folder) || 'the files' };
    case 'ws_search':
    case 'project_search':
    case 'source_search':
      return { kind: 'search', verb: 'Searched', target: `"${str(a.query)}"` };
    case 'ws_edit':
    case 'project_replace': { // a piece of a file the AI wrote in a Trev, as ws_edit
      if (Array.isArray(a.edits)) {
        let add = 0;
        let del = 0;
        for (const item of a.edits) {
          const e = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
          const d = lineDiff(str(e.old_str), str(e.new_str));
          add += d.add;
          del += d.del;
        }
        return { kind: 'edit', verb: 'Edited', target: str(a.path), file: true, add, del };
      }
      return { kind: 'edit', verb: 'Edited', target: str(a.path), file: true, ...lineDiff(str(a.old_str), str(a.new_str)) };
    }
    case 'ws_delete':
      return { kind: 'edit', verb: 'Deleted', target: str(a.path), file: true };
    case 'ws_move':
      return { kind: 'edit', verb: 'Moved', target: `${str(a.from)} → ${str(a.to)}`, file: true };
    case 'ws_write':
    case 'project_create_file':
    case 'create_file':
      return { kind: 'edit', verb: c.result?.startsWith('Replaced') ? 'Wrote' : 'Created', target: str(a.path ?? a.name), file: true, ...written(c, a) };
    case 'project_edit_file': // one section of a file the AI wrote in a Trev (server chat/projects.ts)
      return { kind: 'edit', verb: a.section ? `Edited "${str(a.section)}" in` : 'Edited', target: str(a.path), file: true, add: lineCount(str(a.content)) };
    case 'image_create': { // its prompt shows under the line (tool-view.ts); the file's name only once there is a file
      // a generation's agent names pictures to draw from by #id: a new picture, not a change
      const change = a.edit || (Array.isArray(a.from) && a.from.some((x) => !/^#?[0-9a-f]{8}$/i.test(str(x).trim())));
      return { kind: 'edit', verb: c.file ? (change ? 'Edited' : 'Drew') : change ? 'Editing a picture' : 'Drawing a picture', target: c.file?.path ?? '', ...(c.file && { file: true }), noun: 'picture' };
    }
    case 'video_create':
      return { kind: 'edit', verb: c.file ? 'Made' : 'Making a video', target: c.file?.path ?? '', ...(c.file && { file: true }), noun: 'video' };
    case 'board_look': // a generation's agent looks at a picture of its board
      return { kind: 'read', verb: 'Looked at', target: str(a.id), noun: 'picture' };
    case 'board_note':
      return { kind: 'edit', verb: 'Updated', target: 'NOTES.md', noun: 'note', file: true };
    case 'board_move':
      return { kind: 'other', verb: 'Moved', target: `${some(Array.isArray(a.ids) ? a.ids.length : 1, 'item')} ${a.folder ? `to "${str(a.folder)}"` : 'out of the folder'}` };
    case 'notebook_create_note':
      return { kind: 'edit', verb: 'Created note', target: str(a.name ?? a.title), add: lineCount(str(a.content)) };
    case 'run_command': // background: it was started and left running (server agent/background.ts)
      return { kind: 'run', verb: a.background === true || a.background === 'true' ? 'Started' : 'Ran', target: str(a.command) };
    case 'app_smoke_run':
      return { kind: 'run', verb: 'Smoke-tested', target: str(a.command) };
    case 'command_output':
      return { kind: 'other', verb: 'Read the output of', target: str(a.id) || 'the background commands' };
    case 'command_stop':
      return { kind: 'other', verb: 'Stopped', target: str(a.id) };
    case 'command_remove':
      return { kind: 'other', verb: 'Removed command', target: str(a.id) || (a.cleanup ? `${str(a.cleanup)} commands` : '') };
    case 'command_wait': // the run waits on it, then goes on by itself (server agent/waits.ts)
      return { kind: 'other', verb: 'Waited for', target: [str(a.id), a.until && `until "${str(a.until)}"`].filter(Boolean).join(' ') };
    // an agent's way to the web (server agent/web.ts)
    case 'web_fetch':
      return { kind: 'read', verb: 'Read page', target: str(a.url), noun: 'page' };
    case 'web_search':
      return { kind: 'search', verb: 'Searched the web for', target: `"${str(a.query)}"` };
    // an agent's hands on a local page (server agent/browser.ts): the step's own description when it gave one, else what
    // the result says it did (a click's and a typing's result starts with what it was on)
    case 'browser_open':
      if (!a.url && a.tab) return browserStep(c, a.tab === 'list' ? { kind: 'read', verb: 'Listed the tabs of', target: 'the browser' } : { kind: 'other', verb: a.tab === 'close' ? 'Closed' : 'Went to', target: a.tab === 'close' ? 'the tab' : `tab ${str(a.tab)}` });
      if (!a.url) return browserStep(c, { kind: 'other', verb: 'Resized the page to', target: a.device ? str(a.device) : `${str(a.width)}×${str(a.height)}` });
      return browserStep(c, { kind: 'read', verb: 'Opened page', target: str(a.url), noun: 'page' });
    case 'browser_snapshot':
      return browserStep(c, { kind: 'read', verb: a.zoom ? 'Zoomed into' : a.look === true ? 'Looked at' : 'Read', target: a.zoom ? `the open page ${zoomAt(a.zoom)}` : 'the open page', noun: 'page' });
    case 'ui_format': // a model on this computer reads the shapes of the blocks it is about to draw (server chat/ui-blocks.ts)
      return { kind: 'read', verb: 'Read the layout of', target: Array.isArray(a.types) ? a.types.map(str).join(', ') : 'a block', noun: 'setup' };
    case 'mcp_schema': // its name in older chats
    case 'tool_schema': // the arguments of tools sent as a name and a line (server tools/index.ts slimTools)
      return { kind: 'read', verb: 'Loaded tools', target: Array.isArray(a.tools) ? a.tools.map(str).join(', ') : '', noun: 'setup' }; // not a file it read
    case 'browser_find':
      return browserStep(c, { kind: 'search', verb: 'Found on page', target: `"${str(a.text)}"` });
    case 'browser_inspect':
      return browserStep(c, { kind: 'read', verb: a.kind === 'network' ? 'Checked the requests of' : 'Checked the console of', target: 'the open page', noun: 'page' });
    case 'screenshot': // zoom: a part up close (server agent/zoom.ts)
      return { kind: 'read', verb: a.zoom ? 'Zoomed into' : 'Took a picture of', target: `${str(a.target)}${a.zoom ? ` ${zoomAt(a.zoom)}` : ''}` };
    case 'browser_click':
      return browserStep(c, { kind: 'other', verb: 'Clicked', target: /^Clicked "(.*)"\./.exec(c.result ?? '')?.[1] ?? (a.ref === undefined ? `at ${str(a.x)}, ${str(a.y)}` : `[${str(a.ref)}]`) });
    case 'browser_drag':
      return browserStep(c, { kind: 'other', verb: 'Dragged', target: /^Dragged (.*)\./.exec(c.result ?? '')?.[1] ?? `by ${str(a.dx)}, ${str(a.dy)}` });
    case 'browser_type':
      return browserStep(c, { kind: 'other', verb: `Typed "${str(a.text)}" in`, target: /^Typed in "(.*)"\./.exec(c.result ?? '')?.[1] ?? `[${str(a.ref)}]` });
    case 'browser_press':
      return browserStep(c, { kind: 'other', verb: 'Pressed', target: str(a.keys) });
    // browser_scroll, browser_resize: tools of older runs, still shown in their chats
    case 'browser_scroll':
      return browserStep(c, { kind: 'other', verb: 'Scrolled', target: /^Scrolled (.*)\./.exec(c.result ?? '')?.[1] ?? 'the page' });
    case 'browser_resize':
      return browserStep(c, { kind: 'other', verb: 'Resized the page to', target: a.device ? str(a.device) : `${str(a.width)}×${str(a.height)}` });
    case 'browser_batch':
      return browserStep(c, { kind: 'other', verb: 'Ran browser actions', target: Array.isArray(a.actions) ? `${a.actions.length} steps` : 'batch' });
    case 'sub_agent': // a helper with its own context (server agent/sub.ts)
      return c.sub?.mode === 'browser' || a.mode === 'browser'
        ? { kind: 'other', verb: a.continue ? `Followed up with browser subagent ${str(a.continue)}` : 'Browser subagent', target: str(a.role) || str(a.task) }
        : { kind: 'other', verb: a.continue ? `Followed up with subagent ${str(a.continue)}` : 'Asked a subagent', target: str(a.task) };
    case 'sub_agent_wait':
      return { kind: 'other', verb: c.status === 'running' ? 'Waiting for subagents' : 'Waited for subagents', target: '' };
    case 'sub_agent_close':
      return { kind: 'other', verb: 'Closed subagents', target: Array.isArray(a.ids) ? a.ids.map(str).join(', ') : a.cleanup ? `${str(a.cleanup)} subagents` : '' };
    case 'skill_run':
      return { kind: 'run', verb: `Ran script of skill ${str(a.skill)}`, target: [a.script, ...(Array.isArray(a.args) ? a.args : [])].map(str).join(' ') };
    case 'skill_read':
      return { kind: 'read', verb: `Read skill ${str(a.skill)}`, target: str(a.path) || 'SKILL.md', file: true };
    case 'todo_write': {
      const list = todoOf(c);
      if (!list) return { kind: 'plan', verb: 'Updated the plan', target: '' };
      const done = list.filter((i) => i.status === 'completed').length;
      const cancelled = list.filter((i) => i.status === 'cancelled').length;
      return { kind: 'plan', verb: 'Updated the plan', target: `${done}/${list.length} steps${cancelled ? ` (${cancelled} cancelled)` : ''}` };
    }
    case 'exit_plan_mode':
      return { kind: 'plan', verb: 'Exited plan mode', target: '' };
    case 'enter_plan_mode':
      return { kind: 'plan', verb: 'Returned to planner', target: '' };
    case 'studio_create':
      return { kind: 'other', verb: 'Made', target: str(a.kind) };
    // an agent's notebook tools (server agent/notebooks.ts)
    case 'nb_overview':
      return { kind: 'list', verb: 'Looked over', target: a.notebook ? str(a.notebook) : 'the notebooks' };
    case 'nb_read':
      if (a.chat) return { kind: 'read', verb: 'Read chat', target: str(a.chat), noun: 'chat' };
      if (a.item) return { kind: 'read', verb: 'Read Studio item', target: str(a.item) };
      if (a.outline === true) return { kind: 'read', verb: 'Mapped', target: str(a.source), file: true };
      return { kind: 'read', verb: 'Read', target: `${str(a.source)}${a.page ? ` p.${str(a.page)}` : ''}`, file: true };
    // nb_chat, nb_outline, app_set_icon: tools of older runs (now nb_read with chat or outline), still shown in their chats
    case 'nb_chat':
      return { kind: 'read', verb: 'Read chat', target: str(a.chat), noun: 'chat' };
    case 'nb_outline':
      return { kind: 'read', verb: 'Mapped', target: str(a.source), file: true };
    case 'nb_search':
      return { kind: 'search', verb: 'Searched', target: `"${str(a.query)}" in ${str(a.source || a.notebook)}` };
    case 'nb_note':
      return { kind: 'edit', verb: 'Wrote note', target: str(a.name ?? a.title), noun: 'note', ...written(c, a) };
    case 'nb_note_edit':
      return { kind: 'edit', verb: 'Edited note', target: str(a.note), noun: 'note', ...lineDiff(str(a.old_str), str(a.new_str)) };
    case 'nb_find_sources':
      return { kind: 'search', verb: 'Found sources for', target: `${str(a.notebook)}: "${str(a.query)}"` };
    case 'nb_add_source': {
      const urls = [a.urls, a.url].flat().filter(Boolean).map(str);
      if (!a.path && urls.length) return { kind: 'edit', verb: `Added to ${str(a.notebook)}`, target: urls.length === 1 ? urls[0] : `${urls.length} web pages` };
      return { kind: 'edit', verb: `Added to ${str(a.notebook)}`, target: str(a.path), file: true };
    }
    case 'nb_tick':
      return { kind: 'other', verb: a.ticked ? 'Ticked' : 'Unticked', target: (Array.isArray(a.sources) ? a.sources : [a.sources]).map(str).join(', ') };
    case 'nb_create':
      return { kind: 'other', verb: 'Created notebook', target: str(a.name) };
    case 'nb_studio':
      return { kind: 'other', verb: `Made ${str(a.kind)} in`, target: str(a.notebook) };
    // an agent's tools over the app itself (server agent/app.ts)
    case 'app_overview':
      return { kind: 'list', verb: 'Looked over', target: 'the app' };
    case 'app_help':
      return { kind: 'read', verb: 'Read help', target: str(a.guide), noun: 'guide' };
    case 'app_set_icon':
      return { kind: 'other', verb: `Set the icon of ${a.kind === 'trev' ? 'Trev' : 'notebook'}`, target: `${str(a.name)} to ${str(a.icon) || 'the default'}` };
    case 'ask_user':
      return { kind: 'other', verb: 'Asked', target: str(a.question ?? (Array.isArray(a.questions) ? (a.questions[0] as { question?: unknown })?.question : '')) };
    case 'finish':
      return { kind: 'other', verb: 'Finished', target: '' };
  }
  const m = /^mcp__(.+?)__(.+)$/.exec(c.name);
  return { kind: 'other', verb: m ? `${m[1]} › ${m[2]}` : c.name, target: '' };
}

/** Concise human-readable summary of a tool call for desktop/browser approval notifications. */
export function toolNotifyBody(c: ToolCall): string {
  if (c.name === 'run_command' || c.name === 'app_smoke_run') {
    const a = argsOf(c);
    const cmd = str(a.command).trim();
    const desc = str(a.description).trim();
    const fallback = c.name === 'app_smoke_run' ? 'Smoke-test program' : a.background === true || a.background === 'true' ? 'Start command' : 'Run command';
    return desc && cmd ? `${desc}: ${cmd}` : cmd || fallback;
  }
  const act = toolAction(c);
  if (isMaking(c)) return `${act.verb}: ${promptStart(c)}`;
  return [act.verb, act.target].filter(Boolean).join(' ').trim() || c.name;
}

const some = (n: number, one: string, many = `${one}s`) => (n === 1 ? `a ${one}` : `${n} ${many}`);

// What the AI asked a picture or video model to make, in its own words.
export const isMaking = (c: ToolCall) => c.name === 'image_create' || c.name === 'video_create';
// The first words of its prompt, for a question or a notification: the whole one is a hundred words.
export function promptStart(c: ToolCall) {
  const s = str(argsOf(c).prompt).replace(/\s+/g, ' ').trim();
  return s.length > 60 ? `${s.slice(0, 60).trimEnd()}…` : s;
}

// One line for all the calls of a reply: "Read 2 files, searched code, ran a command, 1 failed", and the lines
// its finished edits added and removed.
export function stepsSummary(calls: ToolCall[]) {
  const acts = calls.map((c) => ({ c, a: toolAction(c) }));
  const of = (k: ToolKind) => acts.filter((x) => x.a.kind === k);
  // distinct targets of a kind that are files (noun 'file') or chats or notes
  const count = (k: ToolKind, noun?: ToolAction['noun']) =>
    new Set(
      of(k)
        .filter((x) => x.a.noun === noun)
        .map((x) => x.a.target),
    ).size;
  const searches = of('search').length;
  const others = of('other').filter((x) => !['finish', 'ask_user', 'sub_agent', 'sub_agent_close', 'sub_agent_wait'].includes(x.c.name)).length;
  const subs = new Set(calls.filter((c) => c.name === 'sub_agent').map((c) => c.sub?.id ?? c.id)).size; // a follow-up is the same one
  const parts = [
    count('read') && `read ${some(count('read'), 'file')}`,
    count('read', 'chat') && `read ${some(count('read', 'chat'), 'chat')}`,
    count('read', 'guide') && `read ${some(count('read', 'guide'), 'help guide')}`,
    count('read', 'page') && `read ${some(count('read', 'page'), 'web page')}`,
    count('read', 'picture') && `looked at ${some(count('read', 'picture'), 'picture')}`,
    searches && (searches === 1 ? 'searched once' : `searched ${searches} times`),
    of('list').some((x) => x.c.name === 'nb_overview') && 'looked over the notebooks',
    of('list').some((x) => x.c.name === 'app_overview') && 'looked over the app',
    of('list').some((x) => !/^(nb|app)_overview$/.test(x.c.name)) && 'listed files',
    count('edit') && `changed ${some(count('edit'), 'file')}`,
    ...(['picture', 'video'] as const).flatMap((noun) => {
      const all = of('edit').filter((x) => x.a.noun === noun);
      const made = all.filter((x) => x.c.file).length;
      const now = all.filter((x) => x.c.status === 'running' || x.c.status === 'pending').length;
      return [made && `made ${some(made, noun)}`, now && `${noun === 'picture' ? 'drawing' : 'making'} ${some(now, noun)}`];
    }),
    count('edit', 'note') && `wrote ${some(count('edit', 'note'), 'note')}`,
    of('run').length && `ran ${some(of('run').length, 'command')}`,
    of('plan').length && 'planned',
    subs && `asked ${some(subs, 'subagent')}`,
    others && `used ${some(others, 'tool')}`,
    acts.some((x) => x.c.name === 'ask_user') && 'asked you',
  ].filter((p): p is string => !!p);
  const failed = calls.filter((c) => c.status === 'error').length;
  if (failed) parts.push(`${failed} failed`);
  const text = parts.join(', ');
  const done = acts.filter((x) => x.c.status === 'done');
  return {
    text: text ? text[0].toUpperCase() + text.slice(1) : 'Worked',
    add: done.reduce((n, x) => n + (x.a.add ?? 0), 0),
    del: done.reduce((n, x) => n + (x.a.del ?? 0), 0),
  };
}
