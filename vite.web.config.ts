import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const repo = fileURLToPath(new URL('.', import.meta.url));

/** `npm run web`: the panel in an ordinary browser tab, updating as files are saved. */
export default defineConfig({
  root: `${repo}src/runtime/web`,
  cacheDir: `${repo}node_modules/.vite-web`,
  plugins: [react()],
  server: { port: 5199, strictPort: true, fs: { allow: [repo] } },
});
