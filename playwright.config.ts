import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests of the Flowt build served from the VPS (API mode, aether-backend), driven
 * through the demo: it needs no account and no backend, so the suite runs anywhere.
 *
 * - CI: production build + `vite preview`, the same bundle the VPS serves.
 * - Locally: `npm run test:e2e` starts Vite in dev mode (faster); E2E_PREVIEW=1 uses the build.
 * - E2E_BASE_URL points the suite at an app that is already running and skips the web server.
 * - PLAYWRIGHT_CHROMIUM_PATH uses a Chromium already on the machine instead of the downloaded one.
 */
const port = Number(process.env.E2E_PORT ?? 4173)
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`
const preview = Boolean(process.env.CI || process.env.E2E_PREVIEW)
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    // The PWA service worker would cache the shell between tests.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath },
  },
  projects: [
    { name: 'escritorio', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'movil', use: { ...devices['Pixel 7'] } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: preview
          ? `npm run build && npx vite preview --port ${port} --strictPort`
          : `npx vite --port ${port} --strictPort`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 240_000,
        // The build the VPS serves: API mode against aether-backend.
        env: { VITE_DATA_BACKEND: 'api' },
      },
})
