import { test, expect, enterDemo, sections } from './fixtures'

test.describe('Secciones', () => {
  test.beforeEach(async ({ page }) => {
    await enterDemo(page)
  })

  test('Calendario muestra el mes con lo gastado por día', async ({ page }) => {
    await sections(page).getByRole('button', { name: 'Calendario' }).click()
    await expect(page.getByRole('heading', { name: 'Calendario', level: 2 })).toBeVisible()
    await expect(page.getByRole('button', { name: /de \p{L}+, (gastado|sin movimientos)/u }).first()).toBeVisible()
    const month = page.getByText(/^\p{L}+ de \d{4}$/u)
    const before = await month.textContent()
    await page.getByRole('button', { name: 'Mes anterior' }).click()
    await expect(month).not.toHaveText(before ?? '')
  })

  test('Nómina muestra la última nómina y cómo se repartió', async ({ page }) => {
    await sections(page).getByRole('button', { name: 'Nómina' }).click()
    await expect(page.getByRole('heading', { name: 'Tu nómina', level: 2 })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Cómo se repartió' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Hasta la próxima nómina' })).toBeVisible()
  })

  test('Correos lista los pendientes de revisar y abre uno', async ({ page }) => {
    await sections(page).getByRole('button', { name: /Correos/ }).click()
    await expect(page.getByRole('heading', { name: 'Revisión manual', level: 2 })).toBeVisible()
    await expect(page.getByRole('heading', { name: /^Pendientes \(\d+\)$/ })).toBeVisible()
    await page.getByRole('button', { name: /^Gmail ID/ }).first().click()
    await expect(page.getByRole('heading', { name: 'Elige un correo para revisarlo' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Historial de correos' }).click()
    await expect(page.getByRole('button', { name: 'Historial de correos' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('Ajustes recorre sus apartados', async ({ page, isMobile }) => {
    await sections(page).getByRole('button', { name: 'Ajustes' }).click()
    const main = page.getByRole('main')
    const tabs: [string, string][] = [
      ['Suscripciones', 'Suscripciones recurrentes'],
      ['Revisiones automáticas', 'Revisiones automáticas'],
      ['Huchas por categoría', 'Huchas por categoría'],
      ['Bancos', 'Tus bancos'],
      ['Exportar datos', 'Exportar datos'],
      ['Carteras inactivas', 'Carteras inactivas'],
      ['Correos del banco', 'Correos del banco'],
      ['Conexiones', 'Conexiones'],
    ]
    if (isMobile) {
      // On a phone Ajustes is a menu: each entry opens its page, with a way back to the menu.
      await expect(page.getByRole('heading', { name: 'Ajustes', level: 2 })).toBeVisible()
      for (const [tab, heading] of tabs) {
        await main.getByRole('button', { name: new RegExp(`^${tab}`) }).click()
        await expect(main.getByRole('heading', { name: heading, exact: true })).toBeVisible()
        await main.getByRole('button', { name: 'Ajustes', exact: true }).click()
        await expect(page.getByRole('heading', { name: 'Ajustes', level: 2 })).toBeVisible()
      }
      return
    }
    for (const [tab, heading] of tabs) {
      const button = main.getByRole('button', { name: new RegExp(`^${tab}`) })
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await expect(main.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    }
  })

  test('volver a Inicio desde otra sección', async ({ page }) => {
    await sections(page).getByRole('button', { name: 'Nómina' }).click()
    await sections(page).getByRole('button', { name: 'Inicio' }).click()
    await expect(page.getByRole('region', { name: 'Resumen financiero' })).toBeVisible()
  })
})
