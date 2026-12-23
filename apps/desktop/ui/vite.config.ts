import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const apiProxy = {
  // Same-origin API access for interactive dev and preview: the browser talks
  // to Vite only, and Vite forwards to the Rust server. The target is the
  // Browser development and E2E share this loopback HTTP/WebSocket proxy.
  // Host is rewritten upstream; the browser Origin must remain intact.
  '/api': {
    target: process.env.DEEPBLOCK_DEV_PROXY_TARGET ?? 'http://127.0.0.1:8000',
    changeOrigin: true,
    ws: true,
    rewrite: (path: string) => path.replace(/^\/api/, ''),
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The calendar worker is loaded after file selection. Discovering its
  // dependency then triggers a dev reload and discards the selected file.
  optimizeDeps: { include: ['ical.js'] },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    rolldownOptions: {
      input: { main:path.resolve(import.meta.dirname,'index.html'),capture:path.resolve(import.meta.dirname,'capture.html') },
      output: {
        // Keep both languages immediately available offline and cache their
        // text separately from the executable application shell.
        codeSplitting: {
          groups: [{ name: 'translations', test: /[\\/]src[\\/]i18n[\\/](en|es)\.json$/ }],
        },
      },
    },
  },
  server: {
    host: process.env.DEEPBLOCK_DEV_BIND ?? '127.0.0.1',
    port: Number(process.env.DEEPBLOCK_DEV_PORT ?? 5173),
    strictPort: true,
    allowedHosts: (process.env.DEEPBLOCK_DEV_HOSTNAMES ?? '').split(',').filter(Boolean),
    proxy: apiProxy,
  },
  preview: {
    host: process.env.DEEPBLOCK_DEV_BIND ?? '127.0.0.1',
    strictPort: true,
    proxy: apiProxy,
  },
});
