import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';

/**
 * The app is served by Nest at the site root (app.laboura.com/ceo …; see
 * src/modules/web-app in the API). In development Vite does the same: a page
 * the browser opens (Accept: text/html) under one of the app's roots gets the
 * app, and every other request — the API calls (/auth, /payments, /ceo/…),
 * which ask for JSON — goes to the Nest API on port 3000. Keep WEB_ROOTS in
 * step with the server's WEB_APP_ROOTS.
 */
const API_TARGET = 'http://localhost:3000';
/**
 * Owner, 18 Dec 2026: "some people are not able to open the link … it is showing a plain page". Vite's default build
 * needs Chrome 107+ (2022); a cheap or old Android phone with an older browser parsed nothing and showed a blank page.
 * The pages are now built for every browser with ES modules (Chrome 64+, Android WebView 64+, iOS Safari 12+, Samsung 9+):
 * newer syntax is rewritten and only the missing functions are added (polyfills), so newer phones get no extra weight
 * worth speaking of. Older still (no ES modules at all, before 2018) gets the "open in Chrome" note from index.html.
 */
const OLD_PHONE_TARGETS = ['chrome >= 64', 'android >= 64', 'safari >= 12', 'ios_saf >= 12', 'samsung >= 9', 'firefox >= 67', 'edge >= 79'];

const WEB_ROOTS = ['login', 'ceo', 'manager', 'team-lead', 'finance', 'call-agent', 'p', 'field-app'];

function isAppPage(url: string | undefined, accept: string | undefined): boolean {
  if (!accept?.includes('text/html')) return false;
  const path = (url ?? '/').split('?')[0];
  return path === '/' || WEB_ROOTS.includes(path.replace(/^\/+/, '').split('/')[0]);
}

export default defineConfig({
  base: '/',
  plugins: [react(), legacy({ renderLegacyChunks: false, modernTargets: OLD_PHONE_TARGETS, modernPolyfills: true })],
  resolve: {
    alias: { '@': new URL('./src', import.meta.url).pathname },
  },
  server: {
    port: 5173,
    proxy: {
      // Everything except Vite's own files (/@vite, /src, /node_modules, /@fs …) and the public icons.
      '^/(?!@|src/|node_modules/|favicon\\.png|logo-mark\\.png).*': {
        target: API_TARGET,
        changeOrigin: false,
        bypass: (req) => (isAppPage(req.url, req.headers.accept) ? '/index.html' : undefined),
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    restoreMocks: true,
  },
});
