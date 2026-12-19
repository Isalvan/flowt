import { test as base, expect, type Page } from '@playwright/test'

export { expect }
export type { Page }

/** Accounts created by e2e-backend/seed.php: e2eN@example.test / e2e-password-N. */
export interface Account {
  email: string
  password: string
}

export function account(n: number): Account {
  return { email: `e2e${n}@example.test`, password: `e2e-password-${n}` }
}

/** Other hosts are cut so a run does not depend on the network; the backend is same-origin. */
export const test = base.extend<{ page: Page }>({
  page: async ({ page, baseURL }, use) => {
    const origin = new URL(baseURL ?? 'http://localhost').origin
    await page.route(
      (url) => url.origin !== origin && !url.protocol.startsWith('data') && !url.protocol.startsWith('blob'),
      (route) => route.abort(),
    )
    await use(page)
  },
})

export const PIN = '1357'

/** Signs in with the email form of the sign-in screen. */
export async function signIn(page: Page, who: Account): Promise<void> {
  await page.goto('/entrar')
  const form = page.getByRole('form', { name: 'Acceder con tu cuenta de Aether' })
  await form.getByRole('textbox', { name: 'Correo' }).fill(who.email)
  await form.getByRole('textbox', { name: 'Contraseña' }).fill(who.password)
  await form.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('navigation', { name: 'Secciones' })).toBeVisible()
}

async function typePin(page: Page) {
  for (const digit of PIN) await page.getByRole('button', { name: digit, exact: true }).click()
}

/** A real account keeps its figures hidden until there is a PIN: create it (twice) or type it. */
export async function unlock(page: Page): Promise<void> {
  const create = page.getByRole('button', { name: 'Crear PIN', exact: true })
  const unlockButton = page.getByRole('main').getByRole('button', { name: 'Desbloquear', exact: true })
  await expect(create.or(unlockButton)).toBeVisible()
  // Until /flowt/settings answers, an account that has a PIN briefly shows "Crear PIN".
  await page.waitForLoadState('networkidle')
  if (await create.isVisible()) {
    await create.click()
    await expect(page.getByRole('heading', { name: 'Configura tu PIN' })).toBeVisible()
    await typePin(page)
    await expect(page.getByRole('heading', { name: 'Confirma tu PIN' })).toBeVisible()
    await typePin(page)
  } else {
    await unlockButton.click()
    await expect(page.getByRole('heading', { name: 'Seguridad PIN' })).toBeVisible()
    await typePin(page)
  }
  await expect(page.getByRole('region', { name: 'Actividad reciente' })).toBeVisible()
}

/** GET on the backend with the page's session (same cookies). */
export async function apiGet<T = unknown>(page: Page, path: string): Promise<T> {
  const response = await page.request.get(path, { headers: { Accept: 'application/json' } })
  expect(response.status(), `${path} → ${response.status()}`).toBe(200)
  return (await response.json()) as T
}
