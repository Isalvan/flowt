import { test, expect, account, signIn, unlock, apiGet } from './fixtures'

test.describe('Flowt con aether-backend', () => {
  test('una contraseña incorrecta no entra', async ({ page }) => {
    await page.goto('/entrar')
    const form = page.getByRole('form', { name: 'Acceder con tu cuenta de Aether' })
    await form.getByRole('textbox', { name: 'Correo' }).fill(account(1).email)
    await form.getByRole('textbox', { name: 'Contraseña' }).fill('no-es-la-clave')
    await form.getByRole('button', { name: 'Entrar' }).click()
    await expect(page.getByText(/credenciales no son válidas|no son correctos|incorrect/i)).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Secciones' })).toHaveCount(0)
  })

  test('entrar, crear PIN y ver la cuenta vacía', async ({ page }) => {
    await signIn(page, account(1))
    await unlock(page)
    await expect(page.getByRole('region', { name: 'Actividad reciente' }).getByText('Aún no hay movimientos')).toBeVisible()
    const me = await apiGet<{ user: { email: string } }>(page, '/api/v1/auth/me')
    expect(me.user.email).toBe(account(1).email)
  })

  test('una cartera y un ingreso se guardan en el backend y siguen al recargar', async ({ page }) => {
    await signIn(page, account(2))
    await unlock(page)

    await page.getByRole('button', { name: /^(Nueva cartera|Crear la primera)$/ }).first().click()
    await page.getByRole('textbox', { name: 'Nombre de la cartera' }).fill('Día a día E2E')
    await page.getByRole('button', { name: /Resto/ }).click()
    await page.getByRole('button', { name: 'Crear cartera' }).click()
    await expect(page.getByRole('heading', { name: 'Día a día E2E' })).toBeVisible()

    await page.getByRole('button', { name: 'Añadir movimiento' }).click()
    const heading = page.getByRole('heading', { name: 'Registrar movimiento manual' })
    const form = page.locator('div').filter({ has: heading }).filter({ has: page.getByRole('button', { name: 'Registrar movimiento' }) }).last()
    await form.getByRole('button', { name: 'Ingreso', exact: true }).click()
    await form.getByRole('textbox', { name: 'Concepto' }).fill('Nómina E2E')
    await form.getByRole('spinbutton', { name: 'Importe (€)' }).fill('1000')
    const bank = form.getByRole('button', { name: /^Banco/ })
    if (await bank.isVisible()) await bank.click()
    await form.getByRole('button', { name: 'Registrar movimiento' }).click()
    const recent = page.getByRole('region', { name: 'Actividad reciente' })
    await expect(recent.getByText('Nómina E2E')).toBeVisible()

    const transactions = await apiGet<{ data: { concept?: string; concepto?: string }[] }>(page, '/api/v1/flowt/transactions')
    expect(JSON.stringify(transactions)).toContain('Nómina E2E')
    const wallets = await apiGet(page, '/api/v1/flowt/wallets')
    expect(JSON.stringify(wallets)).toContain('Día a día E2E')

    // Slow /flowt/settings on purpose: until it answers, an account with a PIN must not
    // be offered "Crear PIN" (it used to flash on every reload).
    let releaseSettings = () => {}
    const settingsHeld = new Promise<void>(resolve => { releaseSettings = resolve })
    await page.route(url => url.pathname === '/api/v1/flowt/settings', async route => {
      await settingsHeld
      await route.continue()
    })
    await page.reload()
    const main = page.getByRole('main')
    await expect(main.getByRole('button', { name: 'Desbloquear', exact: true })).toBeDisabled()
    await expect(main.getByText('Comprobando tu PIN…')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Crear PIN', exact: true })).toHaveCount(0)
    releaseSettings()
    await expect(main.getByRole('button', { name: 'Desbloquear', exact: true })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Crear PIN', exact: true })).toHaveCount(0)
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await unlock(page)
    await expect(page.getByRole('region', { name: 'Actividad reciente' }).getByText('Nómina E2E')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Día a día E2E' })).toBeVisible()
  })

  test('cerrar sesión vuelve a la entrada y no queda sesión', async ({ page }) => {
    await signIn(page, account(3))
    await page.getByRole('button', { name: 'Abrir perfil' }).click()
    await page.getByRole('button', { name: /Cerrar sesión/ }).first().click()
    const confirm = page.getByRole('button', { name: /^Cerrar sesión$|^Salir$/ })
    if (await confirm.last().isVisible().catch(() => false)) await confirm.last().click()
    await expect(page.getByRole('form', { name: 'Acceder con tu cuenta de Aether' })).toBeVisible()
    const me = await page.request.get('/api/v1/auth/me', { headers: { Accept: 'application/json' } })
    expect(me.status()).toBe(401)
  })
})
