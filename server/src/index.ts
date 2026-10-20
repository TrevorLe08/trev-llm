import express, { type ErrorRequestHandler } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { HttpError } from './core/http.ts';
import { chat } from './routes/chat.ts';
import { conversations, messages } from './routes/conversations.ts';
import { presets } from './routes/presets.ts';
import { providers } from './routes/providers.ts';
import { tools } from './routes/tools.ts';
import { modelSettings } from './routes/model-settings.ts';
import { llama } from './routes/llama.ts';
import { uploads } from './routes/uploads.ts';
import { internetUp } from './core/network.ts';

const PORT = Number(process.env.API_PORT ?? 3001); // not PORT: dev tools set that for the Vite side
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

const app = express();

// Local-only app: block DNS rebinding (Host) and other websites posting to us (Origin).
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (!LOCAL.test(req.headers.host ?? '') || (origin && !LOCAL.test(origin.replace(/^https?:\/\//, '')))) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  next();
});
app.use(express.json({ limit: '2mb' }));

app.use('/api/providers', providers);
app.use('/api/conversations', conversations);
app.use('/api/messages', messages);
app.use('/api/presets', presets);
app.use('/api/uploads', uploads);
app.use('/api', chat);
app.use('/api', tools);
app.use('/api', modelSettings);
app.use('/api', llama);
app.get('/api/network', async (_req, res) => void res.json({ online: await internetUp() }));

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err instanceof ZodError || err instanceof multer.MulterError ? 400 : 500;
  const message = err instanceof ZodError ? err.issues.map((i) => i.message).join('; ') : err.message;
  if (status === 500) console.error(err);
  if (res.headersSent) return res.end();
  res.status(status).json({ error: message });
};
app.use(onError);

app.listen(PORT, '127.0.0.1', () => console.log(`API: http://127.0.0.1:${PORT}`));
