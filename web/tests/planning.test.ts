import {describe, expect, it, vi} from 'vitest'
import type {Book, Category, Compensation, Distribution, Movement, Subscription, Wallet} from '../src/domain/model'
import {
  annual,
  applyPriceUpdate,
  calendarMonth,
  deleteSubscription,
  detectServices,
  dismissService,
  forecastWallets,
  ignorePriceAlert,
  monthly,
  nextDue,
  ownCost,
  payday,
  period,
  priceAlerts,
  projection,
  salaryDates,
  saveSubscription,
  schedule,
  scheduleCancel,
  setHorizon,
  setPeriodSetting,
  sharedRecovery,
  subscriptionsSummary,
  syncSubscriptions,
  undoCancel,
  upcomingCharges,
  type Scenario,
} from '../src/domain/planning'

function makeWallet(overrides: Partial<Wallet> = {}): Wallet {
  return {
    id: 'w-main',
    name: 'Principal',
    kind: 'bank',
    active: true,
    balance: 100000,
    color: '#2563eb',
    icon: 'wallet',
    main: true,
    remainder: true,
    rule: {type: 'none', value: 0},
    priority: 1,
    ...overrides,
  }
}

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: 'cat-subs',
    name: 'Suscripciones',
    kind: 'expense',
    color: '#6366f1',
    icon: 'repeat',
    ...overrides,
  }
}

function makeSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1',
    name: 'Streaming',
    amount: 1200,
    start: '2026-01-15',
    interval: 1,
    categoryId: 'cat-subs',
    active: true,
    ...overrides,
  }
}

function makeMovement(overrides: Partial<Movement> = {}): Movement {
  const date = overrides.date ?? '2026-03-01'
  return {
    id: 'mov-1',
    kind: 'expense',
    amount: 1000,
    date,
    createdAt: `${date}T10:00:00.000Z`,
    concept: 'Compra',
    method: 'bank',
    source: 'manual',
    walletId: 'w-main',
    ...overrides,
  }
}

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    wallets: [makeWallet()],
    categories: [
      makeCategory(),
      makeCategory({id: 'cat-ocio', name: 'Ocio', kind: 'expense'}),
      makeCategory({id: 'cat-sal', name: 'Nómina', kind: 'income'}),
    ],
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

describe('suscripciones: gestión, costes, bajas y reserva automática (Req 77-84)', () => {
  it('calcula costes propios, recuperación compartida y equivalentes mensual y anual', () => {
    const monthlyShared = makeSub({amount: 1600, own: 400, interval: 1})
    expect(ownCost(monthlyShared)).toBe(400)
    expect(sharedRecovery(monthlyShared)).toBe(1200)
    expect(monthly(monthlyShared)).toBe(1600)
    expect(monthly(monthlyShared, true)).toBe(400)
    expect(annual(monthlyShared)).toBe(19200)
    expect(annual(monthlyShared, true)).toBe(4800)

    const quarterly = makeSub({amount: 1000, interval: 3})
    expect(monthly(quarterly)).toBe(333)
    expect(annual(quarterly)).toBe(4000)

    const semiannual = makeSub({amount: 6000, own: 3000, interval: 6})
    expect(monthly(semiannual)).toBe(1000)
    expect(monthly(semiannual, true)).toBe(500)
    expect(annual(semiannual)).toBe(12000)
    expect(annual(semiannual, true)).toBe(6000)

    const yearly = makeSub({amount: 12000, own: 0, interval: 12})
    expect(ownCost(yearly)).toBe(0)
    expect(sharedRecovery(yearly)).toBe(12000)
    expect(monthly(yearly)).toBe(1000)
    expect(monthly(yearly, true)).toBe(0)
    expect(annual(yearly)).toBe(12000)
    expect(annual(yearly, true)).toBe(0)
  })

  it('crea, edita, pausa, reactiva y elimina suscripciones validando reglas y sincronizando reserva', () => {
    const b = makeBook()
    const sub1 = makeSub({id: 's1', name: '  Música  ', amount: 1200, own: 600})
    saveSubscription(b, sub1)

    expect(b.subscriptions).toHaveLength(1)
    expect(b.subscriptions[0].name).toBe('Música')

    const subsWallet = b.wallets.find(w => w.kind === 'subscriptions')
    expect(subsWallet).toBeDefined()
    expect(subsWallet?.rule).toEqual({type: 'fixed', value: 600})

    // Editar existente y asignar otra suscripción a cartera bancaria (no suma a la reserva)
    saveSubscription(b, {...sub1, amount: 1500, own: 750})
    saveSubscription(b, makeSub({id: 's2', name: 'Gimnasio', amount: 4000, walletId: 'w-main'}))
    expect(b.subscriptions).toHaveLength(2)
    expect(subsWallet?.rule).toEqual({type: 'fixed', value: 750})

    // Asignar explícitamente a la cartera de suscripciones sí suma a la reserva
    saveSubscription(b, makeSub({id: 's3', name: 'Nube', amount: 3000, interval: 12, walletId: subsWallet?.id}))
    expect(subsWallet?.rule).toEqual({type: 'fixed', value: 1000})

    // Pausar s1 reduce la reserva
    saveSubscription(b, {...b.subscriptions[0], active: false})
    expect(subsWallet?.rule).toEqual({type: 'fixed', value: 250})

    // Eliminar s3 deja reserva en 0 pero conserva la cartera especial
    deleteSubscription(b, 's3')
    expect(b.wallets.find(w => w.kind === 'subscriptions')?.rule).toEqual({type: 'fixed', value: 0})
  })

  it('rechaza suscripciones con datos inválidos', () => {
    const b = makeBook({
      wallets: [
        makeWallet(),
        makeWallet({id: 'w-int', name: 'Interna', kind: 'internal'}),
        makeWallet({id: 'w-off', name: 'Inactiva', active: false}),
      ],
    })

    expect(() => saveSubscription(b, makeSub({name: '   '}))).toThrow(/nombre/i)
    expect(() => saveSubscription(b, makeSub({amount: 0}))).toThrow(/importe/i)
    expect(() => saveSubscription(b, makeSub({amount: -100}))).toThrow(/importe/i)
    expect(() => saveSubscription(b, makeSub({amount: 10.5}))).toThrow(/importe/i)
    expect(() => saveSubscription(b, makeSub({amount: 1000, own: -1}))).toThrow(/parte propia/i)
    expect(() => saveSubscription(b, makeSub({amount: 1000, own: 1001}))).toThrow(/parte propia/i)
    expect(() => saveSubscription(b, makeSub({start: '2026-02-30'}))).toThrow(/fecha/i)
    expect(() => saveSubscription(b, makeSub({interval: 2 as Subscription['interval']}))).toThrow(/frecuencia/i)
    expect(() => saveSubscription(b, makeSub({categoryId: 'cat-sal'}))).toThrow(/gastos/i)
    expect(() => saveSubscription(b, makeSub({walletId: 'no-existe'}))).toThrow(/no existe/i)
    expect(() => saveSubscription(b, makeSub({walletId: 'w-int'}))).toThrow(/interna/i)
    expect(() => saveSubscription(b, makeSub({walletId: 'w-off'}))).toThrow(/activa/i)
  })

  it('programa la baja para el próximo cobro, permite deshacerla y retira al cumplirse la fecha', () => {
    const b = makeBook()
    saveSubscription(b, makeSub({id: 's1', start: '2026-01-15', amount: 1000}))

    const cancelDate = scheduleCancel(b, 's1', '2026-03-05')
    expect(cancelDate).toBe('2026-03-15')
    expect(b.subscriptions[0].cancelOn).toBe('2026-03-15')
    expect(nextDue(b.subscriptions[0], '2026-03-05')).toBeUndefined()

    // Deshacer antes del vencimiento restaura el cobro
    undoCancel(b, 's1')
    expect(b.subscriptions[0].cancelOn).toBeUndefined()
    expect(nextDue(b.subscriptions[0], '2026-03-05')).toBe('2026-03-15')

    // Volver a programar y comprobar syncSubscriptions antes y en la fecha
    scheduleCancel(b, 's1', '2026-03-05')
    syncSubscriptions(b, '2026-03-14')
    expect(b.subscriptions).toHaveLength(1)

    syncSubscriptions(b, '2026-03-15')
    expect(b.subscriptions).toHaveLength(0)
    expect(b.wallets.find(w => w.kind === 'subscriptions')?.rule).toEqual({type: 'fixed', value: 0})
  })

  it('syncSubscriptions crea la cartera especial si falta y reactiva si estaba inactiva', () => {
    const b = makeBook({
      subscriptions: [makeSub({id: 's1', amount: 1800, own: 900, active: true})],
    })
    expect(b.wallets.some(w => w.kind === 'subscriptions')).toBe(false)

    syncSubscriptions(b, '2026-03-01')
    const created = b.wallets.find(w => w.kind === 'subscriptions')
    expect(created).toBeDefined()
    expect(created?.active).toBe(true)
    expect(created?.rule).toEqual({type: 'fixed', value: 900})

    if (created) created.active = false
    syncSubscriptions(b, '2026-03-02')
    expect(created?.active).toBe(true)
  })

  it('genera resumen filtrado por categoría, orden anual, pesos y porcentaje de ingreso habitual', () => {
    const subsWallet = makeWallet({id: 'w-subs', name: 'Suscripciones', kind: 'subscriptions', balance: 4500})
    const b = makeBook({
      wallets: [makeWallet(), subsWallet],
      subscriptions: [
        makeSub({id: 's1', name: 'Pequeña', amount: 500, categoryId: 'cat-subs'}),
        makeSub({id: 's2', name: 'Grande', amount: 2400, own: 1200, categoryId: 'cat-subs'}),
        makeSub({id: 's3', name: 'Pausada', amount: 5000, active: false, categoryId: 'cat-subs'}),
        makeSub({id: 's4', name: 'OtraCat', amount: 1000, categoryId: 'cat-ocio'}),
      ],
      movements: [
        makeMovement({id: 'sal1', kind: 'income', amount: 200000, date: '2026-02-28', concept: 'Nómina Feb'}),
        makeMovement({id: 'sal2', kind: 'income', amount: 200000, date: '2026-03-28', concept: 'Nómina Mar'}),
      ],
    })

    const all = subscriptionsSummary(b, {now: '2026-03-30'})
    expect(all.activeCount).toBe(3)
    expect(all.inactiveCount).toBe(1)
    expect(all.items.map(i => i.sub.id)).toEqual(['s2', 's4', 's1'])
    expect(all.totalMonthly).toBe(3900)
    expect(all.ownMonthly).toBe(2700)
    expect(all.sharedSavingsMonthly).toBe(1200)
    expect(all.sharedSavingsAnnual).toBe(14400)
    expect(all.items[0].weight).toBeCloseTo(28800 / 46800, 6)
    expect(all.usualMonthlyIncome).toBe(200000)
    expect(all.incomeShare).toBeCloseTo(3900 / 200000, 6)
    expect(all.ownIncomeShare).toBeCloseTo(2700 / 200000, 6)
    expect(all.monthlyReserve).toBe(2700)
    expect(all.accumulated).toBe(4500)

    const onlyCat = subscriptionsSummary(b, {categoryId: 'cat-subs', now: '2026-03-30'})
    expect(onlyCat.activeCount).toBe(2)
    expect(onlyCat.inactiveCount).toBe(1)
    expect(onlyCat.items.map(i => i.sub.id)).toEqual(['s2', 's1'])
  })
})

describe('nextDue, schedule y upcomingCharges (Req 80-81, 89)', () => {
  it('ajusta el día al final del mes cuando no existe y recupera el día original después', () => {
    const monthly31 = makeSub({start: '2026-01-31', interval: 1})
    expect(nextDue(monthly31, '2026-01-31')).toBe('2026-01-31')
    expect(nextDue(monthly31, '2026-02-01')).toBe('2026-02-28')
    expect(nextDue(monthly31, '2026-02-28')).toBe('2026-02-28')
    expect(nextDue(monthly31, '2026-03-01')).toBe('2026-03-31')
    expect(nextDue(monthly31, '2026-04-01')).toBe('2026-04-30')

    const quarterly31 = makeSub({start: '2026-01-31', interval: 3})
    expect(nextDue(quarterly31, '2026-02-01')).toBe('2026-04-30')
    expect(nextDue(quarterly31, '2026-05-01')).toBe('2026-07-31')

    const leapAnnual = makeSub({start: '2024-02-29', interval: 12})
    expect(nextDue(leapAnnual, '2024-03-01')).toBe('2025-02-28')
    expect(nextDue(leapAnnual, '2027-03-01')).toBe('2028-02-29')
  })

  it('respeta fechas de inicio futuras, inactividad y baja programada', () => {
    const future = makeSub({start: '2026-06-10', interval: 1})
    expect(nextDue(future, '2026-03-01')).toBe('2026-06-10')

    const paused = makeSub({start: '2026-01-10', active: false})
    expect(nextDue(paused, '2026-03-01')).toBeUndefined()

    const cancelling = makeSub({start: '2026-01-10', cancelOn: '2026-04-10'})
    expect(nextDue(cancelling, '2026-03-01')).toBe('2026-03-10')
    expect(nextDue(cancelling, '2026-03-11')).toBeUndefined()
  })

  it('schedule usa coste íntegro, rango inclusivo y no repite un cobro ya registrado ese día', () => {
    const s1 = makeSub({id: 's1', name: 'Compartida', amount: 2000, own: 500, start: '2026-01-15', interval: 1})
    const s2 = makeSub({id: 's2', name: 'Trimestral', amount: 4500, start: '2026-01-20', interval: 3})
    const b = makeBook({
      subscriptions: [s1, s2],
      movements: [
        makeMovement({
          id: 'm-paid',
          kind: 'expense',
          amount: 2000,
          date: '2026-03-15',
          subscriptionId: 's1',
        }),
      ],
    })

    const list = schedule(b, '2026-03-15', '2026-04-20')
    expect(list).toEqual([
      {sub: s1, date: '2026-04-15', amount: 2000},
      {sub: s2, date: '2026-04-20', amount: 4500},
    ])

    expect(schedule(b, '2026-04-20', '2026-03-15')).toEqual([])

    const upcoming = upcomingCharges(b, '2026-03-15', '2026-04-20')
    expect(upcoming.monthPending).toBe(0)
    expect(upcoming.items.map(i => ({id: i.sub.id, days: i.days}))).toEqual([
      {id: 's1', days: 31},
      {id: 's2', days: 36},
    ])
  })
})

describe('detección de servicios y alertas de subida de precio (Req 85-88)', () => {
  it('detecta servicios recurrentes de >=3 meses consecutivos en últimos 45 días y aplica tolerancias', () => {
    const b = makeBook({
      movements: [
        // Servicio válido cruzando cambio de año (tolerancia 1 € en importe pequeño 5 €)
        makeMovement({id: 'a1', date: '2025-12-10', amount: 500, concept: 'Música Pro'}),
        makeMovement({id: 'a2', date: '2026-01-10', amount: 600, concept: 'musica  pro'}),
        makeMovement({id: 'a3', date: '2026-02-10', amount: 500, concept: 'MÚSICA PRO'}),

        // Servicio válido con tolerancia 15 % sobre 20 € (= 3 €)
        makeMovement({id: 'b1', date: '2026-01-05', amount: 2000, merchant: 'Fibra Hogar', concept: 'Recibo'}),
        makeMovement({id: 'b2', date: '2026-02-05', amount: 2300, merchant: 'Fibra Hogar', concept: 'Recibo'}),
        makeMovement({id: 'b3', date: '2026-03-05', amount: 2000, merchant: 'Fibra Hogar', concept: 'Recibo'}),

        // Desviación > 15 % (2301 vs mediana 2000) -> NO detectado
        makeMovement({id: 'c1', date: '2026-01-05', amount: 2000, concept: 'Excesivo'}),
        makeMovement({id: 'c2', date: '2026-02-05', amount: 2301, concept: 'Excesivo'}),
        makeMovement({id: 'c3', date: '2026-03-05', amount: 2000, concept: 'Excesivo'}),

        // Dos cargos en el mismo mes -> NO detectado
        makeMovement({id: 'd1', date: '2026-01-05', amount: 1000, concept: 'Café'}),
        makeMovement({id: 'd2', date: '2026-02-05', amount: 1000, concept: 'Café'}),
        makeMovement({id: 'd3', date: '2026-02-18', amount: 1000, concept: 'Café'}),
        makeMovement({id: 'd4', date: '2026-03-05', amount: 1000, concept: 'Café'}),

        // Último cargo hace 46 días respecto a 2026-03-27 (2026-02-09) -> NO detectado
        makeMovement({id: 'e1', date: '2025-12-09', amount: 900, concept: 'Antiguo'}),
        makeMovement({id: 'e2', date: '2026-01-09', amount: 900, concept: 'Antiguo'}),
        makeMovement({id: 'e3', date: '2026-02-09', amount: 900, concept: 'Antiguo'}),

        // Gasto en efectivo -> excluido
        makeMovement({id: 'f1', date: '2026-01-05', amount: 1500, concept: 'Efectivo', method: 'cash'}),
        makeMovement({id: 'f2', date: '2026-02-05', amount: 1500, concept: 'Efectivo', method: 'cash'}),
        makeMovement({id: 'f3', date: '2026-03-05', amount: 1500, concept: 'Efectivo', method: 'cash'}),

        // Ya vinculado -> excluido
        makeMovement({id: 'g1', date: '2026-01-05', amount: 1200, concept: 'Vinculada', subscriptionId: 's1'}),
        makeMovement({id: 'g2', date: '2026-02-05', amount: 1200, concept: 'Vinculada', subscriptionId: 's1'}),
        makeMovement({id: 'g3', date: '2026-03-05', amount: 1200, concept: 'Vinculada', subscriptionId: 's1'}),
      ],
    })

    // 2026-03-27: 2026-02-10 está a exactamente 45 días -> entra; 2026-02-09 está a 46 días -> fuera
    const found = detectServices(b, '2026-03-27')
    expect(found.map(x => x.key)).toEqual(['fibra hogar', 'musica pro'])
    expect(found[0]).toMatchObject({
      key: 'fibra hogar',
      name: 'Fibra Hogar',
      amount: 2000,
      months: ['2026-01', '2026-02', '2026-03'],
    })
    expect(found[1]).toMatchObject({
      key: 'musica pro',
      amount: 500,
      months: ['2025-12', '2026-01', '2026-02'],
    })

    // Descartar ignorando mayúsculas y tildes
    dismissService(b, 'MÚSICA PRO')
    expect(detectServices(b, '2026-03-27').map(x => x.key)).toEqual(['fibra hogar'])
  })

  it('alerta subidas solo por encima de 0,50 € y 2 %, ignora por ID y permite nuevos avisos', () => {
    const sSmall = makeSub({id: 's-small', name: 'Baja', amount: 1000, interval: 1})
    const sBig = makeSub({id: 's-big', name: 'Alta', amount: 5000, own: 2500, interval: 1})
    const sQuart = makeSub({id: 's-q', name: 'Trimestral', amount: 3000, interval: 3})
    const b = makeBook({
      subscriptions: [sSmall, sBig, sQuart],
      movements: [
        // Exactamente +0,50 € -> NO alerta
        makeMovement({id: 'm1', date: '2026-03-01', amount: 1050, subscriptionId: 's-small'}),
        // Exactamente +2 % (+1,00 € sobre 50 €) -> NO alerta
        makeMovement({id: 'm2', date: '2026-03-01', amount: 5100, subscriptionId: 's-big'}),
        // Trimestral +3,00 € (>0,50 € y >2 %) -> SÍ alerta (+1 €/mes, +12 €/año)
        makeMovement({id: 'm3', date: '2026-03-05', amount: 3300, subscriptionId: 's-q'}),
      ],
    })

    let alerts = priceAlerts(b)
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({
      sub: sQuart,
      movement: b.movements[2],
      monthlyDelta: 100,
      annualDelta: 1200,
    })

    // Ignorar m3 elimina el aviso; un nuevo cargo posterior vuelve a alertar
    ignorePriceAlert(b, 'm3')
    expect(priceAlerts(b)).toHaveLength(0)

    b.movements.push(makeMovement({id: 'm4', date: '2026-06-05', amount: 3300, subscriptionId: 's-q'}))
    expect(priceAlerts(b).map(a => a.movement.id)).toEqual(['m4'])

    // Superar ambos umbrales en sBig (+1,01 € > 2 % y > 0,50 €) y actualizar cuota conservando own
    b.movements.push(makeMovement({id: 'm5', date: '2026-04-01', amount: 5101, subscriptionId: 's-big'}))
    const bigAlert = priceAlerts(b).find(a => a.sub.id === 's-big')
    expect(bigAlert?.monthlyDelta).toBe(101)
    expect(bigAlert?.annualDelta).toBe(1212)

    const updated = applyPriceUpdate(b, 's-big', 5101)
    expect(updated.reviewOwnCost).toBe(true)
    expect(updated.subscription.amount).toBe(5101)
    expect(updated.subscription.own).toBe(2500)
  })
})

describe('nóminas, calendario mensual y períodos financieros (Req 90-93, 111-112)', () => {
  it('estima día habitual de nómina con mediana de hasta 6 nóminas en 190 días y evita duplicar el mes', () => {
    const b = makeBook({
      movements: [
        // Más de 190 días antes de 2026-04-10 -> ignorada para la mediana
        makeMovement({id: 'old', kind: 'income', amount: 180000, date: '2025-09-01', concept: 'Nómina antigua'}),
        makeMovement({id: 's1', kind: 'income', amount: 200000, date: '2025-10-28', concept: 'Nómina oct'}),
        makeMovement({id: 's2', kind: 'income', amount: 200000, date: '2025-11-26', concept: 'Sueldo nov'}),
        makeMovement({id: 's3', kind: 'income', amount: 210000, date: '2025-12-27', categoryId: 'cat-sal', concept: 'Transferencia'}),
        makeMovement({id: 's4', kind: 'income', amount: 210000, date: '2026-01-29', concept: 'Salario ene'}),
        makeMovement({id: 's5', kind: 'income', amount: 210000, date: '2026-02-27', concept: 'Nomina feb'}),
        makeMovement({id: 's6', kind: 'income', amount: 220000, date: '2026-03-28', concept: 'Nómina mar'}),
      ],
    })

    // Días: [26, 27, 27, 28, 28, 29] -> mediana = 27.5 -> 28
    const beforePayday = payday(b, '2026-04-10')
    expect(beforePayday.last?.id).toBe('s6')
    expect(beforePayday.previous?.id).toBe('s5')
    expect(beforePayday.day).toBe(28)
    expect(beforePayday.next).toBe('2026-04-28')
    expect(beforePayday.days).toBe(18)

    // Si ya se recibió en marzo, el 2026-03-28 apunta a abril (no duplica marzo)
    const onPayday = payday(b, '2026-03-28')
    expect(onPayday.next).toBe('2026-04-28')
    expect(onPayday.days).toBe(31)

    // salaryDates solo devuelve fechas previstas >= now
    expect(salaryDates(b, '2026-03-01', '2026-06-30', '2026-04-10')).toEqual([
      '2026-04-28',
      '2026-05-28',
      '2026-06-28',
    ])

    // Libro vacío sin nóminas
    expect(payday(makeBook(), '2026-04-10')).toEqual({})
    expect(salaryDates(makeBook(), '2026-04-01', '2026-06-30', '2026-04-10')).toEqual([])
  })

  it('ajusta nóminas del día 31 en meses cortos', () => {
    const b = makeBook({
      movements: [
        makeMovement({id: 's1', kind: 'income', amount: 200000, date: '2025-12-31', concept: 'Nómina dic'}),
        makeMovement({id: 's2', kind: 'income', amount: 200000, date: '2026-01-31', concept: 'Nómina ene'}),
      ],
    })

    expect(payday(b, '2026-02-10')).toMatchObject({day: 31, next: '2026-02-28', days: 18})
    expect(salaryDates(b, '2026-02-01', '2026-04-30', '2026-02-10')).toEqual([
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ])
  })

  it('calcula calendario mensual con netos, gasto medio por día transcurrido, pico y previsiones', () => {
    const b = makeBook({
      subscriptions: [makeSub({id: 's1', name: 'TV', amount: 1500, start: '2026-01-20'})],
      movements: [
        makeMovement({id: 'sal-feb', kind: 'income', amount: 200000, date: '2026-02-28', concept: 'Nómina feb'}),
        makeMovement({id: 'e1', kind: 'expense', amount: 4000, date: '2026-03-02', concept: 'Cena'}),
        makeMovement({id: 'r1', kind: 'income', amount: 1500, date: '2026-03-03', concept: 'Bizum cena'}),
        makeMovement({id: 'e2', kind: 'expense', amount: 3000, date: '2026-03-05', concept: 'Supermercado'}),
        makeMovement({id: 'int', kind: 'expense', amount: 5000, date: '2026-03-06', internal: 'transfer'}),
      ],
      compensations: [{id: 'c1', incomeId: 'r1', expenseId: 'e1', amount: 1500}],
    })

    const cal = calendarMonth(b, '2026-03', '2026-03-10')
    expect(cal.income).toBe(0) // r1 está totalmente asignado a e1
    expect(cal.expense).toBe(5500) // (4000 - 1500) + 3000; interno excluido
    expect(cal.elapsedDays).toBe(10)
    expect(cal.averageDailyExpense).toBe(550)
    expect(cal.highestExpenseDay).toEqual({date: '2026-03-05', amount: 3000})
    expect(cal.scheduledSubscriptions).toHaveLength(1)
    expect(cal.scheduledSubscriptions[0].date).toBe('2026-03-20')
    expect(cal.expectedSalaries).toEqual(['2026-03-28'])
    expect(cal.days[27].salaryExpected).toBe(true)

    const future = calendarMonth(b, '2026-04', '2026-03-10')
    expect(future.elapsedDays).toBe(0)
    expect(future.averageDailyExpense).toBe(0)
    expect(future.expectedSalaries).toEqual(['2026-04-28'])
  })

  it('calcula períodos por día fijo (1..28) y por nóminas variables hasta offset -12', () => {
    const b = makeBook()
    setPeriodSetting(b, 15)
    expect(period(b, '2026-03-20', 0)).toEqual({from: '2026-03-15', to: '2026-04-14'})
    expect(period(b, '2026-03-10', 0)).toEqual({from: '2026-02-15', to: '2026-03-14'})
    expect(period(b, '2026-03-20', -1)).toEqual({from: '2026-02-15', to: '2026-03-14'})
    expect(period(b, '2026-03-20', -12)).toEqual({from: '2025-03-15', to: '2025-04-14'})

    expect(() => setPeriodSetting(b, 0)).toThrow()
    expect(() => setPeriodSetting(b, 29)).toThrow()
    expect(() => period(b, '2026-03-20', 1)).toThrow()
    expect(() => period(b, '2026-03-20', -13)).toThrow()

    // Modo nómina sin nóminas -> mes natural
    setPeriodSetting(b, 'salary')
    expect(period(b, '2026-03-20', 0)).toEqual({from: '2026-03-01', to: '2026-03-31'})
    expect(period(b, '2026-03-20', -1)).toEqual({from: '2026-02-01', to: '2026-02-28'})

    // Con nóminas variables (y dos apuntes en el mismo día deduplicados)
    b.movements = [
      makeMovement({id: 'n1', kind: 'income', amount: 200000, date: '2026-01-25', concept: 'Nómina ene'}),
      makeMovement({id: 'n2', kind: 'income', amount: 200000, date: '2026-02-27', concept: 'Nómina feb'}),
      makeMovement({id: 'n3a', kind: 'income', amount: 150000, date: '2026-03-26', concept: 'Nómina mar 1'}),
      makeMovement({id: 'n3b', kind: 'income', amount: 50000, date: '2026-03-26', concept: 'Nómina mar 2'}),
    ]

    expect(period(b, '2026-03-30', 0)).toEqual({from: '2026-03-26', to: '2026-04-25'})
    expect(period(b, '2026-03-30', -1)).toEqual({from: '2026-02-27', to: '2026-03-25'})
    expect(period(b, '2026-03-30', -2)).toEqual({from: '2026-01-25', to: '2026-02-26'})
    // Falta nómina anterior -> meses naturales sin solaparse
    expect(period(b, '2026-03-30', -3)).toEqual({from: '2025-12-01', to: '2025-12-31'})
    expect(period(b, '2026-03-30', -12)).toEqual({from: '2025-03-01', to: '2025-03-31'})
  })
})

describe('previsión de carteras a fin de mes natural (Req 125-126)', () => {
  it('omite gasto variable cuando hay menos de 14 días de historial', () => {
    const b = makeBook({
      wallets: [makeWallet({id: 'w-main', balance: 50000})],
      subscriptions: [makeSub({id: 's1', amount: 1000, start: '2026-01-25', walletId: 'w-main'})],
      movements: [
        // 13 días de historial: 2026-03-08..2026-03-20
        makeMovement({id: 'm1', date: '2026-03-08', amount: 13000, walletId: 'w-main'}),
      ],
    })

    const distribute = vi.fn((): Distribution => ({
      allocations: [],
      repayments: [],
      extras: [],
      unassigned: 0,
    }))

    const res = forecastWallets(b, distribute, '2026-03-20')
    expect(distribute).not.toHaveBeenCalled()
    expect(res).toHaveLength(1)
    expect(res[0].days).toBe(11)
    expect(res[0].daily).toBeUndefined()
    expect(res[0].variable).toBeUndefined()
    expect(res[0].scheduled).toBe(1000)
    expect(res[0].salary).toBe(0)
    expect(res[0].balance).toBe(49000)
  })

  it('desglosa gasto variable (hasta 90 días, sin duplicar suscripciones), cargos pendientes y reparto de nómina prevista', () => {
    const wMain = makeWallet({id: 'w-main', balance: 80000})
    const wSave = makeWallet({id: 'w-save', name: 'Ahorro', balance: 150000, main: false, remainder: false})
    const wSubs = makeWallet({id: 'w-subs', name: 'Suscripciones', kind: 'subscriptions', balance: 3000, main: false, remainder: false})
    const wOff = makeWallet({id: 'w-off', name: 'Inactiva', active: false, balance: 9999})

    const b = makeBook({
      wallets: [wMain, wSave, wSubs, wOff],
      subscriptions: [
        makeSub({id: 's1', amount: 1500, start: '2026-01-25'}), // sin walletId -> cartera suscripciones
        makeSub({id: 's2', amount: 2500, start: '2026-01-22', walletId: 'w-main'}),
      ],
      movements: [
        // 30 días exactos de historial: 2026-02-20 .. 2026-03-21
        makeMovement({id: 'sal-feb', kind: 'income', amount: 200000, date: '2026-02-28', concept: 'Nómina feb'}),
        makeMovement({id: 'v1', kind: 'expense', amount: 30000, date: '2026-02-20', walletId: 'w-main'}),
        makeMovement({id: 'v2', kind: 'expense', amount: 10000, date: '2026-03-10', walletId: 'w-main'}),
        // Reembolso parcial de 10000 sobre v2 -> gasto variable neto de w-main = 30000 en 30 días = 1000/día
        makeMovement({id: 're1', kind: 'income', amount: 10000, date: '2026-03-11', walletId: 'w-main'}),
        // Cargo de suscripción NO debe duplicarse en el variable
        makeMovement({id: 'sub-m', kind: 'expense', amount: 2500, date: '2026-02-22', walletId: 'w-main', subscriptionId: 's2'}),
      ],
      compensations: [{id: 'c1', incomeId: 're1', expenseId: 'v2', amount: 10000} as Compensation],
    })

    const snapshot = JSON.stringify(b)
    const distribute = vi.fn((_book: Book, amount: number): Distribution => ({
      allocations: [
        {walletId: 'w-subs', amount: 4000, reason: 'fixed'},
        {walletId: 'w-save', amount: 50000, reason: 'percent'},
        {walletId: 'w-main', amount: amount - 54000, reason: 'remainder'},
      ],
      repayments: [],
      extras: [],
      unassigned: 0,
    }))

    // 2026-03-21 -> fin de mes 2026-03-31 -> 10 días restantes, nómina prevista el 2026-03-28
    const res = forecastWallets(b, distribute, '2026-03-21')
    expect(distribute).toHaveBeenCalledTimes(1)
    expect(distribute).toHaveBeenCalledWith(b, 200000, '2026-03-28', true)
    expect(res.map(r => r.wallet.id)).toEqual(['w-main', 'w-save', 'w-subs'])

    const mainF = res[0]
    expect(mainF.days).toBe(10)
    expect(mainF.daily).toBe(1000)
    expect(mainF.variable).toBe(10000)
    expect(mainF.scheduled).toBe(2500)
    expect(mainF.salary).toBe(146000)
    expect(mainF.balance).toBe(80000 + 146000 - 2500 - 10000)

    const saveF = res[1]
    expect(saveF.daily).toBe(0)
    expect(saveF.variable).toBe(0)
    expect(saveF.salary).toBe(50000)
    expect(saveF.balance).toBe(200000)

    const subsF = res[2]
    expect(subsF.scheduled).toBe(1500)
    expect(subsF.salary).toBe(4000)
    expect(subsF.balance).toBe(3000 + 4000 - 1500)

    expect(JSON.stringify(b)).toBe(snapshot)
  })
})

describe('proyección a 1-60 meses, escenarios y simulaciones (Req 127-131)', () => {
  function buildThreeMonthBook(): Book {
    return makeBook({
      wallets: [makeWallet({id: 'w-main', balance: 100000})],
      subscriptions: [
        makeSub({id: 's-net', name: 'Streaming', amount: 2000, own: 1000, start: '2026-01-10', interval: 1}),
        makeSub({id: 's-end', name: 'Temporal', amount: 3000, start: '2026-01-20', interval: 1, cancelOn: '2026-05-20'}),
      ],
      movements: [
        // 3 meses completos: Ene, Feb, Mar 2026 (2000 € ingreso/mes, 1200 € variable/mes)
        makeMovement({id: 'i1', kind: 'income', amount: 200000, date: '2026-01-01', concept: 'Nómina ene'}),
        makeMovement({id: 'v1', kind: 'expense', amount: 120000, date: '2026-01-15', concept: 'Gasto ene'}),
        makeMovement({id: 'i2', kind: 'income', amount: 200000, date: '2026-02-01', concept: 'Nómina feb'}),
        makeMovement({id: 'v2', kind: 'expense', amount: 120000, date: '2026-02-15', concept: 'Gasto feb'}),
        makeMovement({id: 'i3', kind: 'income', amount: 200000, date: '2026-03-01', concept: 'Nómina mar'}),
        makeMovement({id: 'v3', kind: 'expense', amount: 120000, date: '2026-03-15', concept: 'Gasto mar'}),
        // Suscripción histórica (no debe contar en variable)
        makeMovement({id: 'sub-h', kind: 'expense', amount: 1000, date: '2026-03-10', subscriptionId: 's-net'}),
      ],
    })
  }

  it('valida plazo, historial mínimo de 1 mes, ingresos positivos y escenarios', () => {
    const empty = makeBook()
    expect(() => projection(empty, 12, [], '2026-03-31')).toThrow(/historial/i)

    const shortHistory = makeBook({
      movements: [makeMovement({id: 'i1', kind: 'income', amount: 200000, date: '2026-03-15'})],
    })
    expect(() => projection(shortHistory, 12, [], '2026-03-31')).toThrow(/un mes/i)

    const noIncome = makeBook({
      movements: [makeMovement({id: 'e1', kind: 'expense', amount: 5000, date: '2026-01-01'})],
    })
    expect(() => projection(noIncome, 12, [], '2026-03-31')).toThrow(/ingresos positivos/i)

    const valid = buildThreeMonthBook()
    expect(() => projection(valid, 0, [], '2026-03-31')).toThrow(/1 y 60/)
    expect(() => projection(valid, 61, [], '2026-03-31')).toThrow(/1 y 60/)
    expect(() => setHorizon(valid, 0)).toThrow()
    expect(() => setHorizon(valid, 61)).toThrow()
    setHorizon(valid, 24)
    expect(valid.settings.horizon).toBe(24)

    // Escenarios inválidos
    const invalidPast: Scenario = {id: '1', date: '2026-03-30', mode: 'once', amount: 1000, name: 'Pasado'}
    const invalidFar: Scenario = {id: '2', date: '2031-04-01', mode: 'once', amount: 1000, name: 'Lejano'}
    const invalidZero: Scenario = {id: '3', date: '2026-04-10', mode: 'monthly', amount: 0, name: 'Cero'}
    const invalidCancelAmt: Scenario = {id: '4', date: '2026-04-10', mode: 'cancel', amount: 100, subscriptionId: 's-net', name: 'Mal'}
    const invalidCancelSub: Scenario = {id: '5', date: '2026-04-10', mode: 'cancel', amount: 0, subscriptionId: 'no-sub', name: 'Inexistente'}

    expect(() => projection(valid, 6, [invalidPast], '2026-03-31')).toThrow(/60 meses/i)
    expect(() => projection(valid, 6, [invalidFar], '2026-03-31')).toThrow(/60 meses/i)
    expect(() => projection(valid, 6, [invalidZero], '2026-03-31')).toThrow(/importe/i)
    expect(() => projection(valid, 6, [invalidCancelAmt], '2026-03-31')).toThrow(/importe 0/i)
    expect(() => projection(valid, 6, [invalidCancelSub], '2026-03-31')).toThrow(/suscripción activa/i)
  })

  it('separa variable y cuotas respetando bajas y omite intervalo con menos de 3 períodos completos', () => {
    const b = buildThreeMonthBook()
    // El 2026-03-31 solo hay 2 períodos naturales cerrados (Ene y Feb)
    const res = projection(b, 3, [], '2026-03-31')

    expect(res.hasRange).toBe(false)
    expect(res.prudentFinal).toBeUndefined()
    expect(res.optimisticFinal).toBeUndefined()
    expect(res.monthlyIncome).toBe(200000)
    expect(res.monthlyVariable).toBe(120000)

    // Mes 1 (2026-03-31..2026-04-30): s-net (1000 own) + s-end (3000) = 4000
    expect(res.points[0].subscriptions).toBe(4000)
    expect(res.points[0].balance).toBe(100000 + 200000 - 120000 - 4000)
    // Mes 2 (2026-05-01..2026-05-31): s-end vence baja el 2026-05-20 -> solo s-net (1000)
    expect(res.points[1].subscriptions).toBe(1000)
    // Mes 3 (2026-06-01..2026-06-30): solo s-net (1000)
    expect(res.points[2].subscriptions).toBe(1000)
    expect(res.finalBalance).toBe(res.points[2].balance)
    expect(res.variation).toBe(res.finalBalance - 100000)
    expect(res.min.month).toBe(1)
    expect(res.max.month).toBe(3)
    expect(res.points[0].prudent).toBeUndefined()
  })

  it('estima escenarios prudente y optimista con 3 a 6 períodos completos y detecta momentos bajos', () => {
    const b = makeBook({
      wallets: [makeWallet({id: 'w-main', balance: 60000})],
      movements: [
        // 4 períodos cerrados antes de 2026-05-05 con variación real de balances:
        // Ene: +100000, Feb: +40000, Mar: +80000, Abr: +20000
        makeMovement({id: 'i1', kind: 'income', amount: 200000, date: '2026-01-05'}),
        makeMovement({id: 'e1', kind: 'expense', amount: 100000, date: '2026-01-10'}),
        makeMovement({id: 'i2', kind: 'income', amount: 200000, date: '2026-02-05'}),
        makeMovement({id: 'e2', kind: 'expense', amount: 160000, date: '2026-02-10'}),
        makeMovement({id: 'i3', kind: 'income', amount: 200000, date: '2026-03-05'}),
        makeMovement({id: 'e3', kind: 'expense', amount: 120000, date: '2026-03-10'}),
        makeMovement({id: 'i4', kind: 'income', amount: 200000, date: '2026-04-05'}),
        makeMovement({id: 'e4', kind: 'expense', amount: 180000, date: '2026-04-10'}),
      ],
    })

    const scenarios: Scenario[] = [
      {id: 'hit', date: '2026-06-15', mode: 'once', amount: -250000, name: 'Gasto imprevisto'},
    ]
    const res = projection(b, 4, scenarios, '2026-05-01')

    expect(res.hasRange).toBe(true)
    expect(res.periodVariation).toBeGreaterThan(0)
    expect(res.points[0].prudent).toBeLessThan(res.points[0].balance)
    expect(res.points[0].optimistic).toBeGreaterThan(res.points[0].balance)
    // El intervalo se ensancha con el plazo
    const spread1 = (res.points[0].optimistic ?? 0) - res.points[0].balance
    const spread4 = (res.points[3].optimistic ?? 0) - res.points[3].balance
    expect(spread4).toBeGreaterThan(spread1)

    // El golpe de -2500 € en mes 2 produce un momento de déficit
    expect(res.lowMoments.some(m => m.month === 2 && m.level === 'deficit')).toBe(true)
    expect(res.min.month).toBe(2)
  })

  it('combina simulaciones puntual, mensual y cancelación sin mutar el libro original', () => {
    const b = buildThreeMonthBook()
    const before = JSON.stringify(b)
    const scenarios: Scenario[] = [
      {id: 'sc1', date: '2026-04-15', mode: 'once', amount: -50000, name: 'Portátil'},
      {id: 'sc2', date: '2026-05-01', mode: 'monthly', amount: 20000, name: 'Subida salarial'},
      {id: 'sc3', date: '2026-04-05', mode: 'cancel', amount: 0, subscriptionId: 's-net', name: 'Baja Streaming'},
    ]

    const res = projection(b, 3, scenarios, '2026-03-31')

    // Mes 1: -50000 (once) + 1000 (cancel s-net) = -49000
    expect(res.points[0].scenarioEffect).toBe(-49000)
    expect(res.points[0].subscriptions).toBe(3000) // solo s-end
    // Mes 2: +20000 (monthly) + 1000 (cancel s-net) = +21000
    expect(res.points[1].scenarioEffect).toBe(21000)
    expect(res.points[1].subscriptions).toBe(0)
    // Mes 3: +20000 (monthly) + 1000 (cancel s-net) = +21000
    expect(res.points[2].scenarioEffect).toBe(21000)
    expect(res.points[2].subscriptions).toBe(0)

    expect(res.scenarioDelta).toBe(-49000 + 21000 + 21000)
    expect(res.finalBalance - res.baseFinalBalance).toBe(-7000)

    // Inmutabilidad absoluta del libro
    expect(JSON.stringify(b)).toBe(before)
  })
})
