import { test, expect, enterDemo, sections } from './fixtures'

test.describe('Carteras', () => {
  test('crear una cartera con porcentaje y objetivo', async ({ page }) => {
    await enterDemo(page)
    await page.getByRole('button', { name: 'Nueva cartera' }).click()
    const create = page.getByRole('button', { name: 'Crear cartera' })
    await expect(create).toBeDisabled()
    await page.getByRole('textbox', { name: 'Nombre de la cartera' }).fill('Coche E2E')
    await page.getByRole('spinbutton', { name: 'Porcentaje asignado (%)' }).fill('5')
    await page.getByRole('spinbutton', { name: 'Objetivo de ahorro (€)' }).fill('3000')
    await create.click()
    const card = page.getByRole('main').getByRole('article').filter({ has: page.getByRole('heading', { name: 'Coche E2E' }) })
    await expect(card).toBeVisible()
    await expect(card).toContainText('5% de cada ingreso')
    await expect(card).toContainText('3.000,00 €')
  })

  test('los datos de la demo siguen ahí al recargar', async ({ page }) => {
    await enterDemo(page)
    await page.getByRole('button', { name: 'Nueva cartera' }).click()
    await page.getByRole('textbox', { name: 'Nombre de la cartera' }).fill('Persistente E2E')
    await page.getByRole('spinbutton', { name: 'Porcentaje asignado (%)' }).fill('1')
    await page.getByRole('button', { name: 'Crear cartera' }).click()
    await expect(page.getByRole('heading', { name: 'Persistente E2E' })).toBeVisible()
    await page.reload()
    await page.getByRole('button', { name: 'Explorar en modo demo' }).click()
    await expect(page.getByRole('heading', { name: 'Persistente E2E' })).toBeVisible()
  })
})

test.describe('Correos del banco', () => {
  test('registrar un correo pendiente lo saca de la lista', async ({ page }) => {
    await enterDemo(page)
    await sections(page).getByRole('button', { name: /Correos/ }).click()
    await expect(page.getByRole('heading', { name: 'Pendientes (2)' })).toBeVisible()
    await page.getByRole('button', { name: /^Gmail ID .*DISCORD|^Gmail ID .*cargo de 24,99/ }).first().click()
    await expect(page.getByRole('spinbutton', { name: 'Importe (€)' })).toHaveValue('24.99')
    await page.getByRole('textbox', { name: 'Concepto' }).fill('Discord Nitro')
    await page.getByRole('button', { name: 'Registrar', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Pendientes (1)' })).toBeVisible()

    await sections(page).getByRole('button', { name: 'Inicio' }).click()
    await expect(page.getByRole('region', { name: 'Actividad reciente' }).getByText('Discord Nitro')).toBeVisible()
  })

  test('descartar un correo pendiente', async ({ page }) => {
    await enterDemo(page)
    await sections(page).getByRole('button', { name: /Correos/ }).click()
    await page.getByRole('button', { name: /^Gmail ID .*Bizum/ }).click()
    // The app asks with the browser's own confirm().
    page.once('dialog', (dialog) => {
      expect(dialog.message()).toContain('¿Descartar este correo?')
      void dialog.accept()
    })
    await page.getByRole('button', { name: 'Descartar correo' }).click()
    await expect(page.getByRole('heading', { name: 'Pendientes (1)' })).toBeVisible()
  })
})
