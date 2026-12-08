/// <reference types="vitest/config" />
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves the repo under /kudla-bus/ until the custom domain is set; then BASE=/.
const base = process.env.BASE ?? '/kudla-bus/';
const MAP_CHUNK = /^assets\/(map|maplibre-gl-worker)-/;
const MAP_PUBLIC = 'public/map';

function offlineMapList(): Plugin {
  return {
    name: 'offline-map-list',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle)
        .filter((f) => MAP_CHUNK.test(f.fileName))
        .map((f) => ({ path: f.fileName, bytes: Buffer.byteLength(f.type === 'chunk' ? f.code : f.source) }));
      const files = readdirSync(MAP_PUBLIC, { recursive: true, encoding: 'utf8' })
        .map((p) => ({ path: `map/${p}`, stat: statSync(join(MAP_PUBLIC, p)) }))
        .filter((f) => f.stat.isFile() && f.path !== 'map/README.md')
        .map((f) => ({ path: f.path, bytes: f.stat.size }));
      this.emitFile({ type: 'asset', fileName: 'offline-map.json', source: JSON.stringify([...chunks, ...files]) });
    },
  };
}

export default defineConfig({
  base,
  build: { target: 'es2019' },
  worker: { format: 'es' },
  plugins: [
    preact(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'Kudla Bus',
        short_name: 'Kudla Bus',
        description: 'Which bus do I take in Mangalore, and where do I catch it? Works offline.',
        theme_color: '#ffc928',
        background_color: '#f5f3f1',
        display: 'standalone',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Precache everything Nearby, Plan and Routes need: shell, worker chunk, network.json, icons.
      // The map (public/map/**, the lazy MapLibre chunk and its worker) downloads separately, on Wi-Fi or from Settings.
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,json,webmanifest}'],
        globIgnores: ['map/**', 'assets/map-*', 'assets/maplibre-gl-worker-*'],
        runtimeCaching: [
          {
            urlPattern: new RegExp(`${base}(map/|assets/(map|maplibre-gl-worker)-)`),
            handler: 'CacheFirst',
            // MapLibre reads mangalore.pmtiles in byte ranges: only the whole file (200) is stored, and ranges are cut from it.
            // Servers may answer with `Vary: Origin`, and module imports send Origin while the download's fetch() does not.
            options: {
              cacheName: 'kudla-bus-map',
              rangeRequests: true,
              cacheableResponse: { statuses: [200] },
              matchOptions: { ignoreVary: true },
            },
          },
        ],
      },
    }),
    offlineMapList(),
  ],
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
  },
});
