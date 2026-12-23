import express, { type ErrorRequestHandler } from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { ZodError } from 'zod';
import { HttpError, localOnly } from './core/http.ts';
import { chat } from './routes/chat.ts';
import { conversations, messages } from './routes/conversations.ts';
import { presets } from './routes/presets.ts';
import { notebooks } from './routes/notebooks.ts';
import { projects } from './routes/projects.ts';
import { agentProjects } from './routes/agent-projects.ts';
import { settings } from './routes/settings.ts';
import { auth } from './routes/auth.ts';
import { requireUnlocked } from './core/auth.ts';
import { pageLib } from './chat/pages.ts';
import { sweepUnsentUploads } from './chat/store.ts';
import { providers } from './routes/providers.ts';
import { mcpOAuth, tools } from './routes/tools.ts';
import { modelSettings } from './routes/model-settings.ts';
import { llama } from './routes/llama.ts';
import { sd } from './routes/sd.ts';
import { stopSd } from './models/sd.ts';
import { installSdIfAsked } from './models/sd-install.ts';
import { uploads } from './routes/uploads.ts';
import { boards } from './routes/boards.ts';
import { markInterruptedItems } from './chat/boards.ts';
import { usage } from './routes/usage.ts';
import { backfillUsage } from './core/usage.ts';
import { internetUp } from './core/network.ts';
import { startImages } from './rag/images.ts';
import { resumeOcr } from './rag/ocr.ts';
import { startSummaries } from './chat/summaries.ts';
import { markInterruptedRuns } from './chat/generate.ts';
import { closeAllMcp, warmMcp } from './tools/mcp.ts';
import { seedBuiltinSkills } from './tools/skills.ts';
import { closeAllBrowsers } from './agent/browser.ts';
import { closeAllTerminals } from './agent/terminal.ts';
import { sweepWorktrees } from './agent/worktree.ts';

const PORT = Number(process.env.API_PORT ?? 7332); // not PORT: dev tools set that for the Vite side

const app = express();

app.use(localOnly);
app.use(express.json({ limit: '2mb' }));
app.use('/api/auth', auth);
app.use('/api', mcpOAuth); // MCP sign-in callback, checked by its OAuth state
app.use('/api', requireUnlocked); // with an app password set, everything below needs an unlocked session
// Libraries for the pages the AI writes (chat/pages.ts): the app reads them and puts them inline in the page, whose
// sandboxed frame loads nothing over the network.
app.get('/api/page-libs/:name', (req, res) => {
  const js = pageLib(req.params.name);
  if (!js) return void res.status(404).end();
  res.set({ 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'private, max-age=86400' });
  res.send(js);
});

app.use('/api/providers', providers);
app.use('/api/conversations', conversations);
app.use('/api/messages', messages);
app.use('/api/presets', presets);
app.use('/api/projects', projects);
app.use('/api/agent-projects', agentProjects);
app.use('/api/notebooks', notebooks);
app.use('/api/uploads', uploads);
app.use('/api/boards', boards);
app.use('/api', chat);
app.use('/api', tools);
app.use('/api', modelSettings);
app.use('/api', llama);
app.use('/api', sd);
app.use('/api/settings', settings);
app.use('/api/usage', usage);
app.get('/api/network', async (_req, res) => void res.json({ online: await internetUp() }));

// The built page (pnpm app: scripts/start.mjs), so one server runs the whole app; in dev Vite serves it instead.
const DIST = fileURLToPath(new URL('../../client/dist/', import.meta.url));
const PUBLIC_FAVICON = fileURLToPath(new URL('../../client/public/favicon.ico', import.meta.url));
app.get('/favicon.ico', (_req, res, next) => {
  const distFavicon = path.join(DIST, 'favicon.ico');
  const icon = existsSync(distFavicon) ? distFavicon : existsSync(PUBLIC_FAVICON) ? PUBLIC_FAVICON : null;
  if (!icon) return next();
  res.sendFile(icon);
});
if (existsSync(DIST)) {
  app.use(express.static(DIST, { index: false, setHeaders: (res, file) => /[\\/]assets[\\/]/.test(file) && res.setHeader('Cache-Control', 'public, max-age=31536000, immutable') }));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(DIST, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } })); // the app's own routes
}

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err instanceof ZodError || err instanceof multer.MulterError ? 400 : 500;
  const message = err instanceof ZodError ? err.issues.map((i) => i.message).join('; ') : err.message;
  if (status === 500) console.error(err);
  if (res.headersSent) return res.end();
  res.status(status).json({ error: message, ...(err instanceof HttpError ? err.extra : undefined) });
};
app.use(onError);

sweepUnsentUploads();
markInterruptedItems(); // pictures and clips on the Generation page, too
markInterruptedRuns(); // agent runs the last stop cut short
void sweepWorktrees().catch((err: Error) => console.error(`Worktree sweep: ${err.message}`)); // worktrees of chats deleted meanwhile
backfillUsage(); // a database from before the usage log: what its chats, Studio and summaries still hold
resumeOcr(); // scans left unread when the app stopped, and sources with garbled pages
startImages(); // pictures of the sources not looked through yet
startSummaries(); // summaries left unfinished
seedBuiltinSkills(); // the skills that come with the app, each once
installSdIfAsked(stopSd); // stable-diffusion.cpp, when its box was ticked on the first start
app.listen(PORT, '127.0.0.1', () => {
  console.log(`API: http://127.0.0.1:${PORT}`);
  warmMcp();
});

// One orderly stop for Ctrl+C and SIGTERM: MCP servers and browsers close first (a few seconds at most), then the 'exit'
// handlers stop llama.cpp and background commands. A second signal leaves at once.
let stopping = false;
async function shutdown() {
  if (stopping) process.exit(1);
  stopping = true;
  await Promise.race([Promise.allSettled([closeAllMcp(), closeAllBrowsers()]), new Promise((r) => setTimeout(r, 3000).unref())]);
  closeAllTerminals();
  process.exit(0);
}
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void shutdown());
