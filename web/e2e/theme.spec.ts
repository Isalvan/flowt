import {test, expect} from '@playwright/test'

test('el último fotograma de la marea coincide con el tema definitivo en las listas',async({page})=>{
  await page.setViewportSize({width:1440,height:1130})
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('/#/resumen')
  await expect(page.locator('.next-panel .row').nth(1)).toBeVisible()
  for(const mode of ['dark','light']){
    const frames=await page.evaluate(async target=>{
      const root=document.documentElement
      const rows='.recent-list .row:nth-child(2),.next-panel .row:nth-child(2)'
      const colors=(scope:Element)=>Array.from(scope.querySelectorAll(rows),el=>{
        const style=getComputedStyle(el)
        return [style.borderTopColor,style.color]
      })
      const live=document.querySelector('.workspace')!
      const layer=()=>document.querySelector('.tide-overlay')
      const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
      document.querySelector<HTMLButtonElement>('.theme-switch')!.click()
      while(!layer())await frame()
      const expected=colors(target==='dark'?layer()!:live)
      while(layer())await frame()
      const first=colors(live)
      const transitions=Array.from(live.querySelectorAll(rows)).flatMap(row=>row.getAnimations()
        .filter(a=>a instanceof CSSTransition).map(a=>(a as CSSTransition).transitionProperty))
      await new Promise(resolve=>setTimeout(resolve,220))
      return {first,expected,final:colors(live),transitions,mode:root.dataset.theme}
    },mode)
    expect(frames.mode).toBe(mode)
    expect(frames.first).toEqual(frames.final)
    expect(frames.expected).toEqual(frames.final)
    expect(frames.transitions).toEqual([])
  }
})
