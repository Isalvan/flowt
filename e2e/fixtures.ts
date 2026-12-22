import { test as base, expect, type Page } from '@playwright/test'

/**
 * The suite never talks to a real aether-backend: without a session the backend answers 401,
 * which is what the app sees before anyone signs in. The demo works entirely in the browser.
 * Requests to other hosts (Google, fonts) are cut so a run does not depend on the network.
 */
export const test = base.extend<{ page: Page }>({
  page: async ({ page, baseURL }, use) => {
    const origin = new URL(baseURL ?? 'http://localhost').origin
    await page.route(
      (url) => url.origin !== origin && !url.protocol.startsWith('data') && !url.protocol.startsWith('blob'),
      (route) => route.abort(),
    )
    // Only the backend's own paths: in dev mode Vite also serves modules under /src/api/.
    await page.route((url) => url.pathname === '/sanctum/csrf-cookie', (route) => route.fulfill({ status: 204 }))
    await page.route((url) => /^\/(api|broadcasting)\//.test(url.pathname), (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ message: 'Unauthenticated.' }) }),
    )
    await use(page)
  },
})

export { expect }
export type { Page }

/** Opens the sign-in screen and enters the demo; waits until the dashboard shows. */
export async function enterDemo(page: Page): Promise<void> {
  await page.goto('/entrar')
  await page.getByRole('button', { name: 'Explorar en modo demo' }).click()
  await expect(page.getByRole('region', { name: 'Resumen financiero' })).toBeVisible()
}

/** The app's section tabs (top bar on desktop, bottom bar on mobile). */
export function sections(page: Page) {
  return page.getByRole('navigation', { name: 'Secciones' })
}

/** Parses an amount written the Spanish way ("1.234,56 €", "−3,40 €") into a number. */
export function euros(text: string): number {
  const clean = text.replace(/[^\d,.\-−+]/g, '').replace(/−/g, '-').replace(/\./g, '').replace(',', '.')
  const value = Number(clean)
  if (Number.isNaN(value)) throw new Error(`No es un importe: ${text}`)
  return value
}
