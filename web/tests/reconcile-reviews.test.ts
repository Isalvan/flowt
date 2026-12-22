import { describe, expect, it } from 'vitest'
import type { Book, Category, Movement } from '../src/domain/model'
import { net } from '../src/domain/common'
import {
  compensationSummary,
  dismissDuplicate,
  dismissPair,
  duplicates,
  pairKey,
  pendingCategories,
  reviewCount,
  setCompensations,
  suggestions,
} from '../src/domain/reviews'

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    wallets: [],
    categories: [],
    movements: [],
    compensations: [],
    banks: [],
    subscriptions: [],
    mail: [],
    connections: [],
    revisions: [],
    dismissedPairs: [],
    dismissedDuplicates: [],
    dismissedServices: [],
    ignoredPrices: [],
    settings: {
      theme: 'system',
      period: 1,
      small: 500,
      horizon: 12,
      readReports: [],
      savedFilters: [],
      recentNames: [],
    },
    ...overrides,
  }
}

function makeMove(overrides: Partial<Movement> & Pick<Movement, 'id' | 'kind' | 'amount' | 'date' | 'concept'>): Movement {
  return {
    createdAt: `${overrides.date}T12:00:00+01:00`,
    method: 'bank',
    source: 'manual',
    confirmed: true,
    categoryId: 'cat-general',
    bank: 'BBVA',
    ...overrides,
  }
}

describe('reviews: pairKey', () => {
  it('es simétrica e independiente del orden', () => {
    expect(pairKey('m1', 'm2')).toBe(pairKey('m2', 'm1'))
    expect(pairKey('z', 'a')).toBe('a|z')
  })
})

describe('reviews: suggestions (req. 39-41)', () => {
  it('sugiere devoluciones por afinidad de importe, concepto y fecha incluso con categoría confirmada', () => {
    const exp = makeMove({
      id: 'e1',
      kind: 'expense',
      amount: 4999,
      date: '2026-12-10',
      concept: 'Compra Amazon España',
      confirmed: true,
    })
    const inc = makeMove({
      id: 'i1',
      kind: 'income',
      amount: 4999,
      date: '2026-12-13',
      concept: 'Devolución Amazon',
      confirmed: true,
    })
    const book = makeBook({ movements: [exp, inc] })

    const res = suggestions(book)
    expect(res).toHaveLength(1)
    expect(res[0].expense.id).toBe('e1')
    expect(res[0].income.id).toBe('i1')
    expect(res[0].amount).toBe(4999)
    expect(res[0].key).toBe(pairKey('e1', 'i1'))
    expect(res[0].reason.length).toBeGreaterThan(0)
  })

  it('sugiere pagos parciales por Bizum y calcula el importe mínimo disponible', () => {
    const exp = makeMove({
      id: 'e1',
      kind: 'expense',
      amount: 6000,
      date: '2026-12-15',
      concept: 'Restaurante La Plaza',
    })
    const bizum = makeMove({
      id: 'i1',
      kind: 'income',
      amount: 3000,
      date: '2026-12-16',
      concept: 'Bizum de Laura',
    })
    const book = makeBook({ movements: [exp, bizum] })

    const res = suggestions(book)
    expect(res).toHaveLength(1)
    expect(res[0].amount).toBe(3000)
    expect(res[0].reason.toLowerCase()).toContain('bizum')
  })

  it('excluye nóminas, movimientos internos, importes agotados, parejas vinculadas y descartadas', () => {
    const salaryCat: Category = {
      id: 'cat-nomina',
      name: 'Nómina',
      kind: 'income',
      color: '#000',
      icon: 'briefcase',
    }
    const exp = makeMove({
      id: 'e1',
      kind: 'expense',
      amount: 5000,
      date: '2026-12-10',
      concept: 'Zara',
    })
    const salary = makeMove({
      id: 'i-salary',
      kind: 'income',
      amount: 5000,
      date: '2026-12-11',
      concept: 'Transferencia empresa',
      categoryId: 'cat-nomina',
    })
    const internalInc = makeMove({
      id: 'i-internal',
      kind: 'income',
      amount: 5000,
      date: '2026-12-11',
      concept: 'Zara',
      internal: 'transfer',
    })
    const linkedInc = makeMove({
      id: 'i-linked',
      kind: 'income',
      amount: 2000,
      date: '2026-12-11',
      concept: 'Devolución Zara',
    })
    const dismissedInc = makeMove({
      id: 'i-dismissed',
      kind: 'income',
      amount: 3000,
      date: '2026-12-11',
      concept: 'Devolución Zara',
    })
    const validInc = makeMove({
      id: 'i-valid',
      kind: 'income',
      amount: 3000,
      date: '2026-12-12',
      concept: 'Reembolso Zara',
    })

    const book = makeBook({
      categories: [salaryCat],
      movements: [exp, salary, internalInc, linkedInc, dismissedInc, validInc],
      compensations: [{ id: 'c1', expenseId: 'e1', incomeId: 'i-linked', amount: 2000 }],
      dismissedPairs: [pairKey('e1', 'i-dismissed')],
    })

    const res = suggestions(book)
    expect(res).toHaveLength(1)
    expect(res[0].income.id).toBe('i-valid')
    expect(res[0].amount).toBe(3000) // restante del gasto (5000 - 2000)

    // Si agotamos el importe del gasto, ya no sugiere nada
    setCompensations(book, 'e1', [
      { id: 'i-linked', amount: 2000 },
      { id: 'i-valid', amount: 3000 },
    ])
    expect(suggestions(book)).toHaveLength(0)
  })

  it('no sugiere movimientos sin relación clara y permite descartar propuestas', () => {
    const exp = makeMove({
      id: 'e1',
      kind: 'expense',
      amount: 8432,
      date: '2026-12-01',
      concept: 'Supermercado Mercadona',
    })
    const unrelated = makeMove({
      id: 'i1',
      kind: 'income',
      amount: 1700,
      date: '2026-12-20',
      concept: 'Venta bicicleta segunda mano',
    })
    const matching = makeMove({
      id: 'i2',
      kind: 'income',
      amount: 8432,
      date: '2026-12-03',
      concept: 'Abono tarjeta',
    })
    const book = makeBook({ movements: [exp, unrelated, matching] })

    const before = suggestions(book)
    expect(before.map((s) => s.income.id)).toEqual(['i2'])

    dismissPair(book, 'e1', 'i2')
    expect(suggestions(book)).toHaveLength(0)
    expect(book.compensations).toHaveLength(0)
  })
})

describe('reviews: duplicates (req. 46-48)', () => {
  const NOW = '2026-12-19'

  it('detecta duplicados en <= 15 minutos (incluso cruzando medianoche) y prioriza los más próximos', () => {
    const m1 = makeMove({
      id: 'd1',
      kind: 'expense',
      amount: 1250,
      date: '2026-12-18',
      time: '10:00',
      concept: 'Café Central',
      bank: 'Santander',
    })
    const m2 = makeMove({
      id: 'd2',
      kind: 'expense',
      amount: 1250,
      date: '2026-12-18',
      time: '10:12',
      concept: 'CAFE   CENTRAL',
      bank: 'santandér',
    })
    const m3 = makeMove({
      id: 'd3',
      kind: 'expense',
      amount: 1250,
      date: '2026-12-18',
      time: '10:14',
      concept: 'cafe central',
      bank: 'SANTANDER',
    })
    const midnightA = makeMove({
      id: 'mA',
      kind: 'expense',
      amount: 990,
      date: '2026-12-17',
      time: '23:55',
      concept: 'Taxi Madrid',
      bank: 'BBVA',
    })
    const midnightB = makeMove({
      id: 'mB',
      kind: 'expense',
      amount: 990,
      date: '2026-12-18',
      time: '00:05',
      concept: 'Taxi Madrid',
      bank: 'BBVA',
    })
    const tooFar = makeMove({
      id: 'far',
      kind: 'expense',
      amount: 990,
      date: '2026-12-18',
      time: '00:21',
      concept: 'Taxi Madrid',
      bank: 'BBVA',
    })

    const book = makeBook({ movements: [m1, m2, m3, midnightA, midnightB, tooFar] })
    const dups = duplicates(book, NOW)

    // Parejas esperadas: (d2,d3)=2m, (mA,mB)=10m, (d1,d2)=12m, (d1,d3)=14m. (mB,far)=16m excluida
    expect(dups.map((d) => [d.key, d.minutes])).toEqual([
      [pairKey('d2', 'd3'), 2],
      [pairKey('mA', 'mB'), 10],
      [pairKey('d1', 'd2'), 12],
      [pairKey('d1', 'd3'), 14],
    ])
  })

  it('compara por mismo día si falta alguna hora y los ordena tras los que tienen minutos', () => {
    const withTime = makeMove({
      id: 't1',
      kind: 'expense',
      amount: 500,
      date: '2026-12-18',
      time: '09:00',
      concept: 'Panadería',
    })
    const noTimeSameDay = makeMove({
      id: 't2',
      kind: 'expense',
      amount: 500,
      date: '2026-12-18',
      concept: 'Panaderia',
    })
    const noTimeNextDay = makeMove({
      id: 't3',
      kind: 'expense',
      amount: 500,
      date: '2026-12-19',
      concept: 'Panaderia',
    })
    const closeA = makeMove({
      id: 'c1',
      kind: 'expense',
      amount: 800,
      date: '2026-12-18',
      time: '11:00',
      concept: 'Metro',
    })
    const closeB = makeMove({
      id: 'c2',
      kind: 'expense',
      amount: 800,
      date: '2026-12-18',
      time: '11:05',
      concept: 'Metro',
    })

    const book = makeBook({ movements: [withTime, noTimeSameDay, noTimeNextDay, closeA, closeB] })
    const dups = duplicates(book, NOW)

    expect(dups).toHaveLength(2)
    expect(dups[0].key).toBe(pairKey('c1', 'c2'))
    expect(dups[0].minutes).toBe(5)
    expect(dups[1].key).toBe(pairKey('t1', 't2'))
    expect(dups[1].minutes).toBeUndefined()
  })

  it('excluye >60 días, distinto banco/importe, suscripciones, mismo correo y descartados', () => {
    const base = makeMove({
      id: 'ok1',
      kind: 'expense',
      amount: 1000,
      date: '2026-10-20', // exactamente 60 días antes de 2026-12-19
      time: '10:00',
      concept: 'Tienda',
      bank: 'ING',
    })
    const baseDup = makeMove({
      id: 'ok2',
      kind: 'expense',
      amount: 1000,
      date: '2026-10-20',
      time: '10:05',
      concept: 'Tienda',
      bank: 'ING',
    })
    const old1 = makeMove({
      id: 'old1',
      kind: 'expense',
      amount: 1000,
      date: '2026-10-19', // 61 días
      time: '10:00',
      concept: 'Antigua',
      bank: 'ING',
    })
    const old2 = makeMove({
      id: 'old2',
      kind: 'expense',
      amount: 1000,
      date: '2026-10-19',
      time: '10:05',
      concept: 'Antigua',
      bank: 'ING',
    })
    const sub1 = makeMove({
      id: 'sub1',
      kind: 'expense',
      amount: 1000,
      date: '2026-12-18',
      time: '10:00',
      concept: 'Netflix',
      subscriptionId: 's1',
    })
    const sub2 = makeMove({
      id: 'sub2',
      kind: 'expense',
      amount: 1000,
      date: '2026-12-18',
      time: '10:01',
      concept: 'Netflix',
      subscriptionId: 's1',
    })
    const mail1 = makeMove({
      id: 'gm1',
      kind: 'expense',
      amount: 1500,
      date: '2026-12-18',
      time: '12:00',
      concept: 'Compra',
      gmailId: 'gmail-123',
    })
    const mail2 = makeMove({
      id: 'gm2',
      kind: 'expense',
      amount: 1500,
      date: '2026-12-18',
      time: '12:01',
      concept: 'Compra',
      gmailId: 'gmail-123',
    })
    const diffBank = makeMove({
      id: 'db',
      kind: 'expense',
      amount: 1000,
      date: '2026-10-20',
      time: '10:02',
      concept: 'Tienda',
      bank: 'BBVA',
    })
    const diffCent = makeMove({
      id: 'dc',
      kind: 'expense',
      amount: 1001,
      date: '2026-10-20',
      time: '10:02',
      concept: 'Tienda',
      bank: 'ING',
    })

    const book = makeBook({
      movements: [base, baseDup, old1, old2, sub1, sub2, mail1, mail2, diffBank, diffCent],
    })

    expect(duplicates(book, NOW).map((d) => d.key)).toEqual([pairKey('ok1', 'ok2')])

    dismissDuplicate(book, 'ok1', 'ok2')
    expect(duplicates(book, NOW)).toHaveLength(0)
    expect(book.movements).toHaveLength(10)
  })
})

describe('reviews: setCompensations y reviewCount (req. 39, 42-45)', () => {
  it('reemplaza vínculos, permite repartos parciales y recalcula importes netos', () => {
    const exp1 = makeMove({ id: 'e1', kind: 'expense', amount: 6000, date: '2026-12-10', concept: 'Cena' })
    const exp2 = makeMove({ id: 'e2', kind: 'expense', amount: 2000, date: '2026-12-10', concept: 'Copas' })
    const inc1 = makeMove({ id: 'i1', kind: 'income', amount: 4000, date: '2026-12-11', concept: 'Bizum Ana' })
    const inc2 = makeMove({ id: 'i2', kind: 'income', amount: 3000, date: '2026-12-11', concept: 'Bizum Luis' })
    const book = makeBook({ movements: [exp1, exp2, inc1, inc2] })

    setCompensations(book, 'e1', [
      { id: 'i1', amount: 2500, person: 'Ana' },
      { id: 'i2', amount: 1500, person: 'Luis' },
    ])
    expect(net(book, exp1)).toBe(2000)
    expect(net(book, inc1)).toBe(1500)
    expect(compensationSummary(book, 'e1')).toMatchObject({ assigned: 4000, pending: 2000 })

    // El remanente de i1 (1500) puede cubrir parcialmente e2
    setCompensations(book, 'e2', [{ id: 'i1', amount: 1500, person: 'Ana' }])
    expect(net(book, inc1)).toBe(0)
    expect(net(book, exp2)).toBe(500)

    // Reemplazar todos los vínculos de e1 libera i2 y ajusta i1 sin tocar e2
    setCompensations(book, 'e1', [{ id: 'i2', amount: 3000, person: 'Luis' }])
    expect(net(book, exp1)).toBe(3000)
    expect(net(book, inc1)).toBe(2500) // solo queda el vínculo con e2 (1500)
    expect(net(book, inc2)).toBe(0)

    // Vaciar deshace todas las compensaciones del movimiento
    setCompensations(book, 'e1', [])
    expect(net(book, exp1)).toBe(6000)
    expect(net(book, inc2)).toBe(3000)
  })

  it('controla máximos incluso cuando un mismo target se repite y mantiene atomicidad ante error', () => {
    const exp = makeMove({ id: 'e1', kind: 'expense', amount: 10000, date: '2026-12-10', concept: 'Viaje' })
    const inc = makeMove({ id: 'i1', kind: 'income', amount: 5000, date: '2026-12-11', concept: 'Bizum' })
    const book = makeBook({
      movements: [exp, inc],
      compensations: [{ id: 'existing', expenseId: 'e1', incomeId: 'i1', amount: 1000 }],
    })

    // Repetido superando el importe del destino (3000 + 2500 = 5500 > 5000)
    expect(() =>
      setCompensations(book, 'e1', [
        { id: 'i1', amount: 3000, person: 'Ana' },
        { id: 'i1', amount: 2500, person: 'Luis' },
      ]),
    ).toThrow()
    // No mutó al fallar
    expect(book.compensations).toHaveLength(1)
    expect(book.compensations[0].amount).toBe(1000)

    // Repetido dentro del límite (2000 + 3000 = 5000 <= 5000)
    setCompensations(book, 'e1', [
      { id: 'i1', amount: 2000, person: 'Ana' },
      { id: 'i1', amount: 3000, person: 'Luis' },
    ])
    expect(net(book, inc)).toBe(0)
    expect(net(book, exp)).toBe(5000)

    // Rechaza mismo signo, importe <= 0 y movimientos internos
    const exp2 = makeMove({ id: 'e2', kind: 'expense', amount: 1000, date: '2026-12-10', concept: 'Otro' })
    const internal = makeMove({
      id: 'int1',
      kind: 'income',
      amount: 1000,
      date: '2026-12-10',
      concept: 'Ajuste',
      internal: 'adjustment',
    })
    book.movements.push(exp2, internal)

    expect(() => setCompensations(book, 'e1', [{ id: 'e2', amount: 500 }])).toThrow()
    expect(() => setCompensations(book, 'e1', [{ id: 'int1', amount: 500 }])).toThrow()
    expect(() => setCompensations(book, 'e1', [{ id: 'i1', amount: 0 }])).toThrow()
    expect(() => setCompensations(book, 'e1', [{ id: 'i1', amount: -100 }])).toThrow()
  })

  it('reviewCount suma propuestas, categorías sin confirmar (gastos e ingresos externos) y duplicados', () => {
    const expUnconfirmed = makeMove({
      id: 'e1',
      kind: 'expense',
      amount: 2500,
      date: '2026-12-18',
      time: '10:00',
      concept: 'Librería Central',
      confirmed: false,
      categoryId: 'cat-ocio',
    })
    const dupConfirmed = makeMove({
      id: 'e2',
      kind: 'expense',
      amount: 2500,
      date: '2026-12-18',
      time: '10:04',
      concept: 'Libreria Central',
      confirmed: true,
      categoryId: 'cat-ocio',
    })
    const refundUnconfirmed = makeMove({
      id: 'i1',
      kind: 'income',
      amount: 2500,
      date: '2026-12-19',
      concept: 'Devolución Librería Central',
      confirmed: false,
      categoryId: undefined,
    })
    const internalUnconfirmed = makeMove({
      id: 'int1',
      kind: 'expense',
      amount: 1000,
      date: '2026-12-18',
      concept: 'Retirada',
      internal: 'withdrawal',
      confirmed: false,
      categoryId: undefined,
    })

    const book = makeBook({
      movements: [expUnconfirmed, dupConfirmed, refundUnconfirmed, internalUnconfirmed],
    })

    // Pendientes de categoría: e1 e i1 (2; int1 excluido por interno)
    expect(pendingCategories(book).map((m) => m.id)).toEqual(['e1', 'i1'])
    // Duplicados: (e1, e2) -> 1
    expect(duplicates(book, '2026-12-19')).toHaveLength(1)
    // Propuestas: (e1, i1) y (e2, i1) -> 2 (incluye e2 aunque ya tiene categoría confirmada)
    expect(suggestions(book)).toHaveLength(2)
    expect(reviewCount(book, '2026-12-19')).toBe(2 + 1 + 2)
  })
})
