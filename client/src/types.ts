export type ProviderCategory = 'local' | 'cloud' | 'paid';

export interface PaidGuard {
  unrestricted: boolean;
  manualOnly: boolean;
  dailyTokenLimit: number;
  agentDefaultMaxSteps: number;
  agentDefaultMaxTokens: number;
  largePromptThreshold: number;
  burstPerMinute: number;
  consecutiveToolErrors: number;
}

export interface ProviderDailyUsage {
  used: number;
  limit: number;
  ratio: number;
}

export interface Provider {
  id: string;
  name: string;
  kind: 'openai' | 'anthropic' | 'gemini' | 'llamacpp' | 'sdcpp'; // the API it speaks (anthropic: Anthropic-compatible, gemini: Google SDK); llamacpp, sdcpp: run by this app, no address/key
  base_url: string;
  hasKey: boolean;
  location: 'local' | 'cloud'; // local: runs on this computer, prompts never leave it
  category: ProviderCategory; // grouping in Settings: local, cloud (gateways/Colab/tunnels), or paid (commercial APIs)
  guard?: PaidGuard | null;
  dailyUsage?: ProviderDailyUsage | null;
  icon: string; // picked by the user: "lobe:<logo>" or an emoji; '' = guessed from the name (lib/model-icons.ts)
}

// Notebook search by meaning (Roles page, Embedding): the model in use and how far its vectors have got.
export interface EmbedStatus {
  choice: { providerId: string; model: string; custom?: { api: 'openai' | 'gemini'; baseUrl: string; apiKey: string; hasKey?: boolean } } | null; // custom: an endpoint typed on the tab (components/models/ModelPicker.tsx)
  passages: number; // of notebook sources read so far
  embedded: number; // of those, with a vector from this model
  unindexed: number; // sources no question has read yet
  running: boolean;
  error: string;
  stored: { providerId: string; model: string; count: number; bytes: number; inUse: boolean }[]; // vectors kept, per model that made them
}

export interface ModelInfo {
  id: string;
  type?: string;
  name?: string;
  params?: string | null;
  quant?: string | null;
  sizeBytes?: number;
  format?: string | null;
  vision?: boolean;
  maxContext?: number | null;
  loaded: { id: string; contextLength?: number }[];
  state?: string; // llama.cpp: unloaded | loading | loaded | sleeping | downloading | incomplete | failed
  starred?: boolean; // favourite: listed first, preferred by Auto
  hidden?: boolean; // left out of the model pickers and Auto; still listed on the provider's Models tab
  icon?: string; // picked by the user: "lobe:<logo>" or an emoji; absent = guessed from the name (lib/model-icons.ts)
  error?: { at: number; status?: number; label: string; message: string }; // last error this model answered with
  reasoning?: Effort[]; // reasoning_effort values it takes; absent = no reasoning control
  price?: { input: number; cached: number | null; output: number }; // USD per million tokens, when the provider lists it (OpenRouter)
  custom?: boolean; // added manually by the user for proxies lacking /models
}

// Lowest to highest, as the server has them (models/providers.ts). 'ultra' (Ultracode) is the agent's step above max.
export const EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const;
export type Effort = (typeof EFFORTS)[number];
export const EFFORT_LABEL: Record<Effort, string> = { none: 'Off', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultracode' };
export const PLAN_EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export const CHAT_LEVELS: Effort[] = ['low', 'medium', 'high'];
export const AGENT_LEVELS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
// The level kept for a mode; anything else saved earlier ('' = model default, 'none' = off) starts at its middle.
export const effortOf = (e: Effort | '', agent: boolean): Effort => ((agent ? AGENT_LEVELS : CHAT_LEVELS).includes(e as Effort) ? (e as Effort) : agent ? 'high' : 'medium');
// Same rule as the server's capEffort: the highest level the model takes at or below the one picked, else its lowest.
export const capEffort = (ok: Effort[], e: Effort) => ok.findLast((x) => EFFORTS.indexOf(x) <= EFFORTS.indexOf(e)) ?? ok[0];

export interface Params {
  temperature?: number;
  top_p?: number;
  top_k?: number;
  min_p?: number;
  repeat_penalty?: number;
  max_tokens?: number;
  seed?: number;
  presence_penalty?: number;
  frequency_penalty?: number;
  stop?: string[];
  json_schema?: string;
  reasoning_effort?: 'none' | 'low' | 'medium' | 'high';
  auto_compact_pct?: number;
}

export interface OcrStatus {
  status: 'queued' | 'running' | 'done' | 'error';
  error: string | null;
  done: number;
  total: number;
  low: number;
  vision?: { status: 'running' | 'error'; done: number; total: number; error: string | null };
}

export interface Attachment {
  id: string;
  name: string;
  mime: string;
  ocr?: boolean;
}

// "Check citations" under a notebook answer (server/src/chat/cite-check.ts): each sentence that cites [n], and whether its passages back it.
export interface CiteCheckResult {
  at: number;
  model: string;
  sentences: { text: string; cites: number[]; ok: boolean; why?: string }[];
}

// A passage of a notebook source that an answer cites as [n] (server/src/chat/notebooks.ts).
export interface Cite {
  attachment_id: string;
  name: string;
  page: number | null;
  heading: string;
  start: number;
  length: number;
  notebook?: string; // an agent's answer: the notebook the passage is from (its chat has none)
}

export interface RoleCost {
  steps: number;
  prompt: number;
  cached: number;
  out: number;
  usd: number;
  models?: string[];
}

export interface CostBreakdown {
  plan?: RoleCost;
  execute?: RoleCost;
  subagent?: RoleCost;
}

export interface Stats {
  // estimated split of promptTokens; missing on replies made before this existed
  context?: {
    system: number;
    userInstructions?: number; // model prompt, user profile, style, project instructions
    memory?: number; // workspace rule/memory files (AGENTS.md, AGENT.md, CLAUDE.md)
    mcp?: number; // MCP tool definitions; missing on older replies
    mcpInstructions?: number; // MCP server instructions
    tools?: number; // the built-in tools' definitions; on older replies counted in skills
    skills?: number;
    chat: number;
    summary?: number; // /compact summary sent in place of earlier messages
    project?: number; // the project's instructions + files
    files: number;
    images: number;
    imageCount: number;
    systemItems?: { name: string; tokens: number }[];
    userInstructionItems?: { name: string; tokens: number }[];
    memoryItems?: { name: string; tokens: number }[];
    mcpItems?: { name: string; tokens: number }[];
    mcpInstructionItems?: { name: string; tokens: number }[];
    toolItems?: { name: string; tokens: number }[];
    skillItems?: { name: string; tokens: number }[];
    estimated: boolean;
  };
  promptTokens?: number;
  providerId?: string;
  billed?: { prompt: number; cached: number; provider: string };
  usd?: number; // what the run cost, each request at its own model's price (subagents' and planning's too); 0: no price known // input tokens paid for over all rounds, for the cost (lib/cost.ts)
  savedUsd?: number; // USD saved by prompt caching across all rounds
  costBreakdown?: CostBreakdown;
  lastCache?: { prompt: number; cached: number; at: number; dropped?: boolean }; // main provider's latest completed round
  completionTokens?: number;
  lastCompletionTokens?: number;
  tokensPerSec?: number;
  ttftMs?: number;
  thinkMs?: number; // total thinking time
  totalMs?: number;
  sources?: { tokens: number; passages: number; cites?: Record<number, Cite>; bad?: number[]; suspect?: Record<number, { better?: number; label?: string }>; queries?: string[]; checked?: CiteCheckResult }; // a notebook chat: what went from its sources, what the answer cited
  finishReason?: string;
  auto?: boolean; // a summary the agent made by itself between runs; the messages before it are kept
  effort?: Effort; // the level the reply was made at, as its model takes it; none: no reasoning control, or an older reply
  after?: Stats['context']; // a /compact summary: what the chat sends from now on (estimated)
}

export interface ToolCall {
  id: string;
  name: string; // mcp__<server>__<tool>, skill_read, skill_run
  args: string;
  status: 'pending' | 'running' | 'done' | 'error' | 'denied';
  result?: string;
  startedAt?: number; // when it started running (server clock, same machine)
  ms?: number; // how long it ran
  file?: { id: string; path: string }; // a project file the call created (project_create_file)
  shot?: string; // the upload id of the picture it showed the model (screenshot): a thumbnail on its step
  pointer?: [number, number]; // a browser step: where it clicked or typed on `shot`, as parts of its width and height
  once?: boolean; // asked before a /plan task's plan was OK'd: its card has no Always allow (server PLAN_KEY)
  risky?: boolean; // a command asked only because it may do damage (server agent/command-risk.ts)
  firstTest?: 'early' | 'locked'; // asked because of /first-test (server agent/test-first.ts)
  autoApproved?: boolean; // ran without asking: Auto edits and it is low risk
  note?: string; // a sentence a browser subagent wrote before this call: only in older chats
  // id: the helper's, the same on its follow-ups (continues); usage: its own tokens and cost; window: its context size
  sub?: {
    id?: string;
    model: string;
    providerKind?: Provider['kind'];
    mode?: 'read' | 'write' | 'browser';
    steps: ToolCall[];
    usage?: { prompt: number; cached: number; out: number; usd: number; savedUsd?: number; last?: number };
    cacheAt?: number;
    cacheDropped?: boolean;
    window?: number;
    continues?: boolean;
  }; // a sub_agent call: its helper's model, mode and steps so far (the run panel's Helpers tab)
}

// One model turn of a tool-using reply: its text, then the tools it called.
export interface Round {
  content: string;
  calls: ToolCall[];
  reasoning?: string; // this turn's thinking
  thinkMs?: number; // how long it thought
  thinkStart?: number; // live only: when this turn started thinking
  said?: string[]; // an agent run: what the user said while it worked, given to the model before this turn
}

export interface McpServer {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  command: string;
  args: string[];
  envKeys: string[];
  url: string;
  headerKeys: string[];
  enabled: boolean;
  icon: string; // picked: "lobe:<logo>" or an emoji; '' = the catalog's logo
  status: { state: 'ok' | 'error' | 'off' | 'needs_auth' | 'connecting'; error?: string; authUrl?: string; tools: { name: string; description: string; enabled: boolean }[] };
}

export type SkillScope = 'both' | 'agent' | 'chat';

export interface Skill {
  name: string;
  description: string;
  dir: string;
  enabled: boolean;
  scope: SkillScope;
  manual: boolean;
  hasScripts: boolean;
  issues?: { level: 'error' | 'warn' | 'info'; text: string }[]; // what may make it hard for the AI to pick or follow
}

export interface Message {
  conversation_id: string;
  id: string;
  parent_id: string | null;
  role: 'user' | 'assistant' | 'summary'; // summary: written by /compact, replaces the messages before it for the model
  content: string;
  reasoning: string;
  model: string | null;
  auto?: number; // 1 = model picked by Auto
  attachments: Attachment[];
  stats: Stats | null;
  steps: Round[] | null;
  siblings: string[];
}

export interface Conversation {
  id: string;
  title: string;
  provider_id: string | null;
  model: string | null;
  system_prompt: string;
  params: Params;
  leaf_id: string | null;
  project_id: string | null;
  notebook_id: string | null;
  board_id: string | null; // a chat with the agent of a generation (components/generation)
  agent_dir: string | null; // an agent run: the folder it works in, '' when it has no folder (it works in the app); null: a chat
  agent_project_id?: string | null;
  agent_dirs?: string[];
  agent_project_name?: string | null;
  agent_json?: string | null; // its AgentOptions as JSON; null = the defaults
  agent_worktrees?: Worktree[]; // the git worktrees it works in (Run settings → Worktree); none: the folders themselves
}

// A run's git worktree (server agent/worktree.ts)
export interface Worktree {
  dir: string; // the project folder
  repo: string; // the user's checkout
  path: string; // the worktree's top
  work: string; // where the run works: the folder inside the worktree
  branch: string;
  base: string;
  pr?: string;
}
// The Git tab's view of one (GET /conversations/:id/git)
export type WorktreeStatus = Worktree & {
  kind?: 'worktree' | 'repo';
  detached?: boolean;
  missing?: true;
  files: { path: string; added: number; removed: number; binary?: boolean }[];
  added: number;
  removed: number;
  uncommitted: number;
  commits: number; // since the base
  unpushed: number | null; // null: never pushed
  github: string | null;
  gh: boolean; // GitHub CLI installed and signed in
  local: boolean; // the base is a branch of this computer: Squash can go into it
};

export interface ConvView {
  conversation: Conversation;
  messages: Message[];
  active?: string | null; // assistant message the server is still generating
  // a run parked on a background command (command_wait, server agent/waits.ts): it goes on by itself
  waiting?: { reply: string; job: string; command: string; until: string; since: number; deadline: number } | null;
}

export interface ConvSummary {
  id: string;
  title: string;
  model: string | null;
  project_id: string | null;
  notebook_id: string | null;
  agent_dir: string | null;
  agent_project_id?: string | null;
  agent_dirs?: string[];
  agent_project_name?: string | null;
  updated_at: number;
  active?: boolean; // the server is still writing a reply in it
  waiting?: 'approval' | 'reply'; // an agent run that needs the user: a call to allow, or a question it asked
}

export interface AgentProject {
  id: string;
  name: string;
  dirs: string[];
  created_at: number;
  updated_at: number;
}

// What the user picks for an agent run (server/src/agent/tools.ts AgentOptions).
export interface AgentOptions {
  approval: 'ask' | 'edits' | 'all';
  maxSteps: number;
  maxTokens: number;
  maxUsd?: number; // at the model's price; none = no money limit
  planModel?: string; // the same provider's model for the planning rounds; none = the run's model
  subModel?: string; // the same provider's model for the helpers it gives searches to (sub_agent); none = the run's model
  notebooks?: boolean; // it may read and change the user's notebooks
  notes?: boolean; // a line to the user before its tool calls; cloud models only (default on)
  unlimited?: boolean; // explicit opt-out from Paid provider default Agent caps
  worktree?: boolean; // its own git worktree on a new branch, made at the first task
  worktreeBases?: Record<string, string>; // folder → the branch its worktree starts from (or origin/<default>)
  worktreePrefix?: string; // what the branch name starts with; none: trev/
  hiddenCommands?: string[];
  hiddenHelpers?: string[];
}

// A set of sources to study from; its chats answer from the sources that are selected.
export interface Notebook {
  id: string;
  name: string;
  icon: string; // an emoji, or ''
  created_at: number;
  updated_at: number;
  sources?: number; // in the list only
  chats?: number; // in the list only
  active_at?: number; // in the list only: latest change to the notebook or one of its chats
}

// What a flashcard or quiz question cites: a passage the server looked up in the source (verified, and its page).
export interface Cited {
  source: string;
  quote: string;
  page: number | null;
  verified: boolean;
  // where the quote is in the source, when found: for the pictures there (not on outputs made before this)
  attachment_id?: string;
  start?: number;
  length?: number;
}
export interface StudioCard extends Cited {
  front: string;
  back: string;
}
export interface StudioQuestion extends Cited {
  question: string;
  type?: 'single' | 'multi' | 'cloze' | 'match'; // absent: single (quizzes made before the types)
  left?: string[]; // match: the items to join, in order
  options: string[]; // a cloze question's pieces; a match question's partners of `left`
  answer?: number; // single: index in options
  answers?: number[]; // multi: every right option, ascending; cloze: the piece of each blank (___ in question), in order; match: the option of each left item
  explanation: string;
  reasons?: string[]; // why each option is right or wrong, in the order of options (quizzes made since these were asked)
  hint?: string;
}

export interface StudioPoint extends Cited {
  text: string;
}
export interface StudioCheck {
  question: string;
  answer: string;
}
export interface StudioSection extends Cited {
  heading: string;
  body: string; // Markdown
  checks?: StudioCheck[]; // a study guide's questions to test oneself
}
export interface StudioRow extends Cited {
  cells: string[];
}

// A compare table (server/src/chat/compare.ts): one row per source, one column per question, each value with the quote
// it rests on. value '' = the source does not say.
export interface CompareCell extends Cited {
  value: string;
  picture?: boolean; // read off the picture of `page`: a table or a chart whose words the text does not have
}
export interface CompareRow {
  sourceId: string;
  name: string;
  status: 'pending' | 'running' | 'done' | 'error';
  error?: string;
  cells: Record<string, CompareCell>; // by column id
}
export type GroupKind = 'agree' | 'differ' | 'scope' | 'single';
export interface CompareContent {
  title: string;
  question: string;
  columns: { id: string; name: string }[];
  rows: CompareRow[];
  // a column's checked answers sorted into groups (rows: source ids), by column id
  reconcile?: Record<string, { groups: { kind: GroupKind; rows: string[]; reason: string }[] }>;
}

// A research report (server/src/chat/research.ts): sections written one by one from the outline the person edited,
// each point with the quote it rests on; saved as a note (noteId) once whole.
export interface ResearchPoint extends Cited {
  text: string;
}
export interface ResearchSection {
  id: string;
  heading: string;
  query: string;
  status: 'pending' | 'running' | 'done' | 'error';
  error?: string;
  points?: ResearchPoint[];
  table?: Cited & { caption: string; columns: string[]; rows: string[][] };
  figure?: { id: string; width: number; height: number; source: string; page: number | null }; // a picture of the source itself
  ui?: string; // interactive: a ```ui block's JSON
  suggest?: { kind: 'mindmap' | 'quiz' | 'flashcards' | 'infographic' | 'studyguide' | 'slides' | 'podcast' | 'video'; title: string; topic: string }; // interactive: a Studio item to make for it
  made?: string; // the Studio item made from suggest
}
export interface ResearchContent {
  title: string;
  question: string;
  template: 'briefing' | 'review' | 'compare' | 'custom';
  instructions: string;
  depth?: 'standard' | 'detailed' | 'interactive';
  sections: ResearchSection[];
  intro?: string;
  conclusionHeading?: string;
  conclusion?: string;
  noteId?: string;
}

export type PosterStyle = 'whiteboard' | 'warm' | 'fresh' | 'pastel' | 'earthy' | 'bold' | 'swiss' | 'neon' | 'blueprint' | 'chalk'; // the slides' looks too
export type PosterAspect = 'portrait' | 'landscape' | 'square';
// What Studio makes for an infographic (server/src/chat/studio.ts): the app lays it out and draws it
// (lib/infographic.ts). Every stat and point carries the passage it came from, checked like a flashcard's.
export interface InfographicContent {
  title: string;
  subtitle?: string;
  style?: PosterStyle | (string & {}); // picked in Studio, else by the AI; an older poster's may be an old name (lib/infographic.ts posterStyle)
  aspect?: PosterAspect;
  stats: (Cited & { value: string; label: string })[];
  charts?: (Cited & { heading: string; kind: 'column' | 'bar' | 'line' | 'pie'; unit?: string; items: { label: string; value: number }[] })[];
  pointsHeading?: string;
  points: (Cited & { icon: string; heading: string; text: string })[];
  groups?: { heading: string; points: (Cited & { icon: string; heading: string; text: string })[] }[]; // more ideas, a panel each
  steps?: { heading: string; items: { label: string; text: string }[] };
  compare?: { heading: string; columns: [string, string]; rows: { label: string; cells: [string, string] }[] };
  takeaway: string;
  undo?: Omit<InfographicContent, 'undo'>;
}

export interface MindNode {
  label: string;
  children?: MindNode[];
}
// A slide's own layout (server chat/slides.ts Body); none: cards for 2 to 4 short bullets, a list for more, a divider for none
export type SlideBody =
  | { k: 'steps'; items: string[] }
  | { k: 'quote'; text: string; by: string }
  | { k: 'stats'; items: { value: string; label: string }[] }
  | { k: 'columns'; cols: { heading: string; items: string[] }[] }
  | { k: 'table'; rows: string[][] }
  | { k: 'code'; text: string; notes?: SlideItem[] }
  | { k: 'items'; items: SlideItem[]; root?: string; code?: string };
// an item of a layout (server chat/slides.ts Item); one with ==…== in it is drawn highlighted
export interface SlideItem {
  head: string;
  text: string;
  icon?: string;
}
// what a slide's Layout: line asked for (server chat/slides.ts LAYOUTS)
export type SlideLayout = 'agenda' | 'timeline' | 'cycle' | 'hub' | 'tree' | 'matrix' | 'chart' | 'bento' | 'icons' | 'change' | 'stack' | 'quiz' | 'roadmap' | 'venn' | 'parts' | 'takeaways' | 'split' | 'picture' | 'pictures';
export interface StudioSlide {
  title: string;
  icon?: string; // a lucide icon's name
  layout?: SlideLayout;
  body?: SlideBody;
  image?: string; // what its picture shows (asked for when an Image model is picked)
  picture?: string; // the picture's file extension once drawn
  images?: string[]; // a pictures slide: what its other items' pictures show
  more?: (string | null)[]; // their extensions once drawn (picture/<slide>-<k>)
  callouts?: { k: 'tip' | 'warning' | 'think'; text: string }[]; // boxes at its foot
  bullets: string[];
  notes: string; // what the speaker says
}

// Something Studio made from a notebook's sources (server/src/chat/studio.ts); content is the kind's JSON once done.
export interface StudioOutput {
  id: string;
  kind: string;
  title: string;
  status: 'running' | 'done' | 'error' | 'outline'; // outline: slides waiting for review, content { title, markdown }
  content: { title: string; markdown?: string; points?: (string | StudioPoint)[]; cards?: StudioCard[]; questions?: StudioQuestion[]; sections?: StudioSection[]; columns?: string[]; rows?: StudioRow[]; root?: MindNode; slides?: StudioSlide[]; undo?: unknown; narration?: number[]; marks?: ({ start: number; end: number; pauses: number[] } | null)[]; summary?: { sections: StudioSection[] }; faq?: StudioSection[]; table?: { columns: string[]; rows: StudioRow[] } } & Partial<Podcast> | null; // by kind; a study guide may also have points, summary, faq, table (StudioOptions.extras)
  error: string | null;
  progress: string; // how far a long job has got ("Recording 12/40"); '' = nothing to say
  provider_id?: string;
  model: string;
  tokens: number | null;
  input_tokens?: number;
  cached_tokens?: number;
  output_tokens?: number;
  media?: StudioMedia[]; // its pictures and voices, per model (server chat/studio.ts mediaOf)
  tries: number;
  sources: { id: string; name: string; part: 'all' | 'part' | 'none' }[];
  options: StudioOptions;
  conversation_id: string | null; // the chat it was made in (its tokens are counted there); none: made on the notebook's page
  created_at: number;
  updated_at?: number;
}

export interface StudioMedia {
  provider_id: string;
  model: string;
  requests: number;
  input: number;
  cached: number;
  output: number;
  picture: number;
  usd: number | null; // known when made (a video)
}

// What was chosen in the Studio dialog (server/src/chat/studio.ts StudioOptions); absent = the default.
export interface StudioOptions {
  count?: 'brief' | 'fewer' | 'standard' | 'more'; // brief: a video only
  difficulty?: 'easy' | 'medium' | 'hard';
  language?: string;
  topic?: string;
  sources?: string[];
  ui?: boolean; // Interactive answers was on: report sections may hold ```ui blocks
  thinking?: 'none' | 'low' | 'medium' | 'high'; // how much a reasoning model may think; absent = low
  extend?: boolean; // quiz: new problems developed from the sources and linking them
  questionTypes?: ('single' | 'multi' | 'cloze' | 'match')[]; // quiz: the kinds of question; absent = single
  extras?: StudioExtra[]; // study guide: parts made in the same call
  style?: 'talk' | 'brief' | 'critique' | 'debate' | 'talkshow' | 'lesson'; // podcast: its format (talk: the deep dive)
  look?: 'auto' | 'whiteboard' | 'warm' | 'fresh' | 'pastel' | 'earthy' | 'bold' | 'swiss' | 'neon' | 'blueprint' | 'chalk' | (string & {}); // slides, video: how the slides look (older outputs keep an old name: HtmlSlide lookName)
  poster?: 'auto' | PosterStyle; // infographic: its style
  aspect?: PosterAspect; // infographic: aspect ratio (portrait, landscape, square)
  pictures?: 'default' | 'more'; // slides, video: how many drawn pictures
  deckFormat?: 'presenter' | 'detailed'; // slides: for a talk, or to read on their own
  review?: boolean; // slides, video: stop once written (status 'outline') for the person to read and change them first
  speakers?: number; // podcast: how many voices
  voices?: string[]; // podcast: each speaker's voice; none = taking turns female and male
}
export type StudioExtra = 'summary' | 'keypoints' | 'faq' | 'table';

// A podcast (server chat/studio.ts Podcast): its script, each line with how long its clip lasts once read aloud.
export interface Podcast {
  style: 'talk' | 'lesson';
  speakers: { name: string; role: string; voice?: string }[];
  lines: { speaker: number; text: string; ms?: number }[];
  audio?: 'mp3' | 'wav'; // once read aloud
  voiceModel?: string;
}
// A voice a speech model reads with (server chat/speech.ts)
export interface Voice {
  id: string;
  name: string;
  gender?: 'female' | 'male';
  lang?: string;
}

export interface SourceCitation {
  title?: string;
  authors?: string[];
  year?: number | null;
  venue?: string;
  doi?: string | null;
  arxiv?: string | null;
  url?: string;
}

export interface NotebookView {
  notebook: Notebook;
  sources: {
    id: string;
    name: string;
    mime: string;
    size: number;
    selected: boolean;
    note: boolean; // written in the app
    url?: string; // found on the web: the page it was read from
    abstractOnly?: boolean; // a paper whose full text was not found openly: only its abstract
    citation?: SourceCitation; // metadata from web / academic import for BibTeX / APA export
    tokens: number;
    ocr?: OcrStatus; // a scan read by OCR: pages read, pages to read, pages read poorly
    summary?: { status: 'queued' | 'running' | 'done' | 'error'; done: number; total: number; tokens: number; error: string | null; stale: boolean }; // made by a model, once: sections summarised, sections to summarise, tokens spent; stale: the text changed since
  }[];
}

export interface Project {
  id: string;
  name: string;
  icon: string; // an emoji, or ''
  description: string; // what the project is for
  local_only: number; // 1 = its chats may only use local providers
  instructions: string;
  created_at: number;
  updated_at: number;
  chats?: number; // in the list only
  active_at?: number; // in the list only: latest change to the project or one of its chats
}

// A project's page: its files (text only) and the tokens they add to every message.
export interface ProjectView {
  project: Project;
  // path: inside the project, e.g. src/a.ts; ai: created by the AI in a chat (listed apart, not sent whole)
  files: { id: string; name: string; path: string; mime: string; size: number; ai: boolean; tokens: number; exports: string[]; ocr?: OcrStatus }[]; // exports: formats a file the AI wrote can be exported as (docx, pdf, md)
  folders: string[]; // folders the user made (they may be empty)
  tokens: number;
}

// System prompt + params saved for one model ('*', '*' = the defaults for every model).
// The Usage page (server core/usage.ts): every model call's tokens, added up since the start of a range.
export type UsageKind = 'chat' | 'compact' | 'search' | 'studio' | 'summary' | 'embed' | 'image' | 'video' | 'speech' | 'ocr' | 'title' | 'decision' | 'test';
export interface UsageSums {
  requests: number;
  input: number | null; // null: no call in the range
  cached: number | null;
  output: number | null;
  picture?: number | null; // a picture's own tokens (Google), priced apart
  usd?: number | null; // what videos cost, known when made
}
// the chat a reply was for: an agent run, a notebook's or a Trev's chat, or an ordinary one
export type ChatMode = 'agent' | 'notebook' | 'trev' | 'chat';
export interface UsageReport {
  from: number;
  hourly: boolean; // series by hour (today, 24h), else by day
  totals: UsageSums;
  byModel: (UsageSums & { providerId: string; providerName?: string | null; model: string; last: number })[];
  byKind: (UsageSums & { kind: UsageKind; mode: ChatMode | null })[]; // chat replies apart per mode; null: a deleted chat's, or another use
  series: (UsageSums & { t: string })[]; // t: local 'YYYY-MM-DD HH:00' or 'YYYY-MM-DD'
  cells: (UsageSums & { t: string; providerId: string; providerName?: string | null; model: string; kind: UsageKind; mode: ChatMode | null })[]; // per model and use in each bucket: to price, and to split the time chart
  page: number;
  pageSize: number; // latest calls on a page; the range holds totals.requests of them
  recent: { id: number; at: number; providerId: string; providerName?: string | null; model: string; kind: UsageKind; mode: ChatMode | null; input: number; cached: number; output: number; conversationId: string | null; notebookId: string | null; projectId: string | null; chat: string | null }[];
  tags: { providerId: string; providerName?: string | null; model: string; kind: UsageKind; requests: number }[]; // every one of the range, unfiltered
}
// q: text in the model, provider name or chat title; per group the tags kept (any of them) or, as '!tag', left out
export interface UsageFilter {
  q: string;
  kind: string[];
  provider: string[];
  model: string[];
}

// USD per million tokens, typed in on the provider's Models tab; cached: input read from the provider's cache
export interface ModelPrice {
  providerId: string;
  model: string;
  input: number;
  cached: number | null;
  output: number;
  perCall?: number | null; // USD per call, for a model that counts no tokens (a picture)
  picture?: number | null; // USD per 1M of a picture's own tokens (Google: more of them for a bigger picture)
  perSecond?: Record<string, number> | null; // a video's USD per second by resolution ('*': any)
}

export interface ModelSettings {
  providerId: string;
  model: string;
  systemPrompt: string;
  params: Params;
}

export interface Preset {
  id: string;
  name: string;
  system_prompt: string;
  params: Params;
}

// llama.cpp run by this app (see server/src/llama.ts).
export interface LlamaSettings {
  binary: string; // '' = find it
  modelDirs: string[];
  modelsMax: number;
  device: string; // '' = llama.cpp decides
}

export interface LlamaStatus {
  settings: LlamaSettings;
  binary: string | null; // the llama-server actually used
  devices: { id: string; name: string }[];
  router: { running: boolean; url?: string; pid?: number };
  files: number; // GGUF files found in the folders
  log: string[];
}

// stable-diffusion.cpp run by this app (see server/src/models/sd.ts): each model is a set of files and how to sample it.
export type SdFile = 'diffusion-model' | 'model' | 'llm' | 't5xxl' | 'clip_l' | 'clip_g' | 'vae' | 'llm_vision' | 'high-noise-diffusion-model' | 'audio-vae' | 'embeddings-connectors';
export interface SdModel {
  name: string;
  kind: 'image' | 'video';
  files: Partial<Record<SdFile, string>>;
  lora: string;
  loraStrength: number;
  steps: number;
  cfg: number;
  sampler: string; // '' = the model's own
  scheduler: string;
  sigmas: number[]; // empty = worked out from the steps
  fps: number;
}
export interface SdSettings {
  binary: string;
  models: SdModel[];
}
export interface SdStatus {
  settings: SdSettings;
  sizes: Record<string, number | null>; // bytes of each model file, by path; null: not on the disk
  install: { can: boolean; installed: string | null; latest: boolean; gpu: string; size: number; progress: { done: number; total: number; unpacking: boolean } | null; error: string };
  running: string | null; // the model the server was started with
  log: string[];
}

// Load settings for one model, as llama-server arguments; empty = default.
export interface LlamaLoadConfig {
  'ctx-size'?: number;
  'n-gpu-layers'?: number | 'auto' | 'all';
  threads?: number;
  'batch-size'?: number;
  'ubatch-size'?: number;
  parallel?: number;
  'flash-attn'?: 'auto' | 'on' | 'off';
  'cache-type-k'?: string;
  'cache-type-v'?: string;
  'no-kv-offload'?: boolean;
  'load-mode'?: 'auto' | 'none' | 'mmap' | 'mlock';
  'reasoning-budget'?: number;
  'rope-freq-base'?: number;
  'rope-freq-scale'?: number;
  extra?: string;
}
