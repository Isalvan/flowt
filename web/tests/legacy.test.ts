import {describe, expect, it} from 'vitest'
import {legacyMovements, legacyWallets} from '../src/domain/legacy'
import type {Book} from '../src/domain/model'

describe('adaptador para los análisis', () => {
  it('pasa a euros, marca lo interno y deja neto el gasto compensado', () => {
    const b = {
      movements: [
        {id: 'g', kind: 'expense', amount: 2500, date: '2026-12-10', createdAt: '', concept: 'Cena', method: 'bank', source: 'manual'},
        {id: 'i', kind: 'income', amount: 1000, date: '2026-12-11', createdAt: '', concept: 'Bizum', method: 'bank', source: 'manual'},
      ],
      compensations: [{id: 'c', incomeId: 'i', expenseId: 'g', amount: 1000}],
      wallets: [{id: 'w', name: 'w', kind: 'bank', active: true, balance: 0, color: '', icon: '', priority: 1, rule: {type: 'percent', value: 2500}}],
    } as unknown as Book
    const [expense, income] = legacyMovements(b)
    expect(expense).toMatchObject({importe: 25, importe_neto: 15, tipo: 'gasto'})
    expect(income.compensaciones_destinos).toEqual([{gasto_id: 'g', importe: 10}])
    expect(legacyWallets(b)[0]).toMatchObject({tipo_aportacion: 'porcentaje', valor_aportacion: 25})
  })
})
