import { test, expect, enterDemo, euros, type Page } from './fixtures'

function wallet(page: Page, name: string) {
  return page.getByRole('main').getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) })
}

/** Current balance of a wallet card: the first amount on it. */
async function walletBalance(page: Page, name: string): Promise<number> {
  return settled(async () => euros((await wallet(page, name).getByText(/^[−-]?[\d.]+,\d{2} €$/).first().textContent()) ?? ''))
}

async function totalBalance(page: Page): Promise<number> {
  const amount = page.getByRole('region', { name: 'Resumen financiero' }).getByText('Saldo actual').locator('xpath=following-sibling::p[1]')
  return settled(async () => euros((await amount.textContent()) ?? ''))
}

/** Amounts count up when they appear or change: read until two reads in a row agree. */
async function settled(read: () => Promise<number>): Promise<number> {
  let last = await read()
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 250))
    const next = await read()
    if (next === last) return next
    last = next
  }
  return last
}

/** Opens "Añadir movimiento" and returns the form (the histórico has a "Concepto" box too). */
async function openNewMovement(page: Page) {
  await page.getByRole('button', { name: 'Añadir movimiento' }).click()
  const heading = page.getByRole('heading', { name: 'Registrar movimiento manual' })
  await expect(heading).toBeVisible()
  return page
    .locator('div')
    .filter({ has: heading })
    .filter({ has: page.getByRole('button', { name: 'Registrar movimiento' }) })
    .last()
}

test.describe('Movimientos', () => {
  test.beforeEach(async ({ page }) => {
    await enterDemo(page)
  })

  test('un gasto en efectivo sale de la cartera Efectivo', async ({ page }) => {
    const before = await walletBalance(page, 'Efectivo')
    const form = await openNewMovement(page)
    const save = form.getByRole('button', { name: 'Registrar movimiento' })
    await expect(save).toBeDisabled()
    await form.getByRole('textbox', { name: 'Concepto' }).fill('Churros E2E')
    await form.getByRole('spinbutton', { name: 'Importe (€)' }).fill('3.20')
    await expect(save).toBeEnabled()
    await save.click()
    await expect(page.getByRole('heading', { name: 'Registrar movimiento manual' })).toHaveCount(0)
    await expect.poll(() => walletBalance(page, 'Efectivo')).toBeCloseTo(before - 3.2, 2)
  })

  test('un ingreso por banco sube el saldo y aparece en el histórico', async ({ page }) => {
    const before = await totalBalance(page)
    const form = await openNewMovement(page)
    await form.getByRole('button', { name: 'Ingreso', exact: true }).click()
    await form.getByRole('textbox', { name: 'Concepto' }).fill('Bizum cena E2E')
    await form.getByRole('spinbutton', { name: 'Importe (€)' }).fill('25')
    const bank = form.getByRole('button', { name: /^Banco/ })
    if (await bank.isVisible()) await bank.click()
    await form.getByRole('button', { name: 'Registrar movimiento' }).click()
    await expect.poll(() => totalBalance(page)).toBeCloseTo(before + 25, 2)

    await page.getByRole('button', { name: 'Histórico' }).click()
    await expect(page.getByText('Bizum cena E2E').first()).toBeVisible()
  })

  test('borrar un movimiento devuelve el saldo', async ({ page }) => {
    const before = await totalBalance(page)
    const form = await openNewMovement(page)
    await form.getByRole('textbox', { name: 'Concepto' }).fill('Para borrar E2E')
    await form.getByRole('spinbutton', { name: 'Importe (€)' }).fill('7')
    await form.getByRole('button', { name: 'Registrar movimiento' }).click()
    await expect.poll(() => totalBalance(page)).toBeCloseTo(before - 7, 2)

    const recent = page.getByRole('region', { name: 'Actividad reciente' })
    // On a phone the list is compact (no row actions) until it is opened in full.
    const showAll = recent.getByRole('button', { name: 'Ver todos y buscar' })
    if (await showAll.isVisible()) await showAll.click()
    const edit = page.getByRole('button', { name: 'Editar concepto de Para borrar E2E' })
    const row = recent
      .locator('div')
      .filter({ has: edit })
      .filter({ has: page.getByRole('button', { name: 'Eliminar movimiento' }) })
      .last()
    await row.getByRole('button', { name: 'Eliminar movimiento' }).click()
    await expect(page.getByText('¿Eliminar el movimiento "Para borrar E2E"')).toBeVisible()
    await page.getByRole('button', { name: 'Eliminar', exact: true }).click()
    await expect(recent.getByRole('button', { name: 'Editar concepto de Para borrar E2E' })).toHaveCount(0)
    await expect.poll(() => totalBalance(page)).toBeCloseTo(before, 2)
  })

  test('ocultar y mostrar cifras sin PIN', async ({ page }) => {
    await page.getByRole('button', { name: 'Bloquear datos' }).click()
    await expect(page.getByRole('heading', { name: 'Cifras ocultas' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Resumen financiero' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Mostrar cifras' }).click()
    await expect(page.getByRole('region', { name: 'Resumen financiero' })).toBeVisible()
  })
})
