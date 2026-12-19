import { test, expect, enterDemo } from './fixtures'

test.describe('Acceso', () => {
  test('la portada lleva a la pantalla de entrada', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.getByRole('link', { name: /Probar la demo/ }).first().click()
    await expect(page).toHaveURL(/\/entrar$/)
    await expect(page.getByRole('button', { name: 'Acceder con Google' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Explorar en modo demo' })).toBeVisible()
  })

  test('sin sesión en el backend no muestra errores al entrar', async ({ page }) => {
    await page.goto('/entrar')
    await expect(page.getByRole('button', { name: 'Explorar en modo demo' })).toBeVisible()
    await expect(page.getByText('El servidor ha fallado')).toHaveCount(0)
  })

  test('la demo abre el inicio sin pedir PIN', async ({ page }) => {
    await enterDemo(page)
    await expect(page.getByRole('heading', { name: 'Mis carteras' })).toBeVisible()
    await expect(page.getByText(/PIN/)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Abrir perfil' })).toContainText('Demo')
  })

  test('salir de la demo vuelve a la pantalla de entrada', async ({ page }) => {
    await enterDemo(page)
    await page.getByRole('button', { name: 'Salir del modo Demo' }).click()
    await expect(page.getByRole('button', { name: 'Explorar en modo demo' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Resumen financiero' })).toHaveCount(0)
  })
})
