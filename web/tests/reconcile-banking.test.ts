import { describe, expect, it } from 'vitest'
import type { Book, Movement, Wallet } from '../src/domain/model'
import {
  addBank,
  assignBank,
  estimate,
  isStaleReference,
  previewReconcile,
  reconcile,
  reconciliation,
  removeBank,
  setReference,
  withoutBank,
} from '../src/domain/banking'

function makeWallet(overrides: Partial<Wallet> & Pick<Wallet, 'id' | 'name' | 'kind' | 'balance'>): Wallet {
  return {
    active: true,
    color: '#000',
    icon: 'wallet',
    rule: { type: 'none', value: 0 },
    priority: 1,
    ...overrides,
  }
}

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
    ...overrides,
  }
}

describe('banking: addBank, removeBank, withoutBank y assignBank (req. 103-105)', () => {
  it('añade bancos validando longitud y evitando duplicados con mayúsculas y tildes', () => {
    const book = makeBook()
    const bank = addBank(book, '  Crédito Español  ')
    expect(bank.name).toBe('Crédito Español')
    expect(book.banks).toHaveLength(1)

    expect(() => addBank(book, 'credito espanol')).toThrow()
    expect(() => addBank(book, '   ')).toThrow()
    expect(() => addBank(book, 'B'.repeat(41))).toThrow()

    const maxLen = addBank(book, 'B'.repeat(40))
    expect(maxLen.name).toHaveLength(40)
  })

  it('quita un banco sin borrar sus movimientos asociados', () => {
    const book = makeBook({
      movements: [
        makeMove({ id: 'm1', kind: 'expense', amount: 1000, date: '2026-12-10', concept: 'Café', bank: 'ING' }),
      ],
    })
    const ing = addBank(book, 'ING')
    removeBank(book, ing.id)

    expect(book.banks).toHaveLength(0)
    expect(book.movements).toHaveLength(1)
    expect(book.movements[0].bank).toBe('ING')
  })

  it('detecta movimientos sin banco excluyendo internos y efectivo y los asigna en bloque', () => {
    const book = makeBook({
      movements: [
        makeMove({ id: 'no-bank-1', kind: 'expense', amount: 1200, date: '2026-12-10', concept: 'Compra' }),
        makeMove({ id: 'no-bank-2', kind: 'income', amount: 5000, date: '2026-12-11', concept: 'Ingreso', bank: '   ' }),
        makeMove({ id: 'has-bank', kind: 'expense', amount: 800, date: '2026-12-10', concept: 'Metro', bank: 'BBVA' }),
        makeMove({
          id: 'cash-move',
          kind: 'expense',
          amount: 400,
          date: '2026-12-10',
          concept: 'Pan',
          method: 'cash',
        }),
        makeMove({
          id: 'internal-move',
          kind: 'expense',
          amount: 2000,
          date: '2026-12-10',
          concept: 'Ajuste',
          internal: 'adjustment',
        }),
      ],
    })
    const bank = addBank(book, 'Sabadell')

    expect(withoutBank(book).map((m) => m.id)).toEqual(['no-bank-1', 'no-bank-2'])

    assignBank(book, bank.id)
    expect(withoutBank(book)).toHaveLength(0)
    expect(book.movements.find((m) => m.id === 'no-bank-1')?.bank).toBe('Sabadell')
    expect(book.movements.find((m) => m.id === 'no-bank-2')?.bank).toBe('Sabadell')
    expect(book.movements.find((m) => m.id === 'has-bank')?.bank).toBe('BBVA')
    expect(book.movements.find((m) => m.id === 'cash-move')?.bank).toBeUndefined()
    expect(book.movements.find((m) => m.id === 'internal-move')?.bank).toBeUndefined()
  })
})

describe('banking: setReference y estimate (req. 106-108)', () => {
  it('valida rango de saldo (-1.000.000 € a 100.000.000 €) y formato ISO con zona horaria', () => {
    const book = makeBook()
    const bank = addBank(book, 'BBVA')

    expect(() => setReference(book, bank.id, -100_000_001, '2026-12-10T10:00:00+01:00')).toThrow()
    expect(() => setReference(book, bank.id, 10_000_000_001, '2026-12-10T10:00:00+01:00')).toThrow()
    expect(() => setReference(book, bank.id, 1000, '2026-12-10T10:00:00')).toThrow() // sin zona
    expect(() => setReference(book, bank.id, 1000, '2026-02-30T10:00:00Z')).toThrow() // fecha inválida

    // Extremos válidos
    setReference(book, bank.id, -100_000_000, '2026-12-10T10:00:00+01:00')
    expect(bank.reference?.balance).toBe(-100_000_000)
    expect(bank.reference?.difference).toBeUndefined()

    setReference(book, bank.id, 10_000_000_000, '2026-12-11T10:00:00Z')
    expect(bank.reference?.balance).toBe(10_000_000_000)
    expect(bank.reference?.difference).toBe(10_100_000_000)
  })

  it('estima saldo posterior usando hora o createdAt el mismo día, cuenta total/since y antigüedad >30 días', () => {
    const book = makeBook({
      movements: [
        // Día anterior -> no entra en saldo posterior
        makeMove({
          id: 'prev-day',
          kind: 'expense',
          amount: 5000,
          date: '2026-11-09',
          time: '20:00',
          concept: 'Ayer',
          bank: 'bbva',
        }),
        // Mismo día con hora ANTERIOR -> excluido
        makeMove({
          id: 'same-day-before-time',
          kind: 'expense',
          amount: 1000,
          date: '2026-11-10',
          time: '13:59',
          concept: 'Antes hora',
          bank: 'BBVA',
        }),
        // Mismo día con hora EXACTA -> excluido (no es posterior)
        makeMove({
          id: 'same-day-exact-time',
          kind: 'expense',
          amount: 1000,
          date: '2026-11-10',
          time: '14:00',
          concept: 'Misma hora',
          bank: 'BBVA',
        }),
        // Mismo día con hora POSTERIOR -> incluido (-2000)
        makeMove({
          id: 'same-day-after-time',
          kind: 'expense',
          amount: 2000,
          date: '2026-11-10',
          time: '14:05',
          concept: 'Después hora',
          bank: 'BBVA',
        }),
        // Mismo día SIN hora, createdAt ANTERIOR -> excluido
        makeMove({
          id: 'same-day-notime-before',
          kind: 'expense',
          amount: 3000,
          date: '2026-11-10',
          createdAt: '2026-11-10T13:30:00+01:00',
          concept: 'Sin hora antes',
          bank: 'BBVA',
        }),
        // Mismo día SIN hora, createdAt POSTERIOR -> incluido (+5000)
        makeMove({
          id: 'same-day-notime-after',
          kind: 'income',
          amount: 5000,
          date: '2026-11-10',
          createdAt: '2026-11-10T15:00:00+01:00',
          concept: 'Sin hora después',
          bank: 'BBVA',
        }),
        // Día posterior -> incluido (-1500)
        makeMove({
          id: 'next-day',
          kind: 'expense',
          amount: 1500,
          date: '2026-11-12',
          concept: 'Día siguiente',
          bank: 'BBVA',
        }),
        // Otro banco -> no cuenta
        makeMove({
          id: 'other-bank',
          kind: 'expense',
          amount: 9999,
          date: '2026-11-12',
          concept: 'Otro banco',
          bank: 'ING',
        }),
      ],
    })
    const bbva = addBank(book, 'BBVA')

    // Sin referencia aún
    expect(estimate(book, bbva, '2026-12-19')).toEqual({ count: 7, since: 0 })

    // Anotación inicial: 1000,00 € a las 14:00+01:00 del 2026-11-10
    setReference(book, bbva.id, 100_000, '2026-11-10T14:00:00+01:00')
    const est = estimate(book, bbva, '2026-12-11') // 31 días después
    // 100_000 - 2_000 + 5_000 - 1_500 = 101_500
    expect(est).toEqual({
      balance: 101_500,
      age: 31,
      count: 7,
      since: 3,
    })
    expect(isStaleReference(est)).toBe(true)

    // Al renovar la referencia guarda la diferencia respecto a la estimación anterior (101_500)
    setReference(book, bbva.id, 102_000, '2026-12-11T10:00:00+01:00')
    expect(bbva.reference?.difference).toBe(500)
    const fresh = estimate(book, bbva, '2026-12-11')
    expect(fresh).toEqual({ balance: 102_000, age: 0, count: 7, since: 0 })
    expect(isStaleReference(fresh)).toBe(false)
  })
})

describe('banking: reconciliation y reconcile (req. 109-110)', () => {
  it('calcula diferencia solo cuando todos los bancos tienen referencia y excluye efectivo e inactivas', () => {
    const book = makeBook({
      wallets: [
        makeWallet({ id: 'w-main', name: 'Principal', kind: 'bank', balance: 80_000, main: true }),
        makeWallet({ id: 'w-subs', name: 'Suscripciones', kind: 'subscriptions', balance: 20_000 }),
        makeWallet({ id: 'w-cash', name: 'Efectivo', kind: 'cash', balance: 15_000 }),
        makeWallet({ id: 'w-inactive', name: 'Cerrada', kind: 'bank', balance: 50_000, active: false }),
      ],
    })

    // Sin bancos -> sin diferencia
    expect(reconciliation(book)).toEqual({ banks: 0, wallets: 100_000 })

    const b1 = addBank(book, 'BBVA')
    const b2 = addBank(book, 'ING')
    setReference(book, b1.id, 70_000, '2026-12-10T10:00:00+01:00')

    // Falta referencia en ING -> difference undefined
    expect(reconciliation(book)).toEqual({ banks: 70_000, wallets: 100_000 })
    expect(() => reconcile(book, 'w-main')).toThrow()

    // Ahora ambos bancos tienen referencia: 70_000 + 35_000 = 105_000 vs wallets 100_000 => +5_000
    setReference(book, b2.id, 35_000, '2026-12-10T10:00:00+01:00')
    expect(reconciliation(book)).toEqual({
      banks: 105_000,
      wallets: 100_000,
      difference: 5_000,
    })

    // Rechaza cartera de efectivo e inactiva
    expect(() => reconcile(book, 'w-cash')).toThrow()
    expect(() => reconcile(book, 'w-inactive')).toThrow()

    // Anticipa y aplica el ajuste positivo
    expect(previewReconcile(book, 'w-main')).toEqual({
      walletId: 'w-main',
      currentBalance: 80_000,
      difference: 5_000,
      newBalance: 85_000,
    })

    const adj = reconcile(book, 'w-main', '2026-12-19')
    expect(adj.kind).toBe('income')
    expect(adj.amount).toBe(5_000)
    expect(adj.internal).toBe('adjustment')
    expect(adj.source).toBe('adjustment')
    expect(adj.walletId).toBe('w-main')
    expect(book.wallets.find((w) => w.id === 'w-main')?.balance).toBe(85_000)
    expect(reconciliation(book).difference).toBe(0)

    // Con diferencia 0 no permite volver a cuadrar
    expect(() => reconcile(book, 'w-main')).toThrow()
  })

  it('cuadra también una diferencia negativa creando un ajuste interno de gasto', () => {
    const book = makeBook({
      wallets: [makeWallet({ id: 'w1', name: 'Cuenta', kind: 'bank', balance: 50_000 })],
    })
    const b1 = addBank(book, 'BBVA')
    setReference(book, b1.id, 47_500, '2026-12-10T10:00:00+01:00')

    const adj = reconcile(book, 'w1', '2026-12-19')
    expect(adj.kind).toBe('expense')
    expect(adj.amount).toBe(2_500)
    expect(adj.internal).toBe('adjustment')
    expect(book.wallets[0].balance).toBe(47_500)
    expect(reconciliation(book).difference).toBe(0)
  })
})
