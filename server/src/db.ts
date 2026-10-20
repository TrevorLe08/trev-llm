import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(import.meta.dirname, '../data')); // DATA_DIR: run a test instance on separate data
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const SKILLS_DIR = path.join(DATA_DIR, 'skills'); // skills uploaded as .zip
mkdirSync(UPLOAD_DIR, { recursive: true });
mkdirSync(SKILLS_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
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
CREATE TABLE IF NOT EXISTS mcp_servers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, transport TEXT NOT NULL,
  command TEXT NOT NULL DEFAULT '', args_json TEXT NOT NULL DEFAULT '[]', env_json TEXT NOT NULL DEFAULT '{}',
  url TEXT NOT NULL DEFAULT '', headers_json TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS skill_disabled (dir TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS tool_allow (key TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS llama_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS llama_config (model TEXT PRIMARY KEY, args_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS model_settings (provider_id TEXT NOT NULL, model TEXT NOT NULL, system_prompt TEXT NOT NULL DEFAULT '', params_json TEXT NOT NULL DEFAULT '{}', PRIMARY KEY (provider_id, model));
CREATE TABLE IF NOT EXISTS model_stars (provider_id TEXT NOT NULL, model TEXT NOT NULL, PRIMARY KEY (provider_id, model));
`);
// Tool-using replies store their rounds (text + tool calls) here; added after the first release.
if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('messages', 'steps_json')) db.exec('ALTER TABLE messages ADD COLUMN steps_json TEXT');
// 1 = the model of this reply was picked by "auto".
if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get('messages', 'auto')) db.exec('ALTER TABLE messages ADD COLUMN auto INTEGER NOT NULL DEFAULT 0');

export const all = <T>(sql: string, ...params: SQLInputValue[]) => db.prepare(sql).all(...params) as T[];
export const get = <T>(sql: string, ...params: SQLInputValue[]) => db.prepare(sql).get(...params) as T | undefined;
export const run = (sql: string, ...params: SQLInputValue[]) => db.prepare(sql).run(...params);

if (!get('SELECT 1 FROM providers LIMIT 1')) {
  run(`INSERT INTO providers VALUES ('lmstudio', 'LM Studio', 'lmstudio', 'http://localhost:1234/v1', '')`);
  run(`INSERT INTO providers VALUES ('9router', '9router', 'openai', 'http://localhost:20128/v1', '')`);
}
// llama.cpp run by this app (added later): created once, so deleting it sticks.
if (!get("SELECT 1 FROM llama_settings WHERE key = 'seeded'")) {
  run(`INSERT OR IGNORE INTO providers VALUES ('llamacpp', 'llama.cpp', 'llamacpp', '', '')`);
  run("INSERT INTO llama_settings (key, value) VALUES ('seeded', '1')");
}

export interface ProviderRow {
  id: string;
  name: string;
  kind: 'lmstudio' | 'openai' | 'llamacpp'; // llamacpp: base_url/api_key unused, the app runs the server
  base_url: string;
  api_key: string;
}
export interface ConversationRow {
  id: string;
  title: string;
  provider_id: string | null;
  model: string | null;
  system_prompt: string;
  params_json: string;
  leaf_id: string | null;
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
export interface AttachmentRow {
  id: string;
  name: string;
  mime: string;
  size: number;
  text: string | null;
}
