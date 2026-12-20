import { describe, expect, it } from 'vitest'
import type { Book, Category, Movement, Wallet } from '../src/domain/model'
import { external, net, totalBalance } from '../src/domain/common'
import {
  convertMovement,
  debtInfo,
  defaultBank,
  defaultExpenseWallet,
  distribute,
  explicitDistribution,
  inactiveWallets,
  lend,
  postMovement,
  reassignExpense,
  removeMovement,
  restoreWallet,
  retireImpact,
  retireWallet,
  reverseDebt,
  saveWallet,
  topUp,
  transfer,
  walletStatus,
  withdraw,
} from '../src/domain/ledger'

function makeWallet(overrides: Partial<Wallet> & { id: string }): Wallet {
  return {
    name: overrides.id,
    kind: 'bank',
    active: true,
    balance: 0,
    color: '#2563eb',
    icon: 'wallet',
    rule: { type: 'none', value: 0 },
    priority: 10,
    ...overrides,
  }
}

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    wallets: [
      makeWallet({
        id: 'main',
        name: 'Principal',
        main: true,
        remainder: true,
        balance: 100_000,
        priority: 10,
      }),
      makeWallet({
        id: 'savings',
        name: 'Ahorro',
        balance: 50_000,
        rule: { type: 'fixed', value: 20_000 },
        priority: 1,
      }),
    ],
    categories: [
      {
        id: 'cat-food',
        name: 'Comida',
        kind: 'expense',
        color: '#ef4444',
        icon: 'utensils',
      },
      {
        id: 'cat-salary',
        name: 'Nómina',
        kind: 'income',
        color: '#10b981',
        icon: 'briefcase',
      },
      {
        id: 'cat-both',
        name: 'Varios',
        kind: 'both',
        color: '#6b7280',
        icon: 'tag',
      },
    ],
    movements: [],
    compensations: [],
    banks: [{ id: 'b1', name: 'BBVA' }, { id: 'b2', name: 'ING' }],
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

function makeMovement(
  overrides: Partial<Movement> & { id: string },
): Movement {
  return {
    kind: 'expense',
    amount: 10_000,
    date: '2026-06-10',
    createdAt: '2026-06-10T10:00:00.000Z',
    concept: 'Compra',
    method: 'bank',
    source: 'manual',
    bank: 'BBVA',
    ...overrides,
  }
}

describe('saveWallet y consultas de cartera (req. 18, 19, 52, 54-57, 60)', () => {
  it('crea y actualiza carteras conservando saldo y deuda y desmarcando principal/remanente previas', () => {
    const b = makeBook()
    const travel = makeWallet({
      id: 'travel',
      name: '  Viajes  ',
      balance: 15_000,
      main: true,
      remainder: true,
      rule: { type: 'percent', value: 1500 },
      priority: 2,
      goal: 100_000,
      cap: true,
      extra: { amount: 10_000, months: [12, 6, 6] },
      minimum: { amount: 5_000, lenderId: 'main' },
    })

    saveWallet(b, travel)

    const saved = b.wallets.find((w) => w.id === 'travel')!
    const oldMain = b.wallets.find((w) => w.id === 'main')!
    expect(saved.name).toBe('Viajes')
    expect(saved.balance).toBe(15_000)
    expect(saved.main).toBe(true)
    expect(saved.remainder).toBe(true)
    expect(saved.extra).toEqual({ amount: 10_000, months: [6, 12] })
    expect(oldMain.main).toBeUndefined()
    expect(oldMain.remainder).toBeUndefined()

    // Añadimos una deuda y modificamos el saldo real; saveWallet debe conservarlos.
    saved.balance = 40_000
    saved.debt = { lenderId: 'main', amount: 12_000, installment: 4_000 }

    saveWallet(b, {
      ...saved,
      name: 'Vacaciones',
      balance: 999_999,
      debt: undefined,
      extra: undefined,
    })

    const updated = b.wallets.find((w) => w.id === 'travel')!
    expect(updated.name).toBe('Vacaciones')
    expect(updated.balance).toBe(40_000)
    expect(updated.debt).toEqual({
      lenderId: 'main',
      amount: 12_000,
      installment: 4_000,
    })
    expect(updated.extra).toBeUndefined()
  })

  it('impide cambiar reglas especiales y valida porcentajes <= 100 %, topes, extras y mínimo', () => {
    const subs = makeWallet({
      id: 'subs',
      name: 'Suscripciones',
      kind: 'subscriptions',
      rule: { type: 'fixed', value: 4_500 },
      priority: 0,
    })
    const cash = makeWallet({
      id: 'cash',
      name: 'Efectivo',
      kind: 'cash',
      rule: { type: 'none', value: 0 },
      priority: 99,
    })
    const b = makeBook()
    b.wallets.push(subs, cash)

    // Editar nombre de suscripciones manteniendo la regla sí está permitido.
    saveWallet(b, { ...subs, name: 'Cuotas mensuales' })
    expect(b.wallets.find((w) => w.id === 'subs')!.name).toBe(
      'Cuotas mensuales',
    )

    // Cambiar la regla de suscripciones o marcarla principal/extra falla.
    expect(() =>
      saveWallet(b, { ...subs, rule: { type: 'fixed', value: 5_000 } }),
    ).toThrow()
    expect(() => saveWallet(b, { ...subs, main: true })).toThrow()
    expect(() =>
      saveWallet(b, { ...subs, extra: { amount: 1_000, months: [6] } }),
    ).toThrow()

    // Efectivo e internas no admiten reglas, tipo distinto ni flags.
    expect(() =>
      saveWallet(b, { ...cash, rule: { type: 'fixed', value: 1_000 } }),
    ).toThrow()
    expect(() => saveWallet(b, { ...cash, kind: 'bank' })).toThrow()
    expect(() =>
      saveWallet(
        b,
        makeWallet({
          id: 'int1',
          kind: 'internal',
          rule: { type: 'percent', value: 500 },
        }),
      ),
    ).toThrow()

    // Porcentajes > 100 % fallan; 100 % exacto pasa.
    saveWallet(
      b,
      makeWallet({
        id: 'p1',
        rule: { type: 'percent', value: 6000 },
      }),
    )
    expect(() =>
      saveWallet(
        b,
        makeWallet({
          id: 'p2',
          rule: { type: 'percent', value: 4001 },
        }),
      ),
    ).toThrow()
    saveWallet(
      b,
      makeWallet({
        id: 'p2',
        rule: { type: 'percent', value: 4000 },
      }),
    )

    // Tope sin objetivo, meses inválidos o autopréstamo fallan.
    expect(() =>
      saveWallet(b, makeWallet({ id: 'bad-cap', cap: true })),
    ).toThrow()
    expect(() =>
      saveWallet(
        b,
        makeWallet({
          id: 'bad-extra',
          extra: { amount: 500, months: [0, 13] },
        }),
      ),
    ).toThrow()
    expect(() =>
      saveWallet(
        b,
        makeWallet({
          id: 'bad-min',
          minimum: { amount: 5_000, lenderId: 'bad-min' },
        }),
      ),
    ).toThrow()
  })

  it('expone helpers de estado, banco por defecto y cartera de gasto por defecto', () => {
    const b = makeBook()
    expect(defaultBank(b)).toBe('BBVA')
    expect(defaultExpenseWallet(b)?.id).toBe('main')

    // Si no hay principal, usa la primera bancaria activa disponible.
    delete b.wallets[0].main
    expect(defaultExpenseWallet(b)?.id).toBe('main')
    b.wallets[0].active = false
    expect(defaultExpenseWallet(b)?.id).toBe('savings')

    const wGoal = makeWallet({
      id: 'g1',
      name: 'Coche',
      balance: 75_000,
      goal: 100_000,
      cap: true,
    })
    expect(walletStatus(wGoal)).toMatchObject({
      progress: 0.75,
      remainingToGoal: 25_000,
      reached: false,
      cap: true,
    })
    wGoal.balance = 120_000
    expect(walletStatus(wGoal)).toMatchObject({
      progress: 1,
      remainingToGoal: 0,
      reached: true,
    })
  })
})

describe('distribute — reparto automático puro (req. 53-56, 59, 62)', () => {
  it('aplica fijas -> extras de nómina -> porcentajes sobre ingreso original -> remanente sin mutar Book', () => {
    const b = makeBook({
      wallets: [
        makeWallet({
          id: 'subs',
          name: 'Suscripciones',
          kind: 'subscriptions',
          rule: { type: 'fixed', value: 5_000 },
          priority: 0,
        }),
        makeWallet({
          id: 'fixed1',
          name: 'Fija',
          rule: { type: 'fixed', value: 20_000 },
          extra: { amount: 15_000, months: [6, 12] },
          priority: 1,
        }),
        makeWallet({
          id: 'pct1',
          name: 'Inversión',
          rule: { type: 'percent', value: 1000 }, // 10 % del ingreso original
          priority: 2,
        }),
        makeWallet({
          id: 'rem',
          name: 'Remanente',
          remainder: true,
          priority: 5,
        }),
        makeWallet({
          id: 'main',
          name: 'Principal',
          main: true,
          priority: 6,
        }),
        makeWallet({
          id: 'cash',
          name: 'Efectivo',
          kind: 'cash',
          priority: 9,
        }),
        makeWallet({
          id: 'internal',
          name: 'Interna',
          kind: 'internal',
          priority: 9,
        }),
      ],
    })
    const snapshot = structuredClone(b)

    const dist = distribute(b, 200_000, '2026-06-01', true)

    // Pureza verificada.
    expect(b).toEqual(snapshot)

    // 50 € subs + 200 € fixed1 + 150 € extra fixed1 + 200 € (10% de 2000 €) pct1 + 1400 € rem = 2000 €.
    expect(dist.allocations).toEqual([
      { walletId: 'subs', amount: 5_000, reason: 'fixed' },
      { walletId: 'fixed1', amount: 20_000, reason: 'fixed' },
      { walletId: 'fixed1', amount: 15_000, reason: 'extra' },
      { walletId: 'pct1', amount: 20_000, reason: 'percent' },
      { walletId: 'rem', amount: 140_000, reason: 'remainder' },
    ])
    expect(dist.extras).toEqual(['fixed1'])
    expect(dist.repayments).toEqual([])
    expect(dist.unassigned).toBe(0)

    // Sin nómina: no aplica extras.
    const nonSalary = distribute(b, 200_000, '2026-06-01', false)
    expect(nonSalary.extras).toEqual([])
    expect(nonSalary.allocations.find((a) => a.reason === 'extra')).toBeUndefined()
    expect(nonSalary.allocations.find((a) => a.walletId === 'rem')?.amount).toBe(
      155_000,
    )
  })

  it('aplica la aportación extra una sola vez por mes de nómina y respeta prioridad ante dinero escaso', () => {
    const b = makeBook({
      wallets: [
        makeWallet({
          id: 'w1',
          rule: { type: 'fixed', value: 30_000 },
          extra: { amount: 10_000, months: [6] },
          priority: 1,
        }),
        makeWallet({
          id: 'w2',
          rule: { type: 'percent', value: 5000 },
          priority: 2,
        }),
        makeWallet({ id: 'main', main: true, priority: 5 }),
      ],
    })

    // Primera nómina de junio: registra extra en b.movements.
    postMovement(
      b,
      makeMovement({
        id: 'sal-1',
        kind: 'income',
        amount: 100_000,
        date: '2026-06-05',
        concept: 'Nómina junio',
      }),
    )

    // Segunda nómina del mismo mes: ya no aplica el extra de w1.
    const second = distribute(b, 100_000, '2026-06-25', true)
    expect(second.extras).toEqual([])
    expect(second.allocations.find((a) => a.reason === 'extra')).toBeUndefined()

    // En junio del año siguiente sí vuelve a aplicarse.
    const nextYear = distribute(b, 100_000, '2027-06-01', true)
    expect(nextYear.extras).toEqual(['w1'])

    // Ingreso escaso: no supera el dinero disponible (300 € fijos + 100 € extra + 50% de 350 € = 175 € pero solo quedan 0).
    const tight = distribute(b, 35_000, '2027-06-01', true)
    expect(tight.allocations).toEqual([
      { walletId: 'w1', amount: 30_000, reason: 'fixed' },
      { walletId: 'w1', amount: 5_000, reason: 'extra' },
    ])
    expect(tight.unassigned).toBe(0)
  })

  it('respeta topes de ahorro, desvía exceso a remanente/principal e informa unassigned si se agota la capacidad', () => {
    const b = makeBook({
      wallets: [
        makeWallet({
          id: 'goal',
          balance: 90_000,
          goal: 100_000,
          cap: true,
          rule: { type: 'fixed', value: 25_000 },
          priority: 1,
        }),
        makeWallet({
          id: 'rem',
          remainder: true,
          balance: 40_000,
          goal: 50_000,
          cap: true,
          priority: 2,
        }),
        makeWallet({
          id: 'main',
          main: true,
          balance: 45_000,
          goal: 50_000,
          cap: true,
          priority: 3,
        }),
      ],
    })

    // goal admite 10_000, rem admite 10_000, main admite 5_000 -> total 25_000, unassigned 15_000.
    const dist = distribute(b, 40_000, '2026-03-01', false)
    expect(dist.allocations).toEqual([
      { walletId: 'goal', amount: 10_000, reason: 'fixed' },
      { walletId: 'rem', amount: 10_000, reason: 'remainder' },
      { walletId: 'main', amount: 5_000, reason: 'remainder' },
    ])
    expect(dist.unassigned).toBe(15_000)
  })

  it('amortiza deudas con cuota en nómina y sin cuota en aportaciones distinguiendo deuda amortizada y abonos con tope', () => {
    const b = makeBook({
      wallets: [
        makeWallet({
          id: 'lender',
          balance: 96_000,
          goal: 100_000,
          cap: true, // Solo caben 4_000
          priority: 1,
        }),
        makeWallet({
          id: 'borrowerInstallment',
          rule: { type: 'fixed', value: 20_000 },
          debt: { lenderId: 'lender', amount: 10_000, installment: 10_000 },
          priority: 2,
        }),
        makeWallet({
          id: 'borrowerContrib',
          rule: { type: 'fixed', value: 8_000 },
          debt: { lenderId: 'main', amount: 5_000 },
          priority: 3,
        }),
        makeWallet({
          id: 'main',
          main: true,
          remainder: true,
          balance: 0,
          priority: 4,
        }),
      ],
    })

    // En ingreso NO nómina: solo se amortiza borrowerContrib (sin cuota), NO borrowerInstallment.
    const nonSalary = distribute(b, 50_000, '2026-04-01', false)
    expect(nonSalary.repayments).toEqual([
      { borrowerId: 'borrowerContrib', lenderId: 'main', amount: 5_000 },
    ])
    expect(
      nonSalary.allocations.find((a) => a.walletId === 'borrowerInstallment')
        ?.amount,
    ).toBe(20_000)
    expect(
      nonSalary.allocations.find((a) => a.walletId === 'borrowerContrib')
        ?.amount,
    ).toBe(3_000)

    // En nómina: borrowerInstallment amortiza 10_000 (deuda), pero lender solo absorbe 4_000 por su tope;
    // los 6_000 restantes fluyen al remanente (main).
    const salaryDist = distribute(b, 50_000, '2026-04-01', true)
    expect(salaryDist.repayments).toEqual([
      {
        borrowerId: 'borrowerInstallment',
        lenderId: 'lender',
        amount: 10_000,
        installment: 10_000,
      },
      { borrowerId: 'borrowerContrib', lenderId: 'main', amount: 5_000 },
    ])
    expect(salaryDist.allocations).toEqual([
      {
        walletId: 'lender',
        amount: 4_000,
        reason: 'repayment',
        debtorId: 'borrowerInstallment',
      },
      { walletId: 'borrowerInstallment', amount: 10_000, reason: 'fixed' },
      {
        walletId: 'main',
        amount: 5_000,
        reason: 'repayment',
        debtorId: 'borrowerContrib',
      },
      { walletId: 'borrowerContrib', amount: 3_000, reason: 'fixed' },
      { walletId: 'main', amount: 28_000, reason: 'remainder' },
    ])
    expect(salaryDist.unassigned).toBe(0)
  })
})

describe('explicitDistribution (req. 38)', () => {
  it('admite repetición de cartera, calcula remanente al final e ignora topes y deudas', () => {
    const b = makeBook({
      wallets: [
        makeWallet({
          id: 'a',
          balance: 100_000,
          goal: 100_000,
          cap: true,
          debt: { lenderId: 'b', amount: 5_000 },
        }),
        makeWallet({ id: 'b', main: true, remainder: true }),
      ],
    })

    const dist = explicitDistribution(b, 10_000, [
      { walletId: 'b', type: 'remainder', value: 0 }, // colocado al principio pero calculado al final
      { walletId: 'a', type: 'fixed', value: 2_000 },
      { walletId: 'a', type: 'percent', value: 2500 }, // 2_500
    ])

    expect(dist).toEqual({
      allocations: [
        { walletId: 'a', amount: 2_000, reason: 'explicit' },
        { walletId: 'a', amount: 2_500, reason: 'explicit' },
        { walletId: 'b', amount: 5_500, reason: 'explicit' },
      ],
      repayments: [],
      extras: [],
      unassigned: 0,
    })
  })

  it('exige cuadre exacto al céntimo y rechaza reglas inválidas', () => {
    const b = makeBook()

    // Sin remanente, falta 1 céntimo.
    expect(() =>
      explicitDistribution(b, 10_000, [
        { walletId: 'main', type: 'fixed', value: 9_999 },
      ]),
    ).toThrow()

    // Con remanente, fijas superan el total.
    expect(() =>
      explicitDistribution(b, 10_000, [
        { walletId: 'main', type: 'fixed', value: 10_001 },
        { walletId: 'savings', type: 'remainder', value: 0 },
      ]),
    ).toThrow()

    // Dos reglas de remanente rechazadas.
    expect(() =>
      explicitDistribution(b, 10_000, [
        { walletId: 'main', type: 'remainder', value: 0 },
        { walletId: 'savings', type: 'remainder', value: 0 },
      ]),
    ).toThrow()
  })
})

describe('postMovement y withdraw (req. 17-22)', () => {
  it('registra gastos bancarios permitiendo saldo negativo, exige banco si hay bancos y permite sin banco si b.banks vacío', () => {
    const b = makeBook()

    // Sin banco cuando b.banks no está vacío falla.
    expect(() =>
      postMovement(
        b,
        makeMovement({ id: 'm-nobank', bank: undefined, amount: 5_000 }),
      ),
    ).toThrow()

    // Normaliza mayúsculas/tildes del banco y usa principal por defecto.
    const exp = postMovement(
      b,
      makeMovement({
        id: 'm1',
        bank: ' bbva ',
        amount: 120_000,
        categoryId: 'cat-food',
      }),
    )
    expect(exp.bank).toBe('BBVA')
    expect(exp.walletId).toBe('main')
    expect(b.wallets[0].balance).toBe(-20_000)

    // Impide duplicar ID.
    expect(() =>
      postMovement(b, makeMovement({ id: 'm1', amount: 1_000 })),
    ).toThrow()

    // Sin bancos configurados permite registrar sin banco.
    const bNoBanks = makeBook({ banks: [] })
    const mNoBank = postMovement(
      bNoBanks,
      makeMovement({ id: 'm2', bank: undefined, amount: 5_000 }),
    )
    expect(mNoBank.bank).toBeUndefined()
    expect(bNoBanks.wallets[0].balance).toBe(95_000)
  })

  it('registra ingresos con destino único, distribución explícita o reparto automático reconociendo nómina', () => {
    const b = makeBook()
    b.wallets[1].extra = { amount: 5_000, months: [6] }

    // Destino único.
    postMovement(
      b,
      makeMovement({
        id: 'inc-single',
        kind: 'income',
        amount: 10_000,
        walletId: 'savings',
        concept: 'Regalo',
      }),
    )
    expect(b.wallets[1].balance).toBe(60_000)

    // Reparto explícito.
    const expl = explicitDistribution(b, 10_000, [
      { walletId: 'savings', type: 'fixed', value: 3_000 },
      { walletId: 'main', type: 'remainder', value: 0 },
    ])
    postMovement(
      b,
      makeMovement({
        id: 'inc-expl',
        kind: 'income',
        amount: 10_000,
        distribution: expl,
        concept: 'Venta',
      }),
    )
    expect(b.wallets[1].balance).toBe(63_000)
    expect(b.wallets[0].balance).toBe(107_000)

    // Reparto automático reconociendo nómina por categoría (aunque concepto no diga nómina).
    const sal = postMovement(
      b,
      makeMovement({
        id: 'inc-sal',
        kind: 'income',
        amount: 100_000,
        date: '2026-06-01',
        concept: 'Transferencia empresa',
        categoryId: 'cat-salary',
      }),
    )
    expect(sal.distribution?.extras).toEqual(['savings'])
    // savings: +20_000 fija +5_000 extra = +25_000 -> 88_000
    expect(b.wallets[1].balance).toBe(88_000)
    // main: +75_000 -> 182_000
    expect(b.wallets[0].balance).toBe(182_000)
  })

  it('gestiona efectivo sin banco creando cartera de efectivo y registra retiradas vinculadas (req. 21-22)', () => {
    const b = makeBook()

    // Pago en efectivo con banco falla.
    expect(() =>
      postMovement(
        b,
        makeMovement({
          id: 'cash-bad',
          method: 'cash',
          bank: 'BBVA',
          amount: 1_000,
        }),
      ),
    ).toThrow()

    // Cobro en efectivo crea la cartera de efectivo automáticamente.
    const cashIn = postMovement(
      b,
      makeMovement({
        id: 'cash-1',
        kind: 'income',
        method: 'cash',
        bank: undefined,
        amount: 5_000,
        concept: 'Venta mano',
      }),
    )
    const cashWallet = b.wallets.find((w) => w.kind === 'cash')!
    expect(cashWallet).toBeDefined()
    expect(cashIn.walletId).toBe(cashWallet.id)
    expect(cashIn.bank).toBeUndefined()
    expect(cashWallet.balance).toBe(5_000)

    // Retirada exige saldo suficiente.
    expect(() =>
      withdraw(b, 'main', 200_000, '2026-06-11', 'BBVA'),
    ).toThrow()

    // Retirada válida crea dos apuntes internos vinculados excluidos de external().
    withdraw(b, 'main', 20_000, '2026-06-11', 'bbva')
    expect(b.wallets[0].balance).toBe(80_000)
    expect(cashWallet.balance).toBe(25_000)

    const pair = b.movements.filter((m) => m.internal === 'withdrawal')
    expect(pair).toHaveLength(2)
    expect(pair[0].pairId).toBe(pair[1].id)
    expect(pair[1].pairId).toBe(pair[0].id)
    expect(pair[0].bank).toBe('BBVA')
    expect(pair[1].bank).toBeUndefined()
    expect(external(b, pair[0])).toBe(0)
    expect(external(b, pair[1])).toBe(0)
  })
})

describe('reassignExpense, convertMovement y removeMovement (req. 35-38, 49-50)', () => {
  it('reasigna gasto externo y bloquea si la cartera anterior está inactiva (req. 35)', () => {
    const b = makeBook()
    postMovement(
      b,
      makeMovement({ id: 'e1', amount: 15_000, walletId: 'main' }),
    )
    expect(b.wallets[0].balance).toBe(85_000)

    reassignExpense(b, 'e1', 'savings')
    expect(b.wallets[0].balance).toBe(100_000)
    expect(b.wallets[1].balance).toBe(35_000)
    expect(b.movements[0].walletId).toBe('savings')

    // Si la cartera actual queda inactiva, impide reasignar para no perder saldo.
    b.wallets[1].active = false
    expect(() => reassignExpense(b, 'e1', 'main')).toThrow()
  })

  it('convierte ingreso en gasto y gasto en ingreso (automático y explícito), limpiando categorías y compensaciones (req. 36-38)', () => {
    const b = makeBook()
    lend(b, 'main', 'savings', 12_000, 3) // cuota 4_000
    // Saldos tras préstamo: main 88_000, savings 62_000, savings.debt = 12_000 (cuota 4_000).

    postMovement(
      b,
      makeMovement({
        id: 'inc1',
        kind: 'income',
        amount: 50_000,
        date: '2026-06-01',
        concept: 'Nómina',
        categoryId: 'cat-salary',
        confirmed: true,
      }),
    )
    // En nómina: savings fija 20_000 -> 4_000 amortiza deuda a main, 16_000 a savings; main recibe 30_000 remanente.
    // main = 88_000 + 4_000 + 30_000 = 122_000; savings = 62_000 + 16_000 = 78_000; debt = 8_000.
    expect(b.wallets[0].balance).toBe(122_000)
    expect(b.wallets[1].balance).toBe(78_000)
    expect(b.wallets[1].debt?.amount).toBe(8_000)

    // Vinculamos una compensación al ingreso.
    postMovement(
      b,
      makeMovement({ id: 'exp-other', amount: 5_000, walletId: 'main' }),
    )
    b.compensations.push({
      id: 'comp-1',
      incomeId: 'inc1',
      expenseId: 'exp-other',
      amount: 5_000,
    })

    // Convertimos inc1 en gasto cargado a main.
    const converted = convertMovement(b, 'inc1', 'main')
    expect(converted.kind).toBe('expense')
    expect(converted.walletId).toBe('main')
    expect(converted.distribution).toBeUndefined()
    expect(converted.categoryId).toBeUndefined() // cat-salary incompatible con gasto
    expect(converted.confirmed).toBeUndefined()
    expect(b.compensations).toHaveLength(0) // compensación retirada
    // Deuda restaurada a 12_000; savings vuelve a 62_000; main = 88_000 - 5_000 (exp-other) - 50_000 = 33_000.
    expect(b.wallets[1].debt).toEqual({
      lenderId: 'main',
      amount: 12_000,
      installment: 4_000,
    })
    expect(b.wallets[1].balance).toBe(62_000)
    expect(b.wallets[0].balance).toBe(33_000)

    // Anticipamos en clon conversión de gasto a ingreso automático (req. 37).
    const previewBook = structuredClone(b)
    const preview = convertMovement(previewBook, 'inc1')
    expect(preview.kind).toBe('income')
    expect(preview.distribution?.repayments).toEqual([
      {
        borrowerId: 'savings',
        lenderId: 'main',
        amount: 4_000,
        installment: 4_000,
      },
    ])
    // El libro original no cambió durante la anticipación.
    expect(b.movements.find((m) => m.id === 'inc1')?.kind).toBe('expense')

    // Convertimos ahora con reparto explícito (req. 38) ignorando deudas y topes.
    b.wallets[1].goal = 65_000
    b.wallets[1].cap = true
    const backToIncome = convertMovement(b, 'inc1', undefined, [
      { walletId: 'savings', type: 'fixed', value: 10_000 },
      { walletId: 'savings', type: 'fixed', value: 5_000 },
      { walletId: 'main', type: 'remainder', value: 0 },
    ])
    expect(backToIncome.kind).toBe('income')
    expect(backToIncome.distribution?.repayments).toEqual([])
    expect(b.wallets[1].debt?.amount).toBe(12_000) // sin tocar deuda
    expect(b.wallets[1].balance).toBe(77_000) // supera tope de 65_000 porque es explícito
    expect(b.wallets[0].balance).toBe(33_000 + 50_000 + 35_000) // +50_000 devuelto +35_000 remanente
  })

  it('conserva categoría compatible kind=both al convertir', () => {
    const b = makeBook()
    postMovement(
      b,
      makeMovement({
        id: 'e-both',
        amount: 3_000,
        categoryId: 'cat-both',
        confirmed: true,
      }),
    )
    const conv = convertMovement(b, 'e-both', 'main')
    expect(conv.categoryId).toBe('cat-both')
    expect(conv.confirmed).toBe(true)
  })

  it('elimina movimientos revirtiendo reparto, cuotas amortizadas, extras, compensaciones y retiradas vinculadas (req. 49-50)', () => {
    const b = makeBook()
    b.wallets[1].extra = { amount: 5_000, months: [6] }
    lend(b, 'main', 'savings', 10_000, 1) // cuota 10_000 -> se liquidará entera en la nómina

    const sal = postMovement(
      b,
      makeMovement({
        id: 'sal-full',
        kind: 'income',
        amount: 60_000,
        date: '2026-06-05',
        concept: 'Nómina junio',
      }),
    )
    expect(b.wallets[1].debt).toBeUndefined()
    expect(sal.distribution?.extras).toEqual(['savings'])

    const exp = postMovement(
      b,
      makeMovement({ id: 'e-comp', amount: 10_000, walletId: 'main' }),
    )
    b.compensations.push({
      id: 'c1',
      incomeId: 'sal-full',
      expenseId: 'e-comp',
      amount: 4_000,
    })
    expect(net(b, exp)).toBe(6_000)

    // Eliminamos la nómina: restaura deuda liquidada (con su cuota), saldos, compensación y extra del mes.
    removeMovement(b, 'sal-full')
    expect(b.wallets[1].debt).toEqual({
      lenderId: 'main',
      amount: 10_000,
      installment: 10_000,
    })
    expect(b.wallets[1].balance).toBe(60_000) // 50_000 + 10_000 del préstamo
    expect(b.wallets[0].balance).toBe(80_000) // 100_000 - 10_000 préstamo - 10_000 gasto
    expect(net(b, exp)).toBe(10_000)
    // El extra de junio vuelve a estar disponible.
    expect(distribute(b, 60_000, '2026-06-20', true).extras).toEqual([
      'savings',
    ])

    // Retirada interna: eliminar cualquiera de los dos apuntes revierte ambos.
    withdraw(b, 'main', 15_000, '2026-06-12', 'BBVA')
    const cashEntry = b.movements.find(
      (m) => m.internal === 'withdrawal' && m.method === 'cash',
    )!
    removeMovement(b, cashEntry.id)
    expect(
      b.movements.filter((m) => m.internal === 'withdrawal'),
    ).toHaveLength(0)
    expect(b.wallets[0].balance).toBe(80_000)
    expect(b.wallets.find((w) => w.kind === 'cash')!.balance).toBe(0)

    // Si falta el apunte vinculado o la cartera está inactiva, impide revertir la retirada.
    withdraw(b, 'main', 10_000, '2026-06-13', 'BBVA')
    const [outM, inM] = b.movements.filter((m) => m.internal === 'withdrawal')
    b.movements = b.movements.filter((m) => m.id !== inM.id)
    expect(() => removeMovement(b, outM.id)).toThrow()
  })
})

describe('transfer, lend, topUp y reverseDebt (req. 58-62)', () => {
  it('traspasa entre carteras, desvía exceso a remanente/principal, conserva sobrante en origen e impide retorno total (req. 58)', () => {
    const b = makeBook({
      wallets: [
        makeWallet({ id: 'src', balance: 50_000, priority: 1 }),
        makeWallet({
          id: 'dst',
          balance: 80_000,
          goal: 100_000,
          cap: true, // caben 20_000
          priority: 2,
        }),
        makeWallet({
          id: 'rem',
          remainder: true,
          balance: 10_000,
          priority: 3,
        }),
      ],
    })

    const res = transfer(b, 'src', 'dst', 35_000)
    expect(res).toEqual({ excess: 15_000, remainderId: 'rem' })
    expect(b.wallets[0].balance).toBe(15_000)
    expect(b.wallets[1].balance).toBe(100_000)
    expect(b.wallets[2].balance).toBe(25_000)

    // Si destino ya está lleno y remanente es el propio origen -> todo volvería al origen -> error.
    expect(() => transfer(b, 'rem', 'dst', 5_000)).toThrow()

    // Si destino admite parcialmente y origen es el propio remanente, conserva exceso en origen.
    b.wallets[1].balance = 95_000 // caben 5_000
    const partial = transfer(b, 'rem', 'dst', 10_000)
    expect(partial).toEqual({ excess: 5_000 })
    expect(b.wallets[2].balance).toBe(20_000) // solo salieron 5_000
    expect(b.wallets[1].balance).toBe(100_000)
  })

  it('presta sin tope entre 1 y 36 meses, calcula cuota al céntimo y amortiza hasta liquidar (req. 59)', () => {
    const b = makeBook()
    b.wallets[1].goal = 55_000
    b.wallets[1].cap = true

    // Validaciones: plazo fuera de rango, efectivo, saldo insuficiente.
    expect(() => lend(b, 'main', 'savings', 10_000, 0)).toThrow()
    expect(() => lend(b, 'main', 'savings', 10_000, 37)).toThrow()
    expect(() => lend(b, 'main', 'savings', 500_000, 3)).toThrow()

    // Préstamo de 10_000 en 3 meses -> cuota Math.ceil(10_000 / 3) = 3_334; ignora tope de savings.
    lend(b, 'main', 'savings', 10_000, 3)
    expect(b.wallets[0].balance).toBe(90_000)
    expect(b.wallets[1].balance).toBe(60_000)
    expect(b.wallets[1].debt).toEqual({
      lenderId: 'main',
      amount: 10_000,
      installment: 3_334,
    })

    // Impide segundo préstamo a destinataria con deuda pendiente.
    expect(() => lend(b, 'main', 'savings', 1_000, 2)).toThrow()

    // Tres nóminas liquidan la deuda exacta (3_334 + 3_334 + 3_332 = 10_000).
    postMovement(
      b,
      makeMovement({
        id: 's1',
        kind: 'income',
        amount: 50_000,
        date: '2026-07-01',
        concept: 'Nómina julio',
      }),
    )
    expect(b.wallets[1].debt?.amount).toBe(6_666)
    postMovement(
      b,
      makeMovement({
        id: 's2',
        kind: 'income',
        amount: 50_000,
        date: '2026-08-01',
        concept: 'Nómina agosto',
      }),
    )
    expect(b.wallets[1].debt?.amount).toBe(3_332)
    postMovement(
      b,
      makeMovement({
        id: 's3',
        kind: 'income',
        amount: 50_000,
        date: '2026-09-01',
        concept: 'Nómina septiembre',
      }),
    )
    expect(b.wallets[1].debt).toBeUndefined()
  })

  it('cubre saldo mínimo con topUp, amplía deuda con misma prestamista conservando cuota y revierte con reverseDebt (req. 60-62)', () => {
    const b = makeBook({
      wallets: [
        makeWallet({
          id: 'main',
          main: true,
          remainder: true,
          balance: 100_000,
          priority: 1,
        }),
        makeWallet({
          id: 'backup',
          balance: 80_000,
          priority: 2,
        }),
        makeWallet({
          id: 'bills',
          balance: 10_000,
          minimum: { amount: 30_000 }, // sin prestamista -> recurre a remanente/principal
          priority: 3,
        }),
      ],
    })

    topUp(b, 'bills')
    expect(b.wallets[2].balance).toBe(30_000)
    expect(b.wallets[0].balance).toBe(80_000)
    expect(b.wallets[2].debt).toEqual({ lenderId: 'main', amount: 20_000 })
    expect(debtInfo(b, 'bills')).toMatchObject({
      lenderId: 'main',
      amount: 20_000,
      mode: 'contributions',
      canReverse: true,
    })

    // Ya alcanza el mínimo -> falla.
    expect(() => topUp(b, 'bills')).toThrow()

    // Si cambia prestamista del mínimo a backup mientras debe a main -> falla.
    b.wallets[2].balance = 25_000
    b.wallets[2].minimum = { amount: 30_000, lenderId: 'backup' }
    expect(() => topUp(b, 'bills')).toThrow()

    // Con la misma prestamista amplía la deuda y conserva la cuota si la tenía.
    b.wallets[2].minimum = { amount: 30_000, lenderId: 'main' }
    b.wallets[2].debt!.installment = 5_000
    topUp(b, 'bills')
    expect(b.wallets[2].balance).toBe(30_000)
    expect(b.wallets[2].debt).toEqual({
      lenderId: 'main',
      amount: 25_000,
      installment: 5_000,
    })

    // reverseDebt revierte todo el saldo pendiente entre ambas carteras.
    b.wallets[2].balance = 10_000 // incluso si gastó parte
    reverseDebt(b, 'bills')
    expect(b.wallets[2].debt).toBeUndefined()
    expect(b.wallets[2].balance).toBe(-15_000)
    expect(b.wallets[0].balance).toBe(100_000)
  })
})

describe('retireWallet y restoreWallet (req. 63-66)', () => {
  it('impide eliminar única cartera, suscripciones o prestamista con deuda activa (req. 63)', () => {
    const b = makeBook({
      wallets: [
        makeWallet({ id: 'main', main: true, balance: 50_000 }),
        makeWallet({
          id: 'subs',
          kind: 'subscriptions',
          rule: { type: 'fixed', value: 2_000 },
        }),
      ],
    })

    // Suscripciones y única bancaria no se pueden eliminar.
    expect(() => retireWallet(b, 'subs')).toThrow()
    expect(() => retireWallet(b, 'main')).toThrow()

    // Añadimos segunda bancaria y un préstamo desde main -> no se puede retirar main.
    b.wallets.push(makeWallet({ id: 'extra', balance: 10_000 }))
    lend(b, 'main', 'extra', 5_000, 2)
    expect(() => retireWallet(b, 'main')).toThrow()
  })

  it('redistribuye fondos automáticamente y manualmente, traslada o cancela deuda, limpia referencias y permite restaurar (req. 64-66)', () => {
    const b = makeBook({
      wallets: [
        makeWallet({
          id: 'main',
          name: 'Principal',
          main: true,
          remainder: true,
          balance: 100_000,
          priority: 1,
        }),
        makeWallet({
          id: 'w2',
          name: 'Ocio',
          balance: 30_000,
          rule: { type: 'percent', value: 4000 },
          priority: 2,
        }),
        makeWallet({
          id: 'w3',
          name: 'Reserva',
          balance: 20_000,
          rule: { type: 'percent', value: 3000 },
          minimum: { amount: 10_000, lenderId: 'w2' },
          priority: 3,
        }),
      ],
      categories: [
        {
          id: 'c1',
          name: 'Ocio',
          kind: 'expense',
          color: '#000',
          icon: 'star',
          walletId: 'w2',
        } as Category,
      ],
      subscriptions: [
        {
          id: 'sub1',
          name: 'Streaming',
          amount: 1_500,
          start: '2026-01-01',
          interval: 1,
          categoryId: 'c1',
          walletId: 'w2',
          active: true,
        },
      ],
    })
    b.settings.reference = 'w2'

    // w2 tiene deuda con main y un movimiento histórico.
    lend(b, 'main', 'w2', 12_000, 3)
    postMovement(
      b,
      makeMovement({ id: 'hist-1', amount: 2_000, walletId: 'w2' }),
    )
    // w2.balance = 30_000 + 12_000 - 2_000 = 40_000; main = 88_000; w3 = 20_000; total = 148_000.

    const impactCancel = retireImpact(b, 'w2', 'main')
    expect(impactCancel.debtCancelledLoss).toBe(12_000)
    expect(impactCancel.affectedCategoryIds).toEqual(['c1'])
    expect(impactCancel.affectedSubscriptionIds).toEqual(['sub1'])
    expect(impactCancel.affectedMinimumWalletIds).toEqual(['w3'])
    expect(impactCancel.isReferenceWallet).toBe(true)

    // Sin indicar assumeDebtId falla.
    expect(() => retireWallet(b, 'w2')).toThrow()
    // Manual sin cuadrar el saldo falla.
    expect(() =>
      retireWallet(b, 'w2', [{ walletId: 'main', amount: 39_999 }], 'w3'),
    ).toThrow()

    // Retiramos w2 repartiendo manualmente y trasladando su deuda a w3.
    retireWallet(
      b,
      'w2',
      [
        { walletId: 'main', amount: 25_000 },
        { walletId: 'w3', amount: 15_000 },
      ],
      'w3',
    )

    expect(totalBalance(b)).toBe(148_000)
    expect(b.wallets.find((w) => w.id === 'w2')!.active).toBe(false)
    expect(b.wallets.find((w) => w.id === 'w2')!.balance).toBe(0)
    expect(b.wallets.find((w) => w.id === 'w2')!.debt).toBeUndefined()
    expect(b.wallets.find((w) => w.id === 'w3')!.debt).toEqual({
      lenderId: 'main',
      amount: 12_000,
      installment: 4_000,
    })
    // Historial intacto y referencias limpias.
    expect(b.movements.find((m) => m.id === 'hist-1')?.walletId).toBe('w2')
    expect(b.categories[0].walletId).toBeUndefined()
    expect(b.subscriptions[0].walletId).toBeUndefined()
    expect(b.wallets.find((w) => w.id === 'w3')!.minimum?.lenderId).toBeUndefined()
    expect(b.settings.reference).toBeUndefined()

    // Consultar inactivas y restaurar (req. 66).
    expect(inactiveWallets(b).map((w) => w.id)).toEqual(['w2'])

    // Si las activas ya suman 70 % + 40 % de w2 > 100 %, impide restaurar.
    b.wallets.find((w) => w.id === 'main')!.rule = {
      type: 'percent',
      value: 4000,
    }
    expect(() => restoreWallet(b, 'w2')).toThrow()

    // Reducimos main a 0 % y restauramos w2.
    b.wallets.find((w) => w.id === 'main')!.rule = { type: 'none', value: 0 }
    restoreWallet(b, 'w2')
    expect(b.wallets.find((w) => w.id === 'w2')!.active).toBe(true)
    expect(inactiveWallets(b)).toEqual([])

    // Ahora retiramos w3 eligiendo a la prestamista original (main) -> cancela la deuda y redistribuye automáticamente.
    const totalBefore = totalBalance(b)
    retireWallet(b, 'w3', undefined, 'main')
    expect(totalBalance(b)).toBe(totalBefore)
    expect(b.wallets.find((w) => w.id === 'w3')!.active).toBe(false)
    expect(b.wallets.find((w) => w.id === 'w3')!.debt).toBeUndefined()
    expect(b.wallets.find((w) => w.id === 'main')!.debt).toBeUndefined()
  })
})
