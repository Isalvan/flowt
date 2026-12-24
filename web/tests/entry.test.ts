import {describe, expect, it} from 'vitest'
import {oldPathTarget, shouldOpenLanding} from '../src/entry'

describe('entrada', () => {
  it('la portada solo sale en la raíz, sin sesión y fuera de la app instalada', () => {
    expect(shouldOpenLanding(new URL('https://flowt.example/'), false)).toBe(true)
    for (const address of ['https://flowt.example/?google=ok', 'https://flowt.example/#/resumen', 'https://flowt.example/entrar'])
      expect(shouldOpenLanding(new URL(address), false)).toBe(false)
    expect(shouldOpenLanding(new URL('https://flowt.example/'), true)).toBe(false)
  })
  it('las direcciones de la app anterior llevan a su pantalla', () => {
    expect(oldPathTarget('/calendario/')).toBe('/#/calendario')
    expect(oldPathTarget('/ajustes/correos-banco')).toBe('/#/ajustes')
    expect(oldPathTarget('/')).toBeUndefined()
    expect(oldPathTarget('/landing/')).toBeUndefined()
  })
})
