import { defineConfig, type ResolvedConfig } from 'vite';
import { cardArt } from './scripts/card-art.mjs';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

/* Offline application shell. Keep the login bridge and its static dependencies
   with the entry that names them. Optional wallet SDK chunks stay lazy. */
type Chunk = { file: string; css?: string[]; imports?: string[]; isEntry?: boolean };
function shellFiles(outDir: string): Set<string> {
  const m: Record<string, Chunk> = JSON.parse(readFileSync(outDir + '/.vite/manifest.json', 'utf8'));
  const keep = new Set<string>();
  const walk = (key: string) => {
    const c = m[key]; if (!c || keep.has(c.file)) return;
    keep.add(c.file); (c.css || []).forEach((f) => keep.add(f)); (c.imports || []).forEach(walk);
  };
  Object.keys(m).filter(k => m[k].isEntry || /^assets\/PrivyBridge-[\w-]+\.js$/.test(m[k].file)).forEach(walk);
  return keep;
}
// A multi-environment build can override --outDir. Read its manifest, never a stale dist.
let outputDir: string;

// Workbox retains the response headers together with the HTML. A change to
// X-Frame-Options or CSP must replace cached navigation responses as well.
function shellRevision(revision: string | null | undefined) {
  const policy = process.env.VITE_QA_ROUND === '1'
    ? readFileSync(resolve(__dirname, '../staging/security.mjs'), 'utf8')
    : readFileSync(resolve(__dirname, '../../render.platform.yaml'), 'utf8')
        .split('    name: cojam-app\n')[1]?.split('    headers:\n')[1]?.split('    routes:')[0];
  return createHash('sha256').update(revision ?? '').update(policy ?? '').digest('hex');
}

export default defineConfig({
  plugins: [
    react(),
    cardArt(resolve(__dirname, 'public/assets/pop')),
    { name: 'cojam-release-settings', configResolved({ mode, command, env }: ResolvedConfig) {
      if (mode !== 'production' || command !== 'build') return;
      if (env.VITE_API_MOCK === '1' || env.VITE_WALLET_MOCK === '1' || env.VITE_QA_ROUND === '1' || env.VITE_DEV_USER)
        throw Error('Production builds cannot use a test wallet, API or login');
      if (env.VITE_NETWORK === 'kaia') {
        const url = new URL(env.VITE_API_URL);
        if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !env.VITE_PRIVY_APP_ID?.trim())
          throw Error('Set the Kaia release API and Privy app ID');
      }
    } },
    { name: 'cojam-precache-dir', configResolved(config: ResolvedConfig) { outputDir = resolve(config.root, config.build.outDir); } },
    VitePWA({
      // DEV-PLAN 2.3: the player accepts an update ("Update ready"); API and chain responses are never cached.
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'Cojam',
        short_name: 'Cojam',
        description: 'Predict five questions a day. Earn points, convert them to CT.',
        start_url: '/login?source=pwa&topics=1',
        scope: '/',
        related_applications: [{ platform: 'webapp', url: '/manifest.webmanifest' }],
        display: 'standalone',
        orientation: 'any',
        lang: 'en',
        background_color: '#FDFDFF',
        theme_color: '#124CC4',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        importScripts: ['/push-sw.js'],
        globPatterns: ['index.html', 'assets/**/*.{js,css}', 'assets/*.svg', 'assets/img/*.svg', 'icons/*.{png,svg}'],
        globIgnores: ['**/.vite/**'],
        // keep the shell: entry chunk and its static imports (and every non JS file the patterns matched)
        manifestTransforms: [async (entries) => {
          const shell = shellFiles(outputDir);
          const manifest = entries.filter((e) => !/^assets\/.*\.(js|css)$/.test(e.url) || shell.has(e.url));
          return { manifest: manifest.map(e => e.url === 'index.html' ? {...e, revision: shellRevision(e.revision)} : e), warnings: [] };
        }],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/(qa|topics)(\/|$)/, /^\/(healthz|round\.json|status\.json|audit\.json|history\.json)(\?|$)/, /^\/launch(\/|$)/, /^\/v1\//, /^\/admin\//, /^\/dev\//],
        runtimeCaching: [
          { urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/cards\/[a-f0-9]+-(p2|v1)-\d+-\d+\.webp$/.test(url.pathname),
            handler: 'CacheFirst', options: { cacheName: 'cojam-card-art', cacheableResponse: { statuses: [200] }, expiration: { maxEntries: 48, maxAgeSeconds: 7 * 86400 } } },
          // API and chain answers are never cached (fresh balances, picks and receipts): network only
          { urlPattern: ({ url }) => /\/(v1|admin\/v1|dev\/rpc)(\/|$)/.test(url.pathname) || /(^|\.)kaia\.io$|kaiascan\.io$/.test(url.hostname), handler: 'NetworkOnly' },
          // lazy chunks (Privy, its optional screens, the Korean and Japanese font sheets): fetched on first use, then served from the cache
          { urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/.+\.(js|css)$/.test(url.pathname), handler: 'CacheFirst', options: { cacheName: 'cojam-lazy-chunks', expiration: { maxEntries: 400, maxAgeSeconds: 60 * 24 * 3600 } } },
          // self hosted font subsets (hashed, immutable): fetched the first time a page needs them, then served from the cache
          { urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/.+\.woff2$/.test(url.pathname), handler: 'CacheFirst', options: { cacheName: 'cojam-fonts', expiration: { maxEntries: 500, maxAgeSeconds: 365 * 24 * 3600 } } },
        ],
      },
    }),
  ],
  server: { port: 5180, host: true },
  preview: { port: 4180, host: true },
  build: {
    target: 'es2022',
    sourcemap: false,
    manifest: true,
    chunkSizeWarningLimit: 6000,
    // font subsets stay files (never inlined into the CSS as data URIs), so the precached CSS stays small
    assetsInlineLimit: (file: string) => (/\.woff2$/.test(file) ? false : undefined),
    // @privy-io/react-auth imports optional Solana peers; this app is EVM only (same as the spike).
    rollupOptions: { shimMissingExports: true },
  },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
} as never);
