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
        icons: [],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,json,webmanifest}'],
        globIgnores: ['map/**'],
      },
    }),
  ],
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
  },
});
