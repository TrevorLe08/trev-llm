import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { all, get, run, tx } from '../core/db.ts';
import { HttpError } from '../core/http.ts';
import { getJob } from '../core/jobs.ts';
import { decide } from '../tools/index.ts';
import { disconnect, finishAuth, getServer, listServers, offTools, status, type McpRow } from '../tools/mcp.ts';
import { academicEmail, academicKeys, engineName, engineStatus, saveAcademic, saveSearchConfig, SearchConfig, searchCandidates, searchConfig, searchKinds } from '../tools/search.ts';
import { ACADEMIC, openAlexLeft } from '../tools/academic.ts';
import { searchRegistry } from '../tools/mcp-registry.ts';
import { localOnlyMode } from '../chat/privacy.ts';
import { addBuiltinSkill, checkSkill, installFiles, installZip, listSkillFiles, readSkillText, removeSkill, saveSkillForm, scanSkills, suggestedSkills, writeSkillFile, zipSkill } from '../tools/skills.ts';

export const tools = Router();

// ---------- MCP servers ----------
// "lobe:<logo>", an emoji, a picture made small in the browser (a data: URL) or a picture's https address
const IconText = z
  .string()
  .trim()
  .max(60_000)
  .refine(
    (v) =>
      /^lobe:[a-z0-9-]+$/.test(v) ||
      /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) ||
      (/^https:\/\/\S+$/.test(v) && v.length <= 2000) ||
      ([...v].length <= 16 && !/[<>:/\\]/.test(v)),
    'Not an icon: pick a logo, an emoji or a picture',
  );
const Icon = z.literal('').or(IconText).default(''); // '' = the catalog's logo
const McpBody = z.discriminatedUnion('transport', [
  z.object({
    transport: z.literal('stdio'),
    name: z.string().trim().min(1).max(60),
    command: z.string().trim().min(1),
    args: z.array(z.string()).default([]),
    env: z.record(z.string(), z.string()).default({}),
    enabled: z.boolean().default(true),
    icon: Icon,
  }),
  z.object({
    transport: z.literal('http'),
    name: z.string().trim().min(1).max(60),
    url: z.url({ protocol: /^https?$/ }),
    headers: z.record(z.string(), z.string()).default({}),
    enabled: z.boolean().default(true),
    icon: Icon,
  }),
]);
type McpBody = z.infer<typeof McpBody>;

// env values and headers may hold secrets: the client only sees their keys.
const publicServer = (r: McpRow) => ({
  id: r.id,
  name: r.name,
  transport: r.transport,
  command: r.command,
  args: JSON.parse(r.args_json) as string[],
  envKeys: Object.keys(JSON.parse(r.env_json)),
  url: r.url,
  headerKeys: Object.keys(JSON.parse(r.headers_json)),
  enabled: !!r.enabled,
  icon: r.icon,
});

const sameOrigin = (a: string, b: string) => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

function save(id: string, b: McpBody, prev?: McpRow) {
  // Empty values mean "keep what was saved" so the UI never needs to know the secrets.
  const merge = (saved: string | undefined, next: Record<string, string>) => {
    const old: Record<string, string> = saved ? JSON.parse(saved) : {};
    return JSON.stringify(Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v === '' && k in old ? old[k] : v])));
  };
  const stdio = b.transport === 'stdio';
  const prevHeaders = !stdio && prev && prev.transport === 'http' && sameOrigin(b.url, prev.url) ? prev.headers_json : undefined;
  run(
    `INSERT INTO mcp_servers (id, name, transport, command, args_json, env_json, url, headers_json, enabled, icon) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, icon = excluded.icon, transport = excluded.transport, command = excluded.command, args_json = excluded.args_json,
       env_json = excluded.env_json, url = excluded.url, headers_json = excluded.headers_json, enabled = excluded.enabled,
       oauth_json = CASE WHEN url = excluded.url THEN oauth_json ELSE '{}' END`,
    id, b.name, b.transport,
    stdio ? b.command : '', JSON.stringify(stdio ? b.args : []), stdio ? merge(prev?.env_json, b.env) : '{}',
    stdio ? '' : b.url, stdio ? '{}' : merge(prevHeaders, b.headers), b.enabled ? 1 : 0, b.icon,
  );
}

// A server still starting (a first `npx -y` can take a minute) is listed as connecting, not waited for: it keeps
// connecting in the background and the page asks again.
tools.get('/mcp', async (_req, res) => {
  const rows = listServers();
  const connecting = { state: 'connecting' as const, tools: [] };
  const soon = () => new Promise<typeof connecting>((done) => setTimeout(done, 300, connecting));
  res.json(await Promise.all(rows.map(async (r) => ({ ...publicServer(r), status: await Promise.race([status(r), soon()]) }))));
});

tools.post('/mcp', (req, res) => {
  const id = randomUUID();
  save(id, McpBody.parse(req.body));
  res.json({ id });
});

// The official MCP Registry, searched by name (tools/mcp-registry.ts); "+" on a result opens the add form.
tools.get('/mcp/registry', async (req, res) => {
  if (localOnlyMode()) throw new HttpError(400, 'Local only mode is on: the MCP Registry is on the web. Turn the mode off in Settings → Privacy.');
  const { q } = z.object({ q: z.string().trim().min(1).max(100) }).parse(req.query);
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  res.json({ servers: await searchRegistry(q, ac.signal) });
});

// Claude Desktop / LM Studio style: { "mcpServers": { "name": { "command", "args", "env" } | { "url", "headers" } } }
tools.post('/mcp/import', (req, res) => {
  const { mcpServers } = z.object({ mcpServers: z.record(z.string(), z.record(z.string(), z.unknown())) }).parse(req.body);
  // every server is checked before any is saved: one bad entry adds none
  const bodies = Object.entries(mcpServers).map(([name, cfg]) => McpBody.parse({ ...cfg, name, transport: cfg.url ? 'http' : 'stdio' }));
  tx(() => bodies.forEach((b) => save(randomUUID(), b)));
  const names = bodies.map((b) => b.name);
  res.json({ added: names });
});

tools.put('/mcp/:id', async (req, res) => {
  const prev = getServer(req.params.id);
  if (!prev) throw new HttpError(404, 'MCP server not found');
  save(prev.id, McpBody.parse(req.body), prev);
  await disconnect(prev.id); // reconnect with the new settings on next use
  res.json({ ok: true });
});

// Switch one tool, or all of a server's tools ({ enabled } alone), on or off for the model.
tools.put('/mcp/:id/tools', async (req, res) => {
  const r = getServer(req.params.id);
  if (!r) throw new HttpError(404, 'MCP server not found');
  const { tool, enabled } = z.object({ tool: z.string().min(1).optional(), enabled: z.boolean() }).parse(req.body);
  const off = offTools(r);
  if (tool) void (enabled ? off.delete(tool) : off.add(tool));
  else if (enabled) off.clear();
  else for (const t of (await status(r)).tools) off.add(t.name);
  run('UPDATE mcp_servers SET disabled_tools_json = ? WHERE id = ?', JSON.stringify([...off]), r.id);
  res.json({ ok: true });
});

// Just the icon, picked on an added server: null goes back to the catalog's logo.
tools.put('/mcp/:id/icon', (req, res) => {
  const r = getServer(req.params.id);
  if (!r) throw new HttpError(404, 'MCP server not found');
  const { icon } = z.object({ icon: IconText.nullable() }).parse(req.body);
  run('UPDATE mcp_servers SET icon = ? WHERE id = ?', icon ?? '', r.id);
  res.json({ ok: true });
});

tools.delete('/mcp/:id', async (req, res) => {
  await disconnect(req.params.id);
  run('DELETE FROM mcp_servers WHERE id = ?', req.params.id);
  res.json({ ok: true });
});

// Where the sign-in page sends the browser back. Mounted before the app lock (index.ts): the tab may not carry the
// app's session, and the state check is what proves it is the sign-in this server started.
export const mcpOAuth = Router();
const page = (title: string, text: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem">` +
  `<h2>${title}</h2><p>${text.replace(/[<>&]/g, (c) => `&#${c.charCodeAt(0)};`)}</p><script>setTimeout(() => window.close(), 1500)</script>`;
mcpOAuth.get('/mcp/:id/oauth/callback', async (req, res) => {
  const q = z.object({ code: z.string().optional(), state: z.string().default(''), error: z.string().optional(), error_description: z.string().optional() }).parse(req.query);
  try {
    if (!q.code) throw new Error(q.error_description || q.error || 'The sign-in page sent no code');
    await finishAuth(req.params.id, q.code, q.state);
    res.send(page('Signed in', 'You can close this tab and go back to Trev LLM.'));
  } catch (err) {
    res.status(400).send(page('Sign-in failed', (err as Error).message));
  }
});

// ---------- Skills ----------
const findSkill = (name: string) => {
  const s = scanSkills().find((x) => x.name === name);
  if (!s) throw new HttpError(404, `No skill named "${name}"`);
  return s;
};
// busboy decodes filenames as latin1; browsers send utf8.
const utf8Name = (n: string) => Buffer.from(n, 'latin1').toString('utf8');
// The app's own skills not installed now, and adding one back
tools.get('/skills/suggested', (_req, res) => void res.json({ skills: suggestedSkills() }));
tools.post('/skills/suggested/:folder', (req, res) => {
  addBuiltinSkill(req.params.folder);
  res.json({ name: scanSkills().find((s) => path.basename(s.dir) === req.params.folder)?.name ?? req.params.folder });
});

// ?into=<name>: the upload replaces that installed skill, in its folder
const replaceInto = (into: unknown) => (typeof into === 'string' && into ? path.basename(findSkill(into).dir) : undefined);

tools.put('/skills/:name/file', (req, res) => {
  const { path: rel, text } = z.object({ path: z.string().min(1), text: z.string() }).parse(req.body);
  const skill = findSkill(req.params.name);
  writeSkillFile(skill, rel, text);
  // a new name in the front matter moves the skill's page
  res.json({ name: scanSkills().find((s) => s.dir === skill.dir)?.name ?? skill.name });
});

tools.get('/skills/:name/download', (req, res) => {
  const skill = findSkill(req.params.name);
  res.attachment(`${path.basename(skill.dir)}.zip`).type('application/zip').send(Buffer.from(zipSkill(skill)));
});

// ---------- Web search engines (tools/search.ts) ----------
// what is saved, at once; what needs the network (MCP servers, OpenAlex) is /search/live, so the page does not wait for it
const searchView = () => {
  const config = searchConfig();
  const engines = Object.fromEntries(Object.entries(config).map(([k, list]) => [k, list.map((e) => ({ ...e, name: engineName(e), status: engineStatus(e) }))]));
  const keys = academicKeys();
  return { engines, academic: { email: academicEmail(), keys: Object.fromEntries(ACADEMIC.map((id) => [id, !!keys[id]])) } };
};
tools.get('/search', (_req, res) => void res.json(searchView()));
// the search tools of the connected MCP servers, to add as engines, and what OpenAlex says is left today (null when it does not answer)
tools.get('/search/live', async (_req, res) => {
  const key = academicKeys().openalex;
  const [candidates, budget] = await Promise.all([searchCandidates(), !localOnlyMode() && key ? openAlexLeft(key, AbortSignal.timeout(5000)).catch(() => undefined) : undefined]);
  res.json({ candidates, budget: budget ?? null });
});
// the kinds a notebook's web search offers: those with an engine on (no MCP server is connected for it)
tools.get('/search/kinds', (_req, res) => void res.json(searchKinds()));
tools.put('/search', (req, res) => {
  saveSearchConfig(SearchConfig.parse(req.body));
  res.json(searchView());
});
// the key of an academic engine ('' clears it) or the email Crossref and Unpaywall are asked with ('' clears it)
const AcademicBody = z.object({
  email: z.union([z.literal(''), z.string().trim().email().max(200)]).optional(),
  key: z.object({ id: z.enum(ACADEMIC), value: z.string().trim().max(200) }).optional(),
});
tools.put('/search/academic', (req, res) => {
  saveAcademic(AcademicBody.parse(req.body));
  res.json(searchView());
});

tools.get('/skills', (_req, res) => {
  res.json({ skills: scanSkills().map((s) => ({ ...s, issues: checkSkill(s) })) });
});

const zip = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 1 } });
tools.post('/skills/upload', zip.single('file'), (req, res) => {
  if (!req.file) throw new HttpError(400, 'No .zip file selected');
  res.json({ installed: installZip(new Uint8Array(req.file.buffer), utf8Name(req.file.originalname), replaceInto(req.query.into)) });
});

// A folder picked in the browser: each part's filename is its relative path ("my-skill/scripts/a.py").
const MAX_FOLDER = 100 * 1024 * 1024;
const folderSizes = new WeakMap<Express.Request, number>();
const boundedFolderMemory: multer.StorageEngine = {
  _handleFile(req, file, cb) {
    const chunks: Buffer[] = [];
    let fileBytes = 0;
    let failed = false;
    const fail = (err: Error) => {
      if (failed) return;
      failed = true;
      file.stream.resume();
      cb(err);
    };
    file.stream.on('data', (chunk: Buffer) => {
      if (failed) return;
      fileBytes += chunk.length;
      if (fileBytes > 20 * 1024 * 1024) return fail(new HttpError(413, 'A file in the folder is larger than 20 MB'));
      const total = (folderSizes.get(req) ?? 0) + chunk.length;
      if (total > MAX_FOLDER) return fail(new HttpError(413, 'The folder is larger than 100 MB'));
      folderSizes.set(req, total);
      chunks.push(chunk);
    });
    file.stream.on('limit', () => fail(new HttpError(413, 'A file in the folder is larger than 20 MB')));
    file.stream.on('end', () => {
      if (!failed) cb(null, { buffer: Buffer.concat(chunks), size: fileBytes } as Partial<Express.Multer.File>);
    });
    file.stream.on('error', (err) => fail(err));
  },
  _removeFile(_req, file, cb) {
    (file as Partial<Express.Multer.File>).buffer = undefined;
    cb(null);
  },
};
const folder = multer({ storage: boundedFolderMemory, preservePath: true, limits: { fileSize: 20 * 1024 * 1024, files: 2000 } });
tools.post(
  '/skills/upload-folder',
  (req, _res, next) => next(Number(req.headers['content-length'] ?? 0) > MAX_FOLDER ? new HttpError(413, 'The folder is larger than 100 MB') : undefined),
  folder.array('files'),
  (req, res) => {
    const parts = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (!parts.length) throw new HttpError(400, 'The folder is empty');
    const files = Object.fromEntries(parts.map((f) => [utf8Name(f.originalname).replaceAll('\\', '/'), new Uint8Array(f.buffer)]));
    res.json({ installed: installFiles(files, 'skill', replaceInto(req.query.into)) });
  },
);

// The skill form (new, or ?edit=<name>): its fields, the files added (each part's filename is its path in the skill)
// and `remove`, a JSON list of paths to delete. Answers the skill's name, for its page.
tools.post(
  '/skills/save',
  (req, _res, next) => next(Number(req.headers['content-length'] ?? 0) > MAX_FOLDER ? new HttpError(413, 'The files are larger than 100 MB') : undefined),
  folder.array('files'),
  (req, res) => {
    const f = z.object({ name: z.string(), description: z.string().default(''), instructions: z.string(), remove: z.string().default('[]') }).parse(req.body);
    let remove: unknown = null;
    try {
      remove = JSON.parse(f.remove);
    } catch {
      // not JSON: refused just below
    }
    const parts = (req.files as Express.Multer.File[] | undefined) ?? [];
    const files = Object.fromEntries(parts.map((p) => [utf8Name(p.originalname), new Uint8Array(p.buffer)]));
    const editing = typeof req.query.edit === 'string' ? findSkill(req.query.edit) : undefined;
    const dir = saveSkillForm({ ...f, files, remove: z.array(z.string(), { message: '`remove` must be a JSON list of paths' }).parse(remove) }, editing?.dir);
    res.json({ name: scanSkills().find((s) => s.dir === dir)?.name ?? f.name });
  },
);

tools.get('/skills/:name/files', (req, res) => {
  res.json({ files: listSkillFiles(findSkill(req.params.name)) });
});

tools.get('/skills/:name/file', (req, res) => {
  const p = z.string().min(1).parse(req.query.path);
  res.json(readSkillText(findSkill(req.params.name), p));
});

tools.put('/skills/enabled', (req, res) => {
  const { dir, enabled } = z.object({ dir: z.string(), enabled: z.boolean() }).parse(req.body);
  run(enabled ? 'DELETE FROM skill_disabled WHERE dir = ?' : 'INSERT OR IGNORE INTO skill_disabled VALUES (?)', dir);
  res.json({ ok: true });
});

tools.put('/skills/settings', (req, res) => {
  const { dir, scope, manual } = z
    .object({
      dir: z.string().min(1),
      scope: z.enum(['both', 'agent', 'chat']).nullable().optional(),
      manual: z.boolean().nullable().optional(),
    })
    .parse(req.body);
  if (!scanSkills().some((s) => s.dir === dir)) throw new HttpError(404, 'Skill not found');
  const prev = get<{ scope: string | null; manual: number | null }>('SELECT scope, manual FROM skill_settings WHERE dir = ?', dir);
  const nextScope = scope === undefined ? (prev?.scope ?? null) : scope;
  const nextManual = manual === undefined ? (prev?.manual ?? null) : manual === null ? null : manual ? 1 : 0;
  if (nextScope === null && nextManual === null) run('DELETE FROM skill_settings WHERE dir = ?', dir);
  else
    run(
      `INSERT INTO skill_settings (dir, scope, manual) VALUES (?, ?, ?)
       ON CONFLICT(dir) DO UPDATE SET scope = excluded.scope, manual = excluded.manual`,
      dir, nextScope, nextManual,
    );
  res.json({ ok: true });
});

tools.delete('/skills', (req, res) => {
  removeSkill(z.object({ dir: z.string() }).parse(req.body).dir);
  res.json({ ok: true });
});

// ---------- approvals ----------
tools.post('/tool-calls/decide', (req, res) => {
  const { messageId, callId, decision, note } = z.object({ messageId: z.string(), callId: z.string(), decision: z.enum(['allow', 'always', 'deny']), note: z.string().max(4000).default('') }).parse(req.body);
  const ok =
    decide(`${messageId}/${callId}`, decision, note) ||
    [...(getJob(messageId)?.messageIds ?? [])].some((id) => id !== messageId && decide(`${id}/${callId}`, decision, note));
  if (!ok) throw new HttpError(404, 'This tool call is no longer awaiting approval');
  res.json({ ok: true });
});

tools.get('/tool-allow', (_req, res) => {
  res.json(all<{ key: string }>('SELECT key FROM tool_allow ORDER BY key').map((r) => r.key));
});

tools.delete('/tool-allow', (req, res) => {
  run('DELETE FROM tool_allow WHERE key = ?', z.object({ key: z.string() }).parse(req.body).key);
  res.json({ ok: true });
});
