import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { defaultCategory, defaultLocation, type ProviderCategory } from './location.ts';
import { dataDir, llamaDir } from './config.ts';

export const DATA_DIR = dataDir(); // chosen in Settings → Storage (core/config.ts); the DATA_DIR variable runs a test instance on separate data
export const LLAMA_DIR = llamaDir(DATA_DIR); // llama.cpp's build and preset files: inside the data, or a folder of its own
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const SKILLS_DIR = path.join(DATA_DIR, 'skills'); // skills uploaded as .zip
mkdirSync(UPLOAD_DIR, { recursive: true });
mkdirSync(SKILLS_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
// fold(x): lower case for every script. SQLite's own lower() and LIKE fold ASCII only, so "Ả" never matches "ả".
db.function('fold', { deterministic: true }, (s) => (s == null ? '' : String(s).toLowerCase()));
// A chat's mode, from its row as `c`: an agent run, a notebook's chat, a Trev's chat or an ordinary one
export const CHAT_MODE = "CASE WHEN c.agent_dir IS NOT NULL THEN 'agent' WHEN c.notebook_id IS NOT NULL THEN 'notebook' WHEN c.project_id IS NOT NULL THEN 'trev' ELSE 'chat' END";
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000; -- another connection (a backup, a second instance) holding the file: wait instead of SQLITE_BUSY
PRAGMA foreign_keys = ON;
PRAGMA secure_delete = ON; -- deleted chats and files are overwritten in the database file, not just unlinked
CREATE TABLE IF NOT EXISTS providers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL,
  base_url TEXT NOT NULL, api_key TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, provider_id TEXT, model TEXT,
  system_prompt TEXT NOT NULL DEFAULT '', params_json TEXT NOT NULL DEFAULT '{}',
  leaf_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  parent_id TEXT, role TEXT NOT NULL, content TEXT NOT NULL DEFAULT '',
  reasoning TEXT NOT NULL DEFAULT '', attachments_json TEXT NOT NULL DEFAULT '[]',
  stats_json TEXT, model TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_conv ON messages(conversation_id);
CREATE TABLE IF NOT EXISTS presets (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, system_prompt TEXT NOT NULL DEFAULT '',
  params_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
  text TEXT, created_at INTEGER NOT NULL
);
-- where each page of a PDF upload starts in attachments.text: a JSON array of character offsets, page 1 first
CREATE TABLE IF NOT EXISTS attachment_pages (
  attachment_id TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE, starts TEXT NOT NULL
);
-- a picture taken out of a document source (rag/images.ts), itself an attachment; page: of a PDF; start_at, end_at: the part of the text it belongs to, for Word and PowerPoint
CREATE TABLE IF NOT EXISTS source_images (
  image_id TEXT PRIMARY KEY, attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
  page INTEGER, start_at INTEGER, end_at INTEGER, width INTEGER NOT NULL, height INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS source_images_of ON source_images(attachment_id);
-- sources whose pictures have been looked for
CREATE TABLE IF NOT EXISTS source_image_scans (attachment_id TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE);
-- a scanned PDF being read by OCR (rag/ocr.ts); status: queued | running | done | error; pages: JSON array of the page numbers to read
CREATE TABLE IF NOT EXISTS ocr_jobs (
  attachment_id TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE, status TEXT NOT NULL, pages TEXT NOT NULL,
  error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
-- the text OCR read from a page, kept at once so a stopped job resumes; confidence 0 to 100
CREATE TABLE IF NOT EXISTS ocr_pages (
  attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE, page INTEGER NOT NULL, text TEXT NOT NULL,
  confidence REAL NOT NULL, PRIMARY KEY (attachment_id, page)
);
-- summaries of a large source made once by a model (chat/summaries.ts); status: queued | running | done | error;
-- text_len: the length of attachments.text they were made from (a different length makes them stale); tokens: spent so far
CREATE TABLE IF NOT EXISTS summary_jobs (
  attachment_id TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE, status TEXT NOT NULL, provider_id TEXT NOT NULL, model TEXT NOT NULL,
  text_len INTEGER NOT NULL, tokens INTEGER NOT NULL DEFAULT 0, error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
-- level 0: a section of the text (start to end in attachments.text, page_from to page_to for a PDF); higher levels: the summary
-- of up to 15 of the level below, down to one for the whole source
CREATE TABLE IF NOT EXISTS source_summaries (
  attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE, level INTEGER NOT NULL, idx INTEGER NOT NULL,
  start INTEGER NOT NULL, end INTEGER NOT NULL, page_from INTEGER, page_to INTEGER, text TEXT NOT NULL, PRIMARY KEY (attachment_id, level, idx)
);
-- passages of uploads for ranked search (rag/chunks.ts); rowid = passage id, start = where it begins in attachments.text
CREATE VIRTUAL TABLE IF NOT EXISTS rag_fts USING fts5(
  text, heading, attachment_id UNINDEXED, start UNINDEXED, page UNINDEXED, tokenize = 'unicode61 remove_diacritics 2'
);
-- uploads already cut into rag_fts passages
CREATE TABLE IF NOT EXISTS rag_indexed (attachment_id TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE);
CREATE TRIGGER IF NOT EXISTS rag_drop AFTER DELETE ON attachments BEGIN DELETE FROM rag_fts WHERE attachment_id = old.id; END;
-- a vector per rag_fts passage for search by meaning (rag/embed.ts); model: "<provider id>:<model>" that made it
CREATE TABLE IF NOT EXISTS rag_vec (chunk_id INTEGER PRIMARY KEY, attachment_id TEXT NOT NULL, model TEXT NOT NULL, vec BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS rag_vec_source ON rag_vec (attachment_id, model);
CREATE TRIGGER IF NOT EXISTS rag_vec_drop AFTER DELETE ON attachments BEGIN DELETE FROM rag_vec WHERE attachment_id = old.id; END;
-- a set of sources to study from, apart from projects (chat/notebooks.ts); selected = 0: left out of its chats
CREATE TABLE IF NOT EXISTS notebooks (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS notebook_sources (
  notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE, attachment_id TEXT NOT NULL,
  selected INTEGER NOT NULL DEFAULT 1, added_at INTEGER NOT NULL, PRIMARY KEY (notebook_id, attachment_id)
);
-- things made from a notebook's sources (chat/studio.ts); content: the kind's JSON once done, sources: what went in
CREATE TABLE IF NOT EXISTS studio_outputs (
  id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE, kind TEXT NOT NULL,
  title TEXT NOT NULL, status TEXT NOT NULL, content TEXT, error TEXT, provider_id TEXT NOT NULL, model TEXT NOT NULL,
  tokens INTEGER, tries INTEGER NOT NULL DEFAULT 0, sources TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
-- the Generation page's boards and what was made on them (chat/boards.ts)
CREATE TABLE IF NOT EXISTS boards (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS board_items (
  id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, root_id TEXT NOT NULL, kind TEXT NOT NULL,
  prompt TEXT NOT NULL, options TEXT NOT NULL, refs TEXT NOT NULL, character TEXT, status TEXT NOT NULL, error TEXT,
  attachment_id TEXT, model TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS board_items_of ON board_items(board_id);
CREATE TABLE IF NOT EXISTS board_folders (id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mcp_servers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, transport TEXT NOT NULL,
  command TEXT NOT NULL DEFAULT '', args_json TEXT NOT NULL DEFAULT '[]', env_json TEXT NOT NULL DEFAULT '{}',
  url TEXT NOT NULL DEFAULT '', headers_json TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1,
  oauth_json TEXT NOT NULL DEFAULT '{}', disabled_tools_json TEXT NOT NULL DEFAULT '[]', icon TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS skill_disabled (dir TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS skill_settings (
  dir TEXT PRIMARY KEY,
  scope TEXT CHECK (scope IS NULL OR scope IN ('both', 'agent', 'chat')),
  manual INTEGER CHECK (manual IS NULL OR manual IN (0, 1))
);
CREATE TABLE IF NOT EXISTS tool_allow (key TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS llama_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS llama_config (model TEXT PRIMARY KEY, args_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS model_settings (provider_id TEXT NOT NULL, model TEXT NOT NULL, system_prompt TEXT NOT NULL DEFAULT '', params_json TEXT NOT NULL DEFAULT '{}', PRIMARY KEY (provider_id, model));
-- what a model costs, USD per million tokens, typed in by the user (shown as the cost of replies); cached: input read from a cache
-- every model call with the tokens counted (core/usage.ts): the Usage page; kind: chat, compact, search, studio, summary, embed
CREATE TABLE IF NOT EXISTS usage_log (
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, provider_id TEXT NOT NULL, model TEXT NOT NULL, kind TEXT NOT NULL,
  input INTEGER NOT NULL, cached INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL, conversation_id TEXT, notebook_id TEXT
);
CREATE INDEX IF NOT EXISTS usage_log_at ON usage_log(at);
CREATE TABLE IF NOT EXISTS model_prices (provider_id TEXT NOT NULL, model TEXT NOT NULL, input REAL NOT NULL, cached REAL, output REAL NOT NULL, PRIMARY KEY (provider_id, model));
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, instructions TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS project_files (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, attachment_id TEXT NOT NULL,
  added_at INTEGER NOT NULL, PRIMARY KEY (project_id, attachment_id)
);
-- folders the user made in a project (folders holding files need no row)
CREATE TABLE IF NOT EXISTS project_folders (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, path TEXT NOT NULL, PRIMARY KEY (project_id, path)
);
-- every content a file the AI wrote has had, the live one included (chat/projects.ts newVersion); n counts from 1.
-- Rows appear on the first change; a file never changed has none.
CREATE TABLE IF NOT EXISTS file_versions (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, path TEXT NOT NULL COLLATE NOCASE, n INTEGER NOT NULL,
  attachment_id TEXT NOT NULL, message_id TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (project_id, path, n)
);
-- what a page the AI wrote in a project keeps for itself (chat/pages.ts pageStorage): text under keys, per file path
CREATE TABLE IF NOT EXISTS page_data (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, path TEXT NOT NULL COLLATE NOCASE, key TEXT NOT NULL,
  value TEXT NOT NULL, PRIMARY KEY (project_id, path, key)
);
CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS model_stars (provider_id TEXT NOT NULL, model TEXT NOT NULL, PRIMARY KEY (provider_id, model));
CREATE TABLE IF NOT EXISTS model_icons (provider_id TEXT NOT NULL, model TEXT NOT NULL, icon TEXT NOT NULL, PRIMARY KEY (provider_id, model));
CREATE TABLE IF NOT EXISTS model_hidden (provider_id TEXT NOT NULL, model TEXT NOT NULL, PRIMARY KEY (provider_id, model));
CREATE TABLE IF NOT EXISTS model_removed (provider_id TEXT NOT NULL, model TEXT NOT NULL, PRIMARY KEY (provider_id, model));
CREATE TABLE IF NOT EXISTS model_custom (provider_id TEXT NOT NULL, model TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', PRIMARY KEY (provider_id, model));
CREATE TABLE IF NOT EXISTS agent_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  dirs_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS subagent_sessions (
  chat_id TEXT NOT NULL,
  helper_id TEXT NOT NULL,
  data_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, helper_id)
);
CREATE INDEX IF NOT EXISTS subagent_sessions_chat ON subagent_sessions(chat_id, updated_at DESC);
CREATE TRIGGER IF NOT EXISTS subagent_sessions_drop AFTER DELETE ON conversations BEGIN
  DELETE FROM subagent_sessions WHERE chat_id = old.id;
END;
CREATE TABLE IF NOT EXISTS web_research_jobs (
  notebook_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  job_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS web_research_jobs_drop AFTER DELETE ON notebooks BEGIN
  DELETE FROM web_research_jobs WHERE notebook_id = old.id;
END;
`);
export const SCHEMA_VERSION = 11;
export const PROVIDER_MODEL_TABLES = [
  'model_settings',
  'model_prices',
  'model_stars',
  'model_icons',
  'model_hidden',
  'model_removed',
  'model_custom',
] as const;

const userVersion = Number((db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined)?.user_version ?? 0);

if (userVersion < 1) {
  // Tool-using replies store their rounds (text + tool calls) here; added after the first release.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('messages', 'steps_json')) db.exec('ALTER TABLE messages ADD COLUMN steps_json TEXT');
  // 1 = the model of this reply was picked by "auto".
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('messages', 'auto')) db.exec('ALTER TABLE messages ADD COLUMN auto INTEGER NOT NULL DEFAULT 0');
  // Chats grouped into a project (added later); NULL = not in a project.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('conversations', 'project_id')) db.exec('ALTER TABLE conversations ADD COLUMN project_id TEXT');
  // Chats about a notebook's sources (chat/notebooks.ts); NULL = not in a notebook.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('conversations', 'notebook_id')) db.exec('ALTER TABLE conversations ADD COLUMN notebook_id TEXT');
  // An agent run (agent/tools.ts): the folder on this computer it works in; NULL = an ordinary chat.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('conversations', 'agent_dir')) db.exec('ALTER TABLE conversations ADD COLUMN agent_dir TEXT');
  // Agent project (one or more folders on this computer) that this agent run belongs to; NULL = legacy or no-folder run.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('conversations', 'agent_project_id')) db.exec('ALTER TABLE conversations ADD COLUMN agent_project_id TEXT');
  // Its options (agent/tools.ts AgentOptions as JSON): approval mode and limits; NULL = the defaults.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('conversations', 'agent_json')) db.exec('ALTER TABLE conversations ADD COLUMN agent_json TEXT');
  // A note the user writes in a notebook is a text source with note = 1 (routes/notebooks.ts).
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('notebook_sources', 'note')) db.exec('ALTER TABLE notebook_sources ADD COLUMN note INTEGER NOT NULL DEFAULT 0');
  // An emoji the user picked to show for a project or notebook; '' = the default icon.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('projects', 'icon')) db.exec("ALTER TABLE projects ADD COLUMN icon TEXT NOT NULL DEFAULT ''");
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('notebooks', 'icon')) db.exec("ALTER TABLE notebooks ADD COLUMN icon TEXT NOT NULL DEFAULT ''");
  // What the project is for ("What are you trying to achieve?"); added after projects shipped.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('projects', 'description')) db.exec("ALTER TABLE projects ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  // 'local' | 'cloud': whether prompts to this provider leave the computer; '' until filled in below.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('providers', 'location')) db.exec("ALTER TABLE providers ADD COLUMN location TEXT NOT NULL DEFAULT ''");
  // 1 = chats in this project may only use local providers.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('projects', 'local_only')) db.exec('ALTER TABLE projects ADD COLUMN local_only INTEGER NOT NULL DEFAULT 0');
  // what was asked for in the Studio dialog (chat/studio.ts StudioOptions), as JSON
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('studio_outputs', 'options')) db.exec("ALTER TABLE studio_outputs ADD COLUMN options TEXT NOT NULL DEFAULT '{}'");
  // the chat that was open when it was made (none: made on the notebook's page); a deleted chat leaves it none
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('studio_outputs', 'conversation_id')) db.exec('ALTER TABLE studio_outputs ADD COLUMN conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL');
  // how far a long job has got, shown while it runs (a podcast: "Recording 12/40"); '' = nothing to say
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('studio_outputs', 'progress')) db.exec("ALTER TABLE studio_outputs ADD COLUMN progress TEXT NOT NULL DEFAULT ''");
  // The mode of the chat a model call was for (Usage page), kept when the chat is deleted; NULL = no chat, or one deleted
  // before this column. Filled once from the chats still there.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('usage_log', 'mode')) {
    db.exec('ALTER TABLE usage_log ADD COLUMN mode TEXT');
    db.exec(`UPDATE usage_log SET mode = COALESCE((SELECT ${CHAT_MODE} FROM conversations c WHERE c.id = usage_log.conversation_id), CASE WHEN notebook_id IS NOT NULL THEN 'notebook' END)`);
  }
  // Provider's name as of the call, so deleted providers keep their name and remain searchable on the Usage page.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('usage_log', 'provider_name')) {
    db.exec('ALTER TABLE usage_log ADD COLUMN provider_name TEXT');
    db.exec('UPDATE usage_log SET provider_name = (SELECT name FROM providers p WHERE p.id = usage_log.provider_id) WHERE provider_name IS NULL');
  }
  // USD per call, for models that count no tokens (a picture); added to what the tokens cost.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('model_prices', 'per_call')) db.exec('ALTER TABLE model_prices ADD COLUMN per_call REAL');
  // Where the file sits in the project ("src/app.ts" for a folder upload); '' = at the top, under its own name.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('project_files', 'path')) db.exec("ALTER TABLE project_files ADD COLUMN path TEXT NOT NULL DEFAULT ''");
  // 1 = written by the AI (project_create_file): listed apart and not sent whole, until the user makes it a source.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('project_files', 'ai')) db.exec('ALTER TABLE project_files ADD COLUMN ai INTEGER NOT NULL DEFAULT 0');
  // OAuth sign-in of an HTTP MCP server (tools/mcp.ts): registered client, tokens, PKCE verifier, discovery; never sent to the browser.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('mcp_servers', 'oauth_json')) db.exec("ALTER TABLE mcp_servers ADD COLUMN oauth_json TEXT NOT NULL DEFAULT '{}'");
  // Tools of an MCP server the user switched off (names): not offered to the model, so they cost no context.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('mcp_servers', 'disabled_tools_json')) db.exec("ALTER TABLE mcp_servers ADD COLUMN disabled_tools_json TEXT NOT NULL DEFAULT '[]'");
  // The icon the user picked for an MCP server ("lobe:<logo>" or an emoji); '' = its logo from the catalog, else a plug.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('mcp_servers', 'icon')) db.exec("ALTER TABLE mcp_servers ADD COLUMN icon TEXT NOT NULL DEFAULT ''");
  // The icon the user picked for a provider ("lobe:<logo>" or an emoji); '' = guessed from its name in the browser.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('providers', 'icon')) db.exec("ALTER TABLE providers ADD COLUMN icon TEXT NOT NULL DEFAULT ''");
  // Provider grouping in Settings: 'local', 'cloud' (gateways/Colab/tunnels), or 'paid' (commercial API keys).
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('providers', 'category')) db.exec("ALTER TABLE providers ADD COLUMN category TEXT NOT NULL DEFAULT ''");
  // Per-provider Paid API spending guardrails as JSON.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('providers', 'guard_json')) db.exec("ALTER TABLE providers ADD COLUMN guard_json TEXT NOT NULL DEFAULT '{}'");
  // Left by features that are gone: the project helpers (models a project's chats could hand work to) and skill_sources,
  // a table from before the git history that nothing reads.
  if (db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('projects', 'helpers_json')) db.exec('ALTER TABLE projects DROP COLUMN helpers_json');
  db.exec('DROP TABLE IF EXISTS skill_sources');
}

if (userVersion < 2) {
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('studio_outputs', 'input_tokens'))
    db.exec('ALTER TABLE studio_outputs ADD COLUMN input_tokens INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('studio_outputs', 'cached_tokens'))
    db.exec('ALTER TABLE studio_outputs ADD COLUMN cached_tokens INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('studio_outputs', 'output_tokens'))
    db.exec('ALTER TABLE studio_outputs ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0');
}

if (userVersion < 4) {
  // The git worktrees the run works in (agent/worktree.ts Worktree[] as JSON); NULL = it works in the folders themselves.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('conversations', 'agent_worktrees')) db.exec('ALTER TABLE conversations ADD COLUMN agent_worktrees TEXT');
}

if (userVersion < 5) {
  // A picture's own tokens (Google bills them apart from words, and more for a bigger picture) and their USD per 1M.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('usage_log', 'picture')) db.exec('ALTER TABLE usage_log ADD COLUMN picture INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('model_prices', 'picture')) db.exec('ALTER TABLE model_prices ADD COLUMN picture REAL');
  // A video's price: USD per second by resolution (JSON, "*" for any), and the USD a call cost, known when it is made.
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('model_prices', 'per_second')) db.exec('ALTER TABLE model_prices ADD COLUMN per_second TEXT');
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('usage_log', 'usd')) db.exec('ALTER TABLE usage_log ADD COLUMN usd REAL');
}

const hasCol = db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?');
const ensureColumn = (table: string, col: string, definition: string) => {
  if (!hasCol.get(table, col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${definition}`);
};

if (userVersion < 6) {
  // The Studio item a picture or a voice was made for, so its list counts what they cost too (chat/studio.ts)
  ensureColumn('usage_log', 'studio_id', 'TEXT');
}

if (userVersion < 7) {
  // Older DBs that already had user_version >= 1 missed columns added later under the userVersion < 1 guard.
  ensureColumn('mcp_servers', 'oauth_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('mcp_servers', 'disabled_tools_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('mcp_servers', 'icon', "TEXT NOT NULL DEFAULT ''");
}

if (userVersion < 9) ensureColumn('conversations', 'board_id', 'TEXT'); // a chat with the agent of a generation (chat/boards.ts)
if (userVersion < 10) {
  ensureColumn('board_items', 'folder_id', 'TEXT'); // board_folders; NULL: straight on the board
  ensureColumn('boards', 'open_folder', 'TEXT'); // the folder the user has open: what is made goes there
}
if (userVersion < 11) ensureColumn('boards', 'notes', "TEXT NOT NULL DEFAULT ''"); // Markdown its agent reads before every reply and adds to

if (userVersion < 3) {
  // Where a source found on the web came from (routes/notebooks.ts web/import): {url, title, engine, fetched_at}; NULL = a file
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('notebook_sources', 'meta_json')) db.exec('ALTER TABLE notebook_sources ADD COLUMN meta_json TEXT');
}

db.exec(`
CREATE INDEX IF NOT EXISTS notebook_sources_attachment ON notebook_sources(attachment_id);
CREATE INDEX IF NOT EXISTS project_files_attachment ON project_files(attachment_id);
CREATE INDEX IF NOT EXISTS file_versions_attachment ON file_versions(attachment_id);
CREATE INDEX IF NOT EXISTS studio_outputs_notebook ON studio_outputs(notebook_id);
CREATE INDEX IF NOT EXISTS conversations_updated ON conversations(updated_at DESC);
CREATE INDEX IF NOT EXISTS conversations_project ON conversations(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS conversations_notebook ON conversations(notebook_id) WHERE notebook_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS conversations_board ON conversations(board_id) WHERE board_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS conversations_agent_project ON conversations(agent_project_id) WHERE agent_project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS attachments_created ON attachments(created_at);
CREATE TRIGGER IF NOT EXISTS providers_drop AFTER DELETE ON providers BEGIN
  DELETE FROM model_settings WHERE provider_id = old.id;
  DELETE FROM model_prices WHERE provider_id = old.id;
  DELETE FROM model_stars WHERE provider_id = old.id;
  DELETE FROM model_icons WHERE provider_id = old.id;
  DELETE FROM model_hidden WHERE provider_id = old.id;
  DELETE FROM model_removed WHERE provider_id = old.id;
  DELETE FROM model_custom WHERE provider_id = old.id;
END;
CREATE TRIGGER IF NOT EXISTS conversations_mode_insert
BEFORE INSERT ON conversations
WHEN NEW.project_id IS NOT NULL AND NEW.notebook_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'A conversation cannot belong to both a project and a notebook');
END;
CREATE TRIGGER IF NOT EXISTS conversations_mode_update
BEFORE UPDATE OF project_id, notebook_id ON conversations
WHEN NEW.project_id IS NOT NULL AND NEW.notebook_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'A conversation cannot belong to both a project and a notebook');
END;
`);

if (userVersion < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);

export const all = <T>(sql: string, ...params: SQLInputValue[]) => db.prepare(sql).all(...params) as T[];
export const get = <T>(sql: string, ...params: SQLInputValue[]) => db.prepare(sql).get(...params) as T | undefined;
export const run = (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).run(...params);
// All the writes of fn, or none of them when it throws. A savepoint per call, so a tx inside another only undoes its own
// writes, and a failed rollback never hides the error that caused it.
let txDepth = 0;
export function tx(fn: () => void) {
  const sp = `tx${txDepth}`;
  db.exec(`SAVEPOINT ${sp}`);
  txDepth++;
  try {
    fn();
  } catch (err) {
    txDepth--;
    try {
      db.exec(`ROLLBACK TO ${sp}; RELEASE ${sp}`);
    } catch {
      // the savepoint is already gone (SQLite rolled back on its own): the original error is what matters
    }
    throw err;
  }
  txDepth--;
  db.exec(`RELEASE ${sp}`);
}

/** Delete a provider row along with all per-model metadata rows referencing it. */
export function deleteProviderData(id: string) {
  tx(() => {
    run('DELETE FROM providers WHERE id = ?', id);
    for (const table of PROVIDER_MODEL_TABLES) run(`DELETE FROM ${table} WHERE provider_id = ?`, id);
  });
}

if (!get('SELECT 1 FROM providers LIMIT 1')) {
  run(`INSERT INTO providers (id, name, kind, base_url) VALUES ('9router', '9router', 'openai', 'http://localhost:20128/v1')`);
}
// LM Studio is no longer supported: its providers go, with what was saved per model for them. Chats that used one stay
// readable and may continue on another provider.
for (const { id } of db.prepare("SELECT id FROM providers WHERE kind = 'lmstudio'").all() as { id: string }[]) {
  deleteProviderData(id);
}
// llama.cpp run by this app: always present as the single built-in local engine.
if (!get("SELECT 1 FROM llama_settings WHERE key = 'seeded'")) {
  run("INSERT INTO llama_settings (key, value) VALUES ('seeded', '1')");
}
if (!get("SELECT 1 FROM providers WHERE kind = 'llamacpp' LIMIT 1")) {
  run(`INSERT OR IGNORE INTO providers (id, name, kind, base_url, location, category) VALUES ('llamacpp', 'llama.cpp', 'llamacpp', '', 'local', 'local')`);
}
// stable-diffusion.cpp, which draws and films (models/sd.ts), the same way.
run(`INSERT OR IGNORE INTO providers (id, name, kind, base_url, location, category) VALUES ('sdcpp', 'stable-diffusion.cpp', 'sdcpp', '', 'local', 'local')`);
// Providers from before the Local/Cloud label (and the seeds above) get their guessed location once.
for (const p of all<{ id: string; kind: string; base_url: string }>("SELECT id, kind, base_url FROM providers WHERE location = ''"))
  run('UPDATE providers SET location = ? WHERE id = ?', defaultLocation(p.kind, p.base_url), p.id);
// Providers from before the Local/Cloud/Paid category get their guessed category once.
for (const p of all<{ id: string; kind: string; base_url: string; location: 'local' | 'cloud' }>("SELECT id, kind, base_url, location FROM providers WHERE category = ''"))
  run('UPDATE providers SET category = ? WHERE id = ?', defaultCategory(p.kind, p.base_url, p.location), p.id);
// Claude and Gemini were OpenAI-compatible providers known by their address; they got types of their own (their own
// APIs: models/anthropic.ts, models/gemini.ts). Once, so a later pick of OpenAI-compatible for them sticks.
if (!get("SELECT 1 FROM app_settings WHERE key = 'native-apis'")) {
  run("UPDATE providers SET kind = 'anthropic' WHERE kind = 'openai' AND base_url LIKE 'https://api.anthropic.com%'");
  run("UPDATE providers SET kind = 'gemini', base_url = 'https://generativelanguage.googleapis.com' WHERE kind = 'openai' AND base_url LIKE 'https://generativelanguage.googleapis.com%'");
  run("INSERT INTO app_settings (key, value) VALUES ('native-apis', '1')");
}
// Existing agent runs with a folder become single-folder Agent projects once (idempotent backfill).
for (const { agent_dir: dir } of all<{ agent_dir: string }>("SELECT DISTINCT agent_dir FROM conversations WHERE agent_dir IS NOT NULL AND agent_dir != '' AND agent_project_id IS NULL")) {
  const dirsJson = JSON.stringify([dir]);
  let row = get<{ id: string }>('SELECT id FROM agent_projects WHERE dirs_json = ?', dirsJson);
  if (!row) {
    const id = randomUUID();
    const now = Date.now();
    run('INSERT INTO agent_projects (id, name, dirs_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', id, path.basename(dir) || dir, dirsJson, now, now);
    row = { id };
  }
  run('UPDATE conversations SET agent_project_id = ? WHERE agent_dir = ? AND agent_project_id IS NULL', row.id, dir);
}

export interface ProviderRow {
  id: string;
  name: string;
  kind: 'openai' | 'anthropic' | 'gemini' | 'llamacpp' | 'sdcpp'; // anthropic, gemini: their own APIs; llamacpp, sdcpp: base_url/api_key unused, the app runs the server
  base_url: string;
  api_key: string;
  location: 'local' | 'cloud';
  category?: ProviderCategory;
  guard_json?: string;
  icon: string;
}
export interface ConversationRow {
  id: string;
  title: string;
  provider_id: string | null;
  model: string | null;
  system_prompt: string;
  params_json: string;
  leaf_id: string | null;
  project_id: string | null;
  notebook_id: string | null;
  board_id: string | null;
  agent_dir: string | null;
  agent_project_id: string | null;
  agent_json: string | null;
  agent_worktrees: string | null;
  created_at: number;
  updated_at: number;
}
export interface StudioOutputRow {
  id: string;
  notebook_id: string;
  kind: string;
  title: string;
  status: 'running' | 'done' | 'error' | 'outline'; // outline: slides waiting for the person's review (studio.ts continueStudio)
  content: string | null;
  options: string;
  conversation_id: string | null;
  error: string | null;
  provider_id: string;
  model: string;
  tokens: number | null;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  tries: number;
  sources: string;
  progress: string;
  created_at: number;
  updated_at: number;
}
export interface NotebookRow {
  id: string;
  name: string;
  icon: string; // an emoji, or ''
  created_at: number;
  updated_at: number;
}
export interface ProjectRow {
  id: string;
  name: string;
  icon: string; // an emoji, or ''
  description: string;
  instructions: string;
  local_only: number; // 1 = local providers only
  created_at: number;
  updated_at: number;
}
export interface MessageRow {
  id: string;
  conversation_id: string;
  parent_id: string | null;
  role: 'user' | 'assistant' | 'summary'; // summary: written by /compact, stands in for everything before it
  content: string;
  reasoning: string;
  attachments_json: string;
  stats_json: string | null;
  steps_json: string | null;
  model: string | null;
  auto: number;
  created_at: number;
}
export interface AgentProjectRow {
  id: string;
  name: string;
  dirs_json: string;
  created_at: number;
  updated_at: number;
}
export interface AttachmentRow {
  id: string;
  name: string;
  mime: string;
  size: number;
  text: string | null;
  created_at: number;
}
