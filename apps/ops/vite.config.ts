import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The back-of-house tool (docs/BACK_OF_HOUSE.md): its own small site, for the Site Streak
// team only. It shares the main app's Firebase settings (.env files in apps/web).
export default defineConfig({
  envDir: '../web',
  server: { port: 5181, strictPort: true },
  resolve: {
    alias: {
      '@site-streak/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  plugins: [react(), tailwindcss()],
});
