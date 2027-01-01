import { defineConfig, type ResolvedConfig } from 'vite';
import { cardArt } from './scripts/card-art.mjs';
import { build as bundle } from 'esbuild';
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
  // Keep the small, hashed maintenance renderer with its matching shell.
  // It stays a dynamic import and is executed only on the maintenance route.
  Object.keys(m).filter(k => m[k].isEntry || k === 'src/screens/siteCrew.ts' || /^assets\/PrivyBridge-[\w-]+\.js$/.test(m[k].file)).forEach(walk);
  return keep;
}
// A multi-environment build can override --outDir. Read its manifest, never a stale dist.
let outputDir: string;
let launchFile: string;
let earlyQA = false;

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
    // An external classic script respects script-src 'self'. Hint it before
    // the main module, and include the exact same file in the offline shell.
    {
      name: 'cojam-early-launch',
      apply: 'build',
      async buildStart(this: import('rollup').PluginContext) {
        const result=await bundle({
          entryPoints:[resolve(__dirname,'src/pwa/launch.ts')], platform:'browser',
          target:'es2022', write:false, bundle:true, format:'iife', minify:true,
          define:{'import.meta.env.VITE_QA_ROUND':JSON.stringify(earlyQA?'1':'0')}
        });
        const source=result.outputFiles[0].contents;
        launchFile='assets/launch-'+createHash('sha256').update(source).digest('hex').slice(0,12)+'.js';
        this.emitFile({type:'asset', fileName:launchFile, source});
      },
      configResolved({mode,env}: ResolvedConfig) {
        earlyQA=mode==='mock' && env.VITE_API_MOCK==='1' && env.VITE_QA_ROUND==='1';
      },
      transformIndexHtml: {
        order:'post',
        handler(html:string) {
          const css=readFileSync(resolve(__dirname,'src/pwa/launch.css'),'utf8');
          // Preload the app styles as usual, but place the render-blocking
          // stylesheet after the independently styled brand. No inline JS.
          const styles:string[]=[];
          const page=html.replace(/<link rel="stylesheet"[^>]*>/g, link=>{
            styles.push(link);
            return link.replace('rel="stylesheet"', 'rel="preload" as="style"');
          });
          return page.replace('<head>', '<head>\n<link rel="preload" href="/'+launchFile+'" as="script" fetchpriority="high">')
            .replace('</head>', '<style>'+css+'</style>\n</head>')
            .replace('<div id="root"></div>', '<div id="root"></div>\n<script async fetchpriority="high" src="/'+launchFile+'"></script>\n'+styles.join('\n'));
        }
      }
    },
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
          shell.add(launchFile);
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
          // Fetch animated 3D renders only on slow devices, then reuse the hashed pair.
          { urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/site(Idle|Lift)-[\w-]+\.webp$/.test(url.pathname),
            handler: 'CacheFirst', options: { cacheName: 'cojam-site-frames', expiration: { maxEntries: 4, maxAgeSeconds: 30 * 86400 } } },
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
