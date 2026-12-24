// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { download } from '../src/ui/format'

afterEach(() => { delete window.FlowtNative })

describe('descargar en la app Android', () => {
  it('abre el menú de compartir con el fichero', () => {
    const share = vi.fn(async () => {})
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    window.FlowtNative = {} as NonNullable<Window['FlowtNative']>
    download(new Blob(['a'], { type: 'text/csv' }), 'movimientos.csv')
    expect(share.mock.calls[0]).toMatchObject([{ title: 'movimientos.csv', files: [{ name: 'movimientos.csv' }] }])
  })
})
