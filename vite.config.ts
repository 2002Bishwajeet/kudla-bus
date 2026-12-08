/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves the repo under /kudla-bus/ until the custom domain is set; then BASE=/.
const base = process.env.BASE ?? '/kudla-bus/';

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
      },
    }),
  ],
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
  },
});
