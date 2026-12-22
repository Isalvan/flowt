import { describe, expect, it } from 'vitest'
import type { Book, Category, Movement, Subscription, Wallet } from '../src/domain/model'
import {
  emptyReportFilters,
  filterReport,
  reportCsv,
  reportText,
  reportTotals,
} from '../src/domain/reports'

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

describe('reports: filterReport (req. 132)', () => {
  it('elimina duplicados por id y filtra inclusivamente por fecha, tipo, cartera (incluido reparto) y texto', () => {
    const m1 = makeMove({
      id: 'm1',
      kind: 'expense',
      amount: 1500,
      date: '2026-12-01',
      concept: 'Café con leche',
      walletId: 'w-main',
    })
    const m1Dup = makeMove({
      id: 'm1',
      kind: 'expense',
      amount: 1500,
      date: '2026-12-01',
      concept: 'Café con leche',
      walletId: 'w-main',
    })
    const m2 = makeMove({
      id: 'm2',
      kind: 'income',
      amount: 200_000,
      date: '2026-12-10',
      concept: 'Nómina Diciembre',
      distribution: {
        allocations: [
          { walletId: 'w-main', amount: 150_000, reason: 'remainder' },
          { walletId: 'w-save', amount: 50_000, reason: 'fixed' },
        ],
        repayments: [],
        extras: [],
        unassigned: 0,
      },
    })
    const m3 = makeMove({
      id: 'm3',
      kind: 'expense',
      amount: 3000,
      date: '2026-12-15',
      concept: 'Supermercado',
      originalConcept: 'COMPRA MERCADONA',
      walletId: 'w-save',
    })
    const book = makeBook({ movements: [m1, m1Dup, m2, m3] })

    // Sin filtros: 3 únicos ordenados más recientes primero
    expect(filterReport(book, emptyReportFilters()).map((m) => m.id)).toEqual(['m3', 'm2', 'm1'])

    // Rango de fechas inclusivo
    expect(
      filterReport(book, { ...emptyReportFilters(), from: '2026-12-01', to: '2026-12-10' }).map(
        (m) => m.id,
      ),
    ).toEqual(['m2', 'm1'])

    // Filtro por cartera incluye movimientos repartidos
    expect(
      filterReport(book, { ...emptyReportFilters(), walletId: 'w-save' }).map((m) => m.id),
    ).toEqual(['m3', 'm2'])

    // Filtro por tipo
    expect(
      filterReport(book, { ...emptyReportFilters(), kind: 'income' }).map((m) => m.id),
    ).toEqual(['m2'])

    // Búsqueda insensible a mayúsculas y tildes sobre concepto y concepto original
    expect(
      filterReport(book, { ...emptyReportFilters(), search: 'CAFE' }).map((m) => m.id),
    ).toEqual(['m1'])
    expect(
      filterReport(book, { ...emptyReportFilters(), search: 'mercadona' }).map((m) => m.id),
    ).toEqual(['m3'])
  })
})

describe('reports: reportTotals (req. 45, 134)', () => {
  it('separa devoluciones de ingresos ordinarios, aplica gastos netos, ajustes internos y contrasta con carteras', () => {
    const salary = makeMove({
      id: 'inc-salary',
      kind: 'income',
      amount: 200_000,
      date: '2026-12-01',
      concept: 'Nómina',
      walletId: 'w-main',
    })
    const dinner = makeMove({
      id: 'exp-dinner',
      kind: 'expense',
      amount: 10_000,
      date: '2026-12-05',
      concept: 'Cena grupo',
      walletId: 'w-main',
    })
    // Bizum de 50 €: 40 € compensan la cena (devolución) y 10 € quedan sin asignar (ingreso ordinario)
    const bizum = makeMove({
      id: 'inc-bizum',
      kind: 'income',
      amount: 5_000,
      date: '2026-12-06',
      concept: 'Bizum Ana',
      walletId: 'w-main',
    })
    // Retirada interna emparejada (efecto agregado 0)
    const wdOut = makeMove({
      id: 'wd-out',
      kind: 'expense',
      amount: 3_000,
      date: '2026-12-07',
      concept: 'Retirada cajero',
      walletId: 'w-main',
      internal: 'withdrawal',
    })
    const wdIn = makeMove({
      id: 'wd-in',
      kind: 'income',
      amount: 3_000,
      date: '2026-12-07',
      concept: 'Retirada cajero',
      walletId: 'w-cash',
      method: 'cash',
      internal: 'withdrawal',
    })
    // Ajuste interno de conciliación (+10 €)
    const adjustment = makeMove({
      id: 'adj-1',
      kind: 'income',
      amount: 1_000,
      date: '2026-12-08',
      concept: 'Ajuste de conciliación bancaria',
      walletId: 'w-main',
      source: 'adjustment',
      internal: 'adjustment',
    })

    // Saldo real en carteras activas: 193_000 (w-main) + 3_000 (w-cash) = 196_000
    // Balance histórico: external (201_000 - 6_000 = 195_000) + internal (+1_000) = 196_000 -> diferencia 0
    const book = makeBook({
      wallets: [
        makeWallet({ id: 'w-main', name: 'Principal', kind: 'bank', balance: 193_000 }),
        makeWallet({ id: 'w-cash', name: 'Efectivo', kind: 'cash', balance: 3_000 }),
        makeWallet({ id: 'w-off', name: 'Inactiva', kind: 'bank', balance: 99_000, active: false }),
      ],
      movements: [salary, dinner, bizum, wdOut, wdIn, adjustment],
      compensations: [
        { id: 'c1', expenseId: 'exp-dinner', incomeId: 'inc-bizum', amount: 4_000, person: 'Ana' },
      ],
    })

    const totals = reportTotals(book, book.movements)
    expect(totals).toEqual({
      income: 201_000,
      expenses: 6_000,
      refunds: 4_000,
      external: 195_000,
      internal: 1_000,
      wallets: 196_000,
      difference: 0,
    })

    // Si la cartera tiene un desfase inicial de +500 céntimos, lo refleja `difference`
    book.wallets[0].balance += 500
    expect(reportTotals(book, book.movements).difference).toBe(500)
  })
})

describe('reports: reportText y reportCsv (req. 51, 135-136)', () => {
  function sampleBook(): Book {
    const categories: Category[] = [
      { id: 'cat-food', name: 'Comida', kind: 'expense', color: '#f00', icon: 'utensils' },
      { id: 'cat-subs', name: 'Suscripciones', kind: 'expense', color: '#00f', icon: 'repeat' },
    ]
    const wallets: Wallet[] = [
      makeWallet({ id: 'w-main', name: 'Principal', kind: 'bank', balance: 100_000, main: true }),
      makeWallet({ id: 'w-off', name: 'Archivada', kind: 'bank', balance: 50_000, active: false }),
    ]
    const subscriptions: Subscription[] = [
      {
        id: 's-active',
        name: 'Spotify',
        amount: 1099,
        own: 550,
        start: '2026-01-15',
        interval: 1,
        categoryId: 'cat-subs',
        walletId: 'w-main',
        active: true,
      },
      {
        id: 's-paused',
        name: 'HBO',
        amount: 999,
        start: '2026-01-15',
        interval: 1,
        categoryId: 'cat-subs',
        active: false,
      },
    ]
    const exp = makeMove({
      id: 'm-exp',
      kind: 'expense',
      amount: 4000,
      date: '2026-12-10',
      concept: 'Cena | Amigos',
      categoryId: 'cat-food',
      confirmed: true,
      walletId: 'w-main',
      bank: 'BBVA',
    })
    const inc = makeMove({
      id: 'm-inc',
      kind: 'income',
      amount: 2000,
      date: '2026-12-11',
      concept: 'Bizum Ana',
      categoryId: 'cat-food',
      confirmed: false,
      walletId: 'w-main',
      bank: 'BBVA',
    })
    return makeBook({
      categories,
      wallets,
      subscriptions,
      movements: [exp, inc],
      compensations: [
        { id: 'comp-1', expenseId: 'm-exp', incomeId: 'm-inc', amount: 2000, person: 'Ana' },
      ],
    })
  }

  it('genera JSON y Markdown con movimientos, compensaciones, carteras y suscripciones activas', () => {
    const book = sampleBook()
    const rows = filterReport(book, emptyReportFilters())

    const json = JSON.parse(reportText(book, rows, 'json')) as {
      count: number
      movements: { id: string; net: number }[]
      compensations: { id: string }[]
      wallets: { id: string }[]
      subscriptions: { id: string }[]
    }
    expect(json.count).toBe(2)
    expect(json.movements.find((m) => m.id === 'm-exp')?.net).toBe(2000)
    expect(json.compensations.map((c) => c.id)).toEqual(['comp-1'])
    expect(json.wallets.map((w) => w.id)).toEqual(['w-main'])
    expect(json.subscriptions.map((s) => s.id)).toEqual(['s-active'])

    const md = reportText(book, rows, 'markdown')
    expect(md).toContain('# Informe financiero')
    expect(md).toContain('## Resumen')
    expect(md).toContain('## Movimientos')
    expect(md).toContain('Cena \\| Amigos')
    expect(md).toContain('## Compensaciones')
    expect(md).toContain('## Carteras')
    expect(md).toContain('Principal')
    expect(md).not.toContain('Archivada')
    expect(md).toContain('## Suscripciones activas')
    expect(md).toContain('Spotify')
    expect(md).not.toContain('HBO')
  })

  it('exporta CSV con todos los campos del req. 51 y 136 y neutraliza fórmulas de hoja de cálculo', () => {
    const book = sampleBook()
    const formulaMove = makeMove({
      id: 'm-formula',
      kind: 'expense',
      amount: 1234,
      date: '2026-12-12',
      concept: '=HYPERLINK("http://evil.example","clic")',
      categoryId: undefined,
      confirmed: false,
      walletId: 'w-main',
      bank: '+BBVA',
    })
    const plusMove = makeMove({
      id: 'm-plus',
      kind: 'expense',
      amount: 500,
      date: '2026-12-12',
      concept: '  @SUM(1+1)',
      confirmed: false,
      walletId: 'w-main',
      bank: '-ING',
    })
    const tabMove = makeMove({
      id: 'm-tab',
      kind: 'expense',
      amount: 600,
      date: '2026-12-12',
      concept: '\t=cmd',
      confirmed: true,
      categoryId: 'cat-food',
      method: 'cash',
      walletId: 'w-main',
    })
    book.movements.push(formulaMove, plusMove, tabMove)

    const csv = reportCsv(book, [
      book.movements[0], // m-exp (confirmada, compensada)
      book.movements[1], // m-inc (propuesta, compensada)
      formulaMove,
      plusMove,
      tabMove,
    ])
    const lines = csv.split('\n')

    expect(lines[0]).toBe(
      'id,fecha,tipo,concepto,categoria,estado_clasificacion,importe_bruto,importe_neto,cartera,origen_destino,notas_compensacion',
    )
    expect(lines).toHaveLength(6)

    // Fila confirmada con compensación: bruto 40.00, neto 20.00, nota de compensación con Ana
    expect(lines[1]).toContain('m-exp,2026-12-10,gasto,Cena | Amigos,Comida,confirmada,40.00,20.00,Principal,BBVA,')
    expect(lines[1]).toContain('Bizum Ana (20,00 €, Ana)')

    // Fila con categoría propuesta (no confirmada)
    expect(lines[2]).toContain('m-inc,2026-12-11,ingreso,Bizum Ana,Comida,propuesta,20.00,0.00,Principal,BBVA,')

    // Neutralización de fórmulas: =, +, -, @, espacios previos y tabulador
    expect(lines[3]).toContain('"\'=HYPERLINK(""http://evil.example"",""clic"")"')
    expect(lines[3]).toContain(',pendiente,12.34,12.34,Principal,\'+BBVA,')
    expect(lines[4]).toContain(',\'  @SUM(1+1),Sin categoría,pendiente,5.00,5.00,Principal,\'-ING,')
    expect(lines[5]).toContain(',\'\t=cmd,Comida,confirmada,6.00,6.00,Principal,Efectivo,')
  })
})
