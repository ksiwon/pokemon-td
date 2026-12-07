// Capture server for the promo pipeline (tools/reels): the game itself on port 5301 — no HMR, no file watcher and its own dep
// cache, so nothing reloads a page mid-capture. Restart it to load new source.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { aiWorkerPlugin } from '../../vite.aiWorker';

const root = resolve(import.meta.dirname, '../..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));

export default defineConfig({
  root,
  plugins: [react(), aiWorkerPlugin(pkg.version)], // the game imports virtual:ai-worker-url (vite.config.ts) — without the plugin every route past the menu is a Vite error overlay
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  cacheDir: resolve(root, 'node_modules/.vite-reels'),
  server: { host: '127.0.0.1', port: 5301, strictPort: true, hmr: false, watch: null },
});
