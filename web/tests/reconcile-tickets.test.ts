import { describe, expect, it } from 'vitest'
import type { Book, Movement, Ticket } from '../src/domain/model'
import {
  splitTicket,
  ticketDifference,
  ticketMatch,
  ticketPayments,
  ticketText,
  validateTicket,
} from '../src/domain/tickets'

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

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    merchant: 'Mercadona',
    date: '2026-12-18',
    total: 3000,
    currency: 'EUR',
    lines: [
      { description: 'Fruta', amount: 1200, people: [] },
      { description: 'Leche', amount: 1800, people: [] },
    ],
    people: [],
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

describe('tickets: validateTicket (req. 69, 72)', () => {
  const NOW = '2026-12-19'

  it('acepta tickets válidos en límites exactos (120 chars, 10.000, 12 participantes, 40 chars)', () => {
    const valid = makeTicket({
      merchant: 'M'.repeat(120),
      date: NOW,
      total: 1_000_000,
      lines: [{ description: 'D'.repeat(120), amount: 1_000_000, people: ['Yo'] }],
      people: [
        'Yo',
        'P'.repeat(40),
        'Ana',
        'Luis',
        'Marta',
        'Carlos',
        'Sofía',
        'Diego',
        'Elena',
        'Pablo',
        'Nuria',
        'Hugo',
      ],
    })
    expect(() => validateTicket(valid, NOW)).not.toThrow()
  })

  it('rechaza comercio vacío o >120 chars, fecha futura o inválida y total fuera de rango', () => {
    expect(() => validateTicket(makeTicket({ merchant: '   ' }), NOW)).toThrow()
    expect(() => validateTicket(makeTicket({ merchant: 'A'.repeat(121) }), NOW)).toThrow()
    expect(() => validateTicket(makeTicket({ date: '2026-12-20' }), NOW)).toThrow()
    expect(() => validateTicket(makeTicket({ date: '2026-02-30' }), NOW)).toThrow()
    expect(() => validateTicket(makeTicket({ total: 0 }), NOW)).toThrow()
    expect(() => validateTicket(makeTicket({ total: -100 }), NOW)).toThrow()
    expect(() => validateTicket(makeTicket({ total: 1_000_001 }), NOW)).toThrow()
    expect(() => validateTicket(makeTicket({ total: 12.5 }), NOW)).toThrow()
  })

  it('rechaza líneas inválidas, >12 participantes, nombres >40 chars o duplicados por mayúsculas/tildes', () => {
    expect(() =>
      validateTicket(
        makeTicket({ lines: [{ description: '', amount: 500, people: [] }] }),
        NOW,
      ),
    ).toThrow()
    expect(() =>
      validateTicket(
        makeTicket({ lines: [{ description: 'X'.repeat(121), amount: 500, people: [] }] }),
        NOW,
      ),
    ).toThrow()
    expect(() =>
      validateTicket(
        makeTicket({ lines: [{ description: 'Pan', amount: 0, people: [] }] }),
        NOW,
      ),
    ).toThrow()
    expect(() =>
      validateTicket(
        makeTicket({
          people: Array.from({ length: 13 }, (_, i) => `Persona ${i}`),
        }),
        NOW,
      ),
    ).toThrow()
    expect(() =>
      validateTicket(makeTicket({ people: ['Yo', 'A'.repeat(41)] }), NOW),
    ).toThrow()
    expect(() =>
      validateTicket(makeTicket({ people: ['Yo', 'José', 'jose'] }), NOW),
    ).toThrow()
    expect(() =>
      validateTicket(
        makeTicket({
          people: ['Yo', 'Ana'],
          lines: [{ description: 'Café', amount: 300, people: ['Desconocido'] }],
        }),
        NOW,
      ),
    ).toThrow()
  })
})

describe('tickets: ticketMatch (req. 70-71)', () => {
  it('encuentra gasto externo sin ticket a <=3 días y <=1 céntimo priorizando comercio y luego cercanía', () => {
    const ticket = makeTicket({
      merchant: 'Café Central',
      date: '2026-12-15',
      total: 1500,
    })

    const sameDayOther = makeMove({
      id: 'other-same-day',
      kind: 'expense',
      amount: 1500,
      date: '2026-12-15',
      concept: 'Pago tarjeta 4321',
    })
    const merchantFarther = makeMove({
      id: 'merchant-3d',
      kind: 'expense',
      amount: 1501, // 1 céntimo de diferencia
      date: '2026-12-18', // 3 días después
      concept: 'CAFE CENTRAL MADRID',
    })
    const merchantCloser = makeMove({
      id: 'merchant-1d',
      kind: 'expense',
      amount: 1499, // 1 céntimo menos
      date: '2026-12-14', // 1 día antes
      concept: 'Café Central',
    })

    const book = makeBook({ movements: [sameDayOther, merchantFarther, merchantCloser] })
    expect(ticketMatch(book, ticket)?.id).toBe('merchant-1d')

    // Si merchantCloser ya tiene ticket, prioriza merchantFarther (por comercio) frente a sameDayOther
    merchantCloser.ticket = ticket
    expect(ticketMatch(book, ticket)?.id).toBe('merchant-3d')

    // Si ninguno coincide en comercio, elige sameDayOther por cercanía de fecha
    merchantFarther.ticket = ticket
    expect(ticketMatch(book, ticket)?.id).toBe('other-same-day')
  })

  it('excluye ingresos, internos, gastos >3 días o con >=2 céntimos de diferencia', () => {
    const ticket = makeTicket({ merchant: 'Mercadona', date: '2026-12-15', total: 2000 })
    const book = makeBook({
      movements: [
        makeMove({ id: 'inc', kind: 'income', amount: 2000, date: '2026-12-15', concept: 'Mercadona' }),
        makeMove({
          id: 'int',
          kind: 'expense',
          amount: 2000,
          date: '2026-12-15',
          concept: 'Mercadona',
          internal: 'transfer',
        }),
        makeMove({ id: 'too-far', kind: 'expense', amount: 2000, date: '2026-12-19', concept: 'Mercadona' }),
        makeMove({ id: 'two-cents', kind: 'expense', amount: 2002, date: '2026-12-15', concept: 'Mercadona' }),
      ],
    })
    expect(ticketMatch(book, ticket)).toBeUndefined()
  })
})

describe('tickets: splitTicket, ticketDifference, ticketText y ticketPayments (req. 72-76)', () => {
  it('devuelve lista vacía si el ticket no está dividido', () => {
    expect(splitTicket(makeTicket({ people: [] }))).toEqual([])
  })

  it('reparte líneas asignadas y sin asignar con suma exacta al céntimo', () => {
    const ticket = makeTicket({
      total: 1000, // 10,00 €
      people: ['Yo', 'Ana', 'José'],
      lines: [
        { description: 'Pizza compartida', amount: 1000, people: [] }, // sin asignación -> todos
      ],
    })
    const shares = splitTicket(ticket)
    expect(shares).toEqual([
      { name: 'Yo', amount: 334 },
      { name: 'Ana', amount: 333 },
      { name: 'José', amount: 333 },
    ])
    expect(shares.reduce((acc, s) => acc + s.amount, 0)).toBe(1000)
  })

  it('distribuye proporcionalmente la diferencia respecto al total y avisa si supera 5 céntimos', () => {
    const ticket = makeTicket({
      total: 1100, // líneas suman 1000 -> +100 céntimos (+10 %)
      people: ['Yo', 'Ana'],
      lines: [
        { description: 'Menú Yo', amount: 400, people: ['Yo'] },
        { description: 'Menú Ana', amount: 600, people: ['ana'] }, // insensible a mayúsculas
      ],
    })

    const diff = ticketDifference(ticket)
    expect(diff).toEqual({ linesTotal: 1000, difference: 100, warn: true })

    const shares = splitTicket(ticket)
    expect(shares).toEqual([
      { name: 'Yo', amount: 440 },
      { name: 'Ana', amount: 660 },
    ])
    expect(shares.reduce((acc, s) => acc + s.amount, 0)).toBe(1100)

    // Diferencia de 5 céntimos exactos NO dispara aviso (> 5 céntimos)
    const exactFive = makeTicket({
      total: 1005,
      people: ['Yo', 'Ana'],
      lines: [
        { description: 'A', amount: 400, people: ['Yo'] },
        { description: 'B', amount: 600, people: ['Ana'] },
      ],
    })
    expect(ticketDifference(exactFive).warn).toBe(false)
    const sharesFive = splitTicket(exactFive)
    expect(sharesFive).toEqual([
      { name: 'Yo', amount: 402 },
      { name: 'Ana', amount: 603 },
    ])
  })

  it('ajusta el redondeo con resto mayor en casos no divisibles y mantiene en 0 a quien no tiene líneas', () => {
    const ticket = makeTicket({
      total: 101,
      people: ['Yo', 'Ana', 'Luis'],
      lines: [
        { description: 'Plato Yo', amount: 40, people: ['Yo'] },
        { description: 'Plato Ana', amount: 60, people: ['Ana'] },
      ],
    })
    // Escalado: Yo=40.4, Ana=60.6, Luis=0 -> Ana tiene mayor fracción (0.6) y recibe el céntimo
    const shares = splitTicket(ticket)
    expect(shares).toEqual([
      { name: 'Yo', amount: 40 },
      { name: 'Ana', amount: 61 },
      { name: 'Luis', amount: 0 },
    ])
    expect(shares.reduce((acc, s) => acc + s.amount, 0)).toBe(101)
  })

  it('genera ticketText con comercio, fecha, participantes, importes individuales y total', () => {
    const ticket = makeTicket({
      merchant: 'Restaurante Sol',
      date: '2026-12-18',
      total: 4500,
      currency: 'EUR',
      people: ['Yo', 'Ana', 'Luis'],
      lines: [],
    })
    const text = ticketText(ticket)
    expect(text).toContain('Restaurante Sol')
    expect(text).toContain('2026-12-18')
    expect(text).toContain('Yo: 15,00 €')
    expect(text).toContain('Ana: 15,00 €')
    expect(text).toContain('Luis: 15,00 €')
    expect(text).toContain('Total: 45,00 €')
  })

  it('identifica los pagos recibidos por participante desde las compensaciones vinculadas (req. 76)', () => {
    const ticket = makeTicket({
      total: 6000,
      people: ['Yo', 'Ana', 'Luis'],
      lines: [],
    })
    const exp = makeMove({
      id: 'e1',
      kind: 'expense',
      amount: 6000,
      date: '2026-12-18',
      concept: 'Cena',
      ticket,
    })
    const inc = makeMove({
      id: 'i1',
      kind: 'income',
      amount: 2000,
      date: '2026-12-19',
      concept: 'Bizum Ana',
    })
    const book = makeBook({
      movements: [exp, inc],
      compensations: [{ id: 'c1', expenseId: 'e1', incomeId: 'i1', amount: 2000, person: 'ana' }],
    })

    expect(ticketPayments(book, 'e1')).toEqual([
      { name: 'Yo', amount: 2000, paid: 0, pending: 2000 },
      { name: 'Ana', amount: 2000, paid: 2000, pending: 0 },
      { name: 'Luis', amount: 2000, paid: 0, pending: 2000 },
    ])
  })
})
