import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests against a real aether-backend (API mode, no mocks): sign-in, data that
 * is saved in PostgreSQL and comes back after a reload. The backend must already be running
 * (AETHER_API_URL, default http://localhost:8000) with the accounts of e2e-backend/seed.php;
 * the E2E workflow sets it up. Vite proxies /api, /sanctum and /broadcasting to it, as Caddy
 * does on the VPS, so the session cookie is same-origin.
 */
const port = Number(process.env.E2E_PORT ?? 4173)
const baseURL = `http://localhost:${port}`
const preview = Boolean(process.env.CI || process.env.E2E_PREVIEW)
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined

export default defineConfig({
  testDir: './e2e-backend',
  // Each test signs in with its own account, but sign-in is limited to 10 per minute and IP.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report-backend' }]] : 'list',
  outputDir: 'test-results-backend',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 900 },
    baseURL,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath },
  },
  webServer: {
    command: preview ? `npm run build && npx vite preview --port ${port} --strictPort` : `npx vite --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: { VITE_DATA_BACKEND: 'api' },
  },
})
