import {test,expect} from '@playwright/test'

test('el tema guardado se aplica antes de montar la aplicación',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('flowt.color','dark'))
  await page.route('**/*.js*',route=>route.abort())
  await page.route('**/*.tsx*',route=>route.abort())
  await page.goto('/#/resumen')
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
  await expect(page.locator('html')).toHaveCSS('background-color','rgb(9, 15, 29)')
})

test('la marea controla los dos iconos sin una segunda animación',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('/#/resumen')
  await expect(page.locator('.coast')).toBeVisible()
  await page.keyboard.press('d')
  await page.waitForSelector('.tide-overlay')
  const icons=await page.locator('.theme-switch svg').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).animationName))
  expect(icons).toEqual(['none','none','none','none'])
})

test('de buscar a registrar y escanear conserva el fondo y devuelve el foco',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('/#/resumen')
  const search=page.getByRole('button',{name:'Buscar en Flowt (Ctrl+K)'})
  await search.click()
  const modal=page.getByRole('dialog')
  await expect(modal.getByRole('searchbox')).toBeFocused()
  await modal.getByRole('searchbox').fill('Nuev')
  await modal.getByRole('button',{name:'Borrar búsqueda'}).click()
  await expect(modal.getByRole('searchbox')).toBeFocused()
  const scrim=page.locator('.scrim')
  await expect(scrim).toHaveCSS('opacity','1')
  const original=await scrim.elementHandle()
  await modal.getByRole('button',{name:/Nuevo movimiento/}).click()
  await expect(modal.getByRole('textbox',{name:'Importe'})).toBeFocused()
  await expect(scrim).toHaveCount(1)
  await modal.getByRole('button',{name:'Escanear un ticket'}).click()
  await expect(modal).toContainText('Escanear ticket')
  expect(await original!.evaluate(el=>el.isConnected&&getComputedStyle(el).opacity==='1')).toBe(true)
  await page.keyboard.press('Escape')
  await expect(search).toBeFocused()
})

test('un diálogo secundario conserva el campo y el punto de retorno del primero',async({page})=>{
  await page.goto('/#/resumen')
  const trigger=page.getByRole('button',{name:'Nuevo movimiento',exact:true})
  await trigger.click()
  await expect(page.getByLabel('Importe',{exact:true})).toBeFocused()
  await page.keyboard.type('24,15')
  const create=page.locator('.category-field button')
  await create.click()
  await expect(page.locator('.dialog')).toHaveCount(2)
  await expect(page.getByLabel('Nombre',{exact:true})).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(create).toBeFocused()
  await expect(page.getByLabel('Importe',{exact:true})).toHaveValue('24,15')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

test('las secciones de móvil caben completas y mantienen el foco de teclado',async({page})=>{
  await page.setViewportSize({width:320,height:690})
  for(const name of ['ajustes','bandeja']){
    await page.goto('/#/'+name)
    const nav=page.locator('.section-icons')
    await expect(nav).toBeVisible()
    await page.evaluate(()=>document.fonts.ready)
    const sameNav=await nav.elementHandle()
    expect(await nav.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
    const links=nav.locator('a')
    for(const n of [1,2,3,0]){
      const target=links.nth(n)
      await target.focus()
      await page.keyboard.press('Enter')
      await expect(target).toHaveAttribute('aria-current','page')
      await expect(target).toBeFocused()
      expect(await sameNav!.evaluate(el=>el.isConnected)).toBe(true)
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320)
    }
  }
  await page.keyboard.press('?')
  const keys=page.getByRole('dialog',{name:'Atajos de teclado'})
  await expect(keys.locator('kbd').first()).toBeVisible()
  await expect(keys.locator('kbd').last()).toBeVisible()
  expect(await page.locator('.dialog-body').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
})

test('previsión mantiene el horizonte al soltarlo y el punto final al salir del gráfico',async({page})=>{
  await page.goto('/#/prevision')
  const range=page.getByRole('slider',{name:'Meses de previsión'})
  await range.focus()
  await page.keyboard.down('End')
  await expect(range).toHaveValue('60')
  const values=await range.evaluate(el=>{
    const read=()=>Number((el as HTMLInputElement).value)
    const samples=[read()]
    return new Promise<number[]>(resolve=>{
      let count=0
      function sample(){
        samples.push(read())
        if(++count<16)requestAnimationFrame(sample)
        else resolve(samples)
      }
      el.dispatchEvent(new KeyboardEvent('keyup',{key:'End',bubbles:true}))
      requestAnimationFrame(sample)
    })
  })
  await page.keyboard.up('End')
  expect([...new Set(values)]).toEqual([60])
  await page.reload()
  await expect(range).toHaveValue('60')
  const plot=page.locator('.plot').first()
  const end=plot.locator('.plot-end')
  await expect(end).toHaveCSS('opacity','1')
  const marker=await end.elementHandle()
  await plot.hover()
  await expect(plot.locator('.plot-tooltip')).toBeVisible()
  await page.mouse.move(0,0)
  await expect(plot.locator('.plot-tooltip')).toHaveCount(0)
  expect(await marker!.evaluate(el=>el.isConnected&&getComputedStyle(el).visibility==='visible'&&getComputedStyle(el).opacity==='1')).toBe(true)
})

test('una descarga lenta se puede cancelar sin que reaparezca el diálogo',async({page})=>{
  let finish!:()=>void
  const hold=new Promise<void>(resolve=>{finish=resolve})
  await page.route(/\/MovementForm(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/,async route=>{
    await hold
    await route.continue()
  })
  await page.goto('/#/resumen')
  const create=page.getByRole('button',{name:'Nuevo movimiento',exact:true})
  await create.click()
  const pending=page.locator('.dialog-pending')
  try{
    await expect(pending).toHaveCSS('opacity','1')
    await pending.getByRole('button',{name:'Cancelar carga'}).click()
    await expect(create).toBeFocused()
  }finally{finish()}
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await create.click()
  await expect(page.getByLabel('Importe',{exact:true})).toBeFocused()
})

test('un fallo de red al crear una categoría conserva el movimiento en edición',async({page})=>{
  await page.route(/\/CategoryForm(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/,route=>route.abort())
  await page.goto('/#/resumen')
  await page.getByRole('button',{name:'Nuevo movimiento',exact:true}).click()
  const amount=page.getByLabel('Importe',{exact:true})
  await amount.fill('19,50')
  const create=page.locator('.category-field button')
  await create.click()
  await expect(page.getByText('No se pudo mostrar este panel.',{exact:false})).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(create).toBeFocused()
  await expect(amount).toHaveValue('19,50')
})
