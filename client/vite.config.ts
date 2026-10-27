import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { ensureEmoji } from './scripts/emoji.mjs';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'emoji-pictures',
      buildStart: ensureEmoji,
      // Vite serves public/ as "no-cache", so the picker asked again for every picture it showed. They only change with
      // the emoji package (scripts/emoji.mjs), so the browser may keep them; Vite keeps a Cache-Control already set.
      configureServer: (server) =>
        void server.middlewares.use('/emoji/', (_req, res, next) => {
          res.setHeader('Cache-Control', 'public, max-age=2592000');
          next();
        }),
    },
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 7331, strictPort: true, proxy: { '/api': `http://127.0.0.1:${process.env.API_PORT ?? 7332}` } },
});
