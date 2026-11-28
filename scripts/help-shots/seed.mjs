// Fills the sandbox app (API at BASE) with made-up Trevs, notebooks, chats, skills and usage for the Help screenshots.
import { execFileSync } from 'node:child_process';
import { closeSync, ftruncateSync, mkdirSync, openSync, writeFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const BASE = 'http://127.0.0.1:7381/api';
const DIR = process.env.SHOTS_DIR; // the sandbox folder (run.mjs)
const DATA = path.join(DIR, 'data');
const P = '9router';

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: body instanceof FormData ? undefined : { 'Content-Type': 'application/json' }, body: body instanceof FormData ? body : body && JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text; // a streamed reply
  }
}
const upload = async (files) => {
  const form = new FormData();
  for (const [name, text] of files) form.append('files', new Blob([text], { type: 'text/markdown' }), name);
  return api('POST', '/uploads', form);
};
const conv = async (b) => {
  const r = await api('POST', '/conversations', b);
  return r.conversation ?? r;
};
const say = (convId, content, model = 'gemini-4-neon') => api('POST', `/conversations/${convId}/messages`, { providerId: P, model, content, ui: false });

// the provider: the built-in 9router entry, pointed at the mock
await api('PUT', `/providers/${P}`, { name: '9Router', kind: 'openai', base_url: 'http://127.0.0.1:7390/v1', api_key: 'demo', location: 'cloud' });
await api('GET', `/providers/${P}/models`);
for (const model of ['gemini-4-neon', 'claude-sonnet-5-5']) await api('PUT', `/providers/${P}/stars`, { model, starred: true });

const G = (await api('POST', '/providers', { name: 'Google Gemini', kind: 'openai', base_url: 'http://127.0.0.1:7390/g/v1', api_key: 'demo', location: 'cloud' })).id;
await api('GET', `/providers/${G}/models`);

// roles
await api('PUT', '/settings/title', { choice: { providerId: G, model: 'gemini-4-hydrogen' } }).catch((e) => console.warn(e.message));
await api('PUT', '/settings/decision', { choice: { providerId: G, model: 'gemini-decision-1' } });
await api('PUT', '/settings/agent-models', { plan: { providerId: P, model: 'claude-opus-5-5' } });

// Trevs
const cpp = (await api('POST', '/projects', { name: 'C++ lab', description: 'Exercises and labs for my C++ course' })).project;
await api('PATCH', `/projects/${cpp.id}`, { icon: '🧠' });
const thesis = (await api('POST', '/projects', { name: 'Renewable energy thesis', description: 'Master thesis: chapters, interviews and my drafts' })).project;
await api('PATCH', `/projects/${thesis.id}`, {
  icon: '🌱',
  instructions: 'You are my thesis advisor. Answer in clear academic English, cite the source file when you use one, and say so when the sources do not cover a question.',
});
const thesisFiles = await upload([
  ['chapter-1-intro.md', '# Chapter 1: Introduction\n\nWhy renewable energy matters for Vietnam: demand grows 8% a year.'],
  ['chapter-2-solar.md', '# Chapter 2: Solar\n\nRooftop panels cut grid losses; utility-scale farms are cheaper per kWh.'],
  ['interview-notes.md', '# Interviews\n\nThree engineers agree that rooftop solar eases peak demand.'],
]);
await api('POST', `/projects/${thesis.id}/files`, { files: thesisFiles.map((f) => ({ id: f.id, path: f.name })) });

// notebooks
const bio = (await api('POST', '/notebooks', { name: 'Biology 101' })).notebook;
await api('PATCH', `/notebooks/${bio.id}`, { icon: '🌿' });
const bioFiles = await upload([
  ['cell-biology.md', '# Cell biology\n\nThe cell membrane controls what enters and leaves the cell. Mitochondria release energy by respiration.'],
  ['photosynthesis.md', '# Photosynthesis\n\nChloroplasts capture light; carbon dioxide and water become glucose and oxygen.'],
]);
await api('POST', `/notebooks/${bio.id}/sources`, { files: bioFiles.map((f) => ({ id: f.id })) });
const hist = (await api('POST', '/notebooks', { name: 'World history' })).notebook;
await api('PATCH', `/notebooks/${hist.id}`, { icon: '🏛️' });

// chats, oldest first
const c1 = await conv({});
await say(c1.id, 'Explain photosynthesis in two sentences.', 'gemini-4-hydrogen');
const c2 = await conv({ projectId: thesis.id });
await say(c2.id, 'Summarize chapter 2', 'claude-sonnet-5-5');
const c3 = await conv({});
await say(c3.id, 'Make a 3-day revision plan for my biology exam.');
for (const [c, title] of [[c1, 'Photosynthesis in two sentences'], [c2, 'Summary of chapter 2'], [c3, 'Biology exam revision plan']]) await api('PATCH', `/conversations/${c.id}`, { title }).catch((e) => console.warn(e.message));

// an agent project over a small folder
const app = path.join(DIR, 'work', 'study-app');
mkdirSync(path.join(app, 'src'), { recursive: true });
writeFileSync(path.join(app, 'README.md'), '# study-app\n\nA flashcard app for my exams.\n');
writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'study-app', scripts: { dev: 'vite' } }, null, 2));
writeFileSync(path.join(app, 'src', 'main.ts'), "console.log('study-app');\n");
await api('POST', '/agent-projects', { name: 'study-app', dirs: [app] });

// llama.cpp: header-only GGUF files (no weights), sparse to a real size, so its lists show local models
const MODELS = path.join(DIR, 'models');
mkdirSync(MODELS, { recursive: true });
const str = (s) => {
  const b = Buffer.from(s);
  const n = Buffer.alloc(8);
  n.writeBigUInt64LE(BigInt(b.length));
  return Buffer.concat([n, b]);
};
const u32 = (v) => Buffer.from(new Uint32Array([v]).buffer);
const u64 = (v) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(v));
  return b;
};
const header = (kv) => Buffer.concat([Buffer.from('GGUF'), u32(3), u64(0), u64(Object.keys(kv).length), ...Object.entries(kv).flatMap(([k, v]) => [str(k), u32(8), str(v)])]);

const FILES = [
  ['bge-m3-Q8_0.gguf', { 'general.architecture': 'bert', 'general.name': 'BGE M3', 'bert.pooling_type': 'cls' }, 635e6],
  ['embeddinggemma-300m-Q8_0.gguf', { 'general.architecture': 'gemma-embedding', 'general.name': 'EmbeddingGemma 300M' }, 329e6],
  ['multilingual-e5-large-Q8_0.gguf', { 'general.architecture': 'bert', 'general.name': 'Multilingual E5 Large', 'bert.pooling_type': 'mean' }, 605e6],
  ['Qwen3.5-9B-Q4_K_M.gguf', { 'general.architecture': 'qwen3', 'general.name': 'Qwen3.5 9B' }, 5.6e9],
];
for (const [name, kv, size] of FILES) {
  const p = path.join(MODELS, name);
  const fd = openSync(p, 'w');
  writeSync(fd, header(kv));
  closeSync(fd);
  try {
    execFileSync('fsutil', ['sparse', 'setflag', p]);
  } catch {}
  const fd2 = openSync(p, 'r+');
  ftruncateSync(fd2, Math.round(size));
  closeSync(fd2);
}
await api('PUT', '/llama/settings', { modelDirs: [MODELS] });

// skills, written where uploads land
const skills = {
  'citation-check': 'Checks that every claim in a draft cites a source and flags the ones that do not. Use when the user asks to check citations in a draft.',
  'exam-review': 'Builds a one-page review sheet from a chapter with key terms, formulas and three practice questions. Use when the user asks to revise a chapter before an exam.',
  'meeting-notes': 'Turns a raw meeting transcript into decisions, action items and owners. Use when the user pastes meeting notes or asks for a summary of a meeting.',
};
for (const [name, description] of Object.entries(skills)) {
  mkdirSync(path.join(DATA, 'skills', name), { recursive: true });
  writeFileSync(path.join(DATA, 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\nFollow the description.\n`);
}

// a week of usage across models, uses and chat modes
const db = new DatabaseSync(path.join(DATA, 'app.db'));
const ins = db.prepare('INSERT INTO usage_log (at, provider_id, model, kind, input, cached, output, conversation_id, notebook_id, mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const now = Date.now();
const DAY = 86_400_000;
const plan = [
  ['gemini-4-neon', 'chat', 'chat', 9000, 900],
  ['claude-sonnet-5-5', 'chat', 'agent', 26000, 2400],
  ['claude-opus-5-5', 'chat', 'agent', 30000, 3000],
  ['claude-fable-5-2', 'chat', 'agent', 40000, 4000],
  ['gemini-4-hydrogen', 'chat', 'notebook', 7000, 600],
  ['gemini-4-hydrogen', 'search', 'notebook', 900, 60],
  ['claude-haiku-5-5', 'chat', 'trev', 12000, 1200],
  ['gemini-4-hydrogen', 'studio', 'notebook', 15000, 5000],
  ['gemini-4-hydrogen', 'summary', 'notebook', 20000, 1500],
  ['gemini-embedding-001', 'embed', null, 4000, 0],
  ['gemini-4-hydrogen', 'title', null, 300, 12],
  ['gemini-decision-1', 'decision', null, 400, 2],
];
for (let d = 6; d >= 0; d--)
  for (const [model, kind, mode, inp, out] of plan) {
    const n = 1 + Math.floor(rnd() * (kind === 'chat' ? 5 : 2));
    for (let i = 0; i < n; i++) {
      const at = now - d * DAY - Math.floor(rnd() * DAY * 0.6);
      const input = Math.round(inp * (0.5 + rnd()));
      const cached = kind === 'chat' ? Math.round(input * 0.35 * rnd()) : 0;
      ins.run(at, P, model, kind, input, cached, Math.round(out * (0.5 + rnd())), null, null, mode);
    }
  }
db.prepare("UPDATE usage_log SET provider_id = ? WHERE model IN ('gemini-embedding-001', 'gemini-decision-1') OR (kind IN ('title', 'summary') AND model = 'gemini-4-hydrogen')").run(G);
db.close();
console.log('seeded', { cpp: cpp.id, thesis: thesis.id, bio: bio.id, hist: hist.id, chats: [c1.id, c2.id, c3.id] });
