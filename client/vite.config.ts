import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { ensureEmoji } from './scripts/emoji.mjs';

export default defineConfig({
  plugins: [react(), tailwindcss(), { name: 'emoji-pictures', buildStart: ensureEmoji }],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 7331, strictPort: true, proxy: { '/api': `http://127.0.0.1:${process.env.API_PORT ?? 7332}` } },
});
