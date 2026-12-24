import {describe, expect, it} from 'vitest'
import {rentaFromApi, rentaToApi} from '../src/domain/renta'
import catalog from '../../tracker-backend/prompts/renta.json'

// Los identificadores del backend (Flowt\Transactions\TaxKind) van en inglés.
const API = ['interest', 'dividends', 'investment_sale', 'investment_purchase', 'pension', 'donation', 'union_fee', 'professional_fee', 'rent', 'other']

describe('Renta contra la API', () => {
  it('cada tipo de la pantalla tiene su identificador en el backend y vuelve igual', () => {
    expect(catalog.map(t => rentaToApi(t.id as never)).sort()).toEqual([...API].sort())
    for (const t of catalog) expect(rentaFromApi(rentaToApi(t.id as never))).toBe(t.id)
  })
  it('«no cuenta» es none y dejar decidir a la IA es null', () => {
    expect(rentaToApi('no')).toBe('none')
    expect(rentaFromApi('none')).toBe('no')
    expect(rentaToApi(null)).toBeNull()
    expect(rentaFromApi(null)).toBeUndefined()
  })
})
