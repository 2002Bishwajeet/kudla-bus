import { defineConfig, devices } from '@playwright/test';

// Specs run against the production build (vite preview) so the service worker and precache are real.
// It is rebuilt here with a fake report worker origin, which specs answer through context.route.
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['html', { open: 'never' }], ['github']] : 'list',
  use: {
    baseURL: 'http://localhost:4173/',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'android-chromium', use: { ...devices['Pixel 5'] } },
    { name: 'iphone-webkit', use: { ...devices['iPhone 13'] } },
  ],
  webServer: {
    command: 'npx vite build && npm run preview -- --port 4173 --strictPort',
    env: { VITE_REPORTS_URL: 'https://reports.test' },
    timeout: 180_000,
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env.CI,
  },
});
