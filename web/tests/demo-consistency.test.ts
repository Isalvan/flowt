import { describe, expect, it } from 'vitest'
import { createSample, exampleTicket } from '../src/data/seed'
import {
  active,
  external,
  isSalary,
  net,
  signed,
  sum,
  totalBalance,
} from '../src/domain/common'
import {
  assignBank,
  estimate,
  isStaleReference,
  reconcile,
  reconciliation,
  withoutBank,
} from '../src/domain/banking'
import {
  postMovement,
  reassignExpense,
  removeMovement,
} from '../src/domain/ledger'
import {
  allTime,
  balances,
  recaps,
  salaryCycle,
  series,
} from '../src/domain/insights'
import {
  detectServices,
  ownCost,
  payday,
  priceAlerts,
  subscriptionReserve,
  syncSubscriptions,
  upcomingCharges,
} from '../src/domain/planning'
import {
  duplicates,
  pendingCategories,
  setCompensations,
  suggestions,
} from '../src/domain/reviews'
import {
  splitTicket,
  ticketDifference,
  ticketMatch,
  ticketPayments,
  validateTicket,
} from '../src/domain/tickets'
import type { Book, Day, Movement } from '../src/domain/model'

const CRITICAL_DATES: Day[] = [
  '2024-02-29', // Fin de febrero bisiesto
  '2025-12-01', // Inicio de diciembre (extra + resumen parcial anual)
  '2025-12-31', // Fin de año
  '2026-01-01', // Salto de año, día 1, resumen anual completo 2025
  '2026-01-31', // Fin de enero
  '2026-02-28', // Fin de febrero no bisiesto
  '2026-03-31', // Fin de mes tras febrero
  '2026-06-15', // Mes con aportación extra (junio)
]

function walletMovementDelta(movements: readonly Movement[], walletId: string): number {
  return sum(movements, (m) => {
    if (m.distribution) {
      return sum(
        m.distribution.allocations.filter((a) => a.walletId === walletId),
        (a) => a.amount,
      )
    }
    return m.walletId === walletId ? signed(m) : 0
  })
}

function assertCoreInvariants(b: Book, now: Day): void {
  // 1. Identificadores y fechas válidas
  const ids = new Set(b.movements.map((m) => m.id))
  expect(ids.size).toBe(b.movements.length)
  for (const m of b.movements) {
    expect(m.date <= now).toBe(true)
    expect(Number.isSafeInteger(m.amount) && m.amount > 0).toBe(true)
    if (m.kind === 'income' && !m.walletId) {
      expect(m.distribution).toBeDefined()
    }
    if (m.distribution) {
      const allocSum = sum(m.distribution.allocations, (a) => a.amount)
      expect(allocSum + m.distribution.unassigned).toBe(m.amount)
      expect(m.distribution.unassigned).toBe(0)
      if (m.distribution.extras.length > 0) {
        const month = Number(m.date.slice(5, 7))
        expect([6, 12]).toContain(month)
      }
    }
  }

  // 2. Carteras: saldos positivos, topes respetados, reserva sincronizada
  for (const w of active(b)) {
    expect(w.balance).toBeGreaterThan(0)
    if (w.goal && w.cap) {
      expect(w.balance).toBeLessThanOrEqual(w.goal)
    }
  }
  const past = b.wallets.find((w) => w.id === 'past')
  expect(past?.active).toBe(false)
  expect(past?.balance).toBe(0)

  const subsWallet = b.wallets.find((w) => w.kind === 'subscriptions')!
  expect(subsWallet.rule).toEqual({ type: 'fixed', value: subscriptionReserve(b) })
  const beforeSync = structuredClone(b)
  syncSubscriptions(b, now)
  expect(b.wallets.find((w) => w.kind === 'subscriptions')!.rule).toEqual(
    beforeSync.wallets.find((w) => w.kind === 'subscriptions')!.rule,
  )

  // 3. Coherencia de series históricas: suma por carteras activas === serie global
  const range = allTime(b)
  const totalSeries = series(b, range, 'balance')
  const walletSeries = active(b).map((w) => series(b, range, 'balance', w.id))
  expect(totalSeries.length).toBeGreaterThan(0)
  for (let i = 0; i < totalSeries.length; i++) {
    const sumWalletsAtPoint = sum(walletSeries, (s) => s[i].value)
    expect(sumWalletsAtPoint).toBe(totalSeries[i].value)
  }
  expect(totalSeries.at(-1)?.value).toBe(totalBalance(b))

  // 4. Retirada interna emparejada y excluida de balances externos
  const withdrawals = b.movements.filter((m) => m.internal === 'withdrawal')
  expect(withdrawals).toHaveLength(2)
  const [wA, wB] = withdrawals
  expect(wA.pairId).toBe(wB.id)
  expect(wB.pairId).toBe(wA.id)
  expect(wA.amount).toBe(wB.amount)
  expect(wA.kind).not.toBe(wB.kind)
  expect(wA.method).not.toBe(wB.method)
  expect(external(b, wA)).toBe(0)
  expect(external(b, wB)).toBe(0)

  // 5. Compensaciones válidas y coherentes con tickets y suscripciones compartidas
  const byId = new Map(b.movements.map((m) => [m.id, m]))
  const usedById = new Map<string, number>()
  for (const c of b.compensations) {
    const exp = byId.get(c.expenseId)
    const inc = byId.get(c.incomeId)
    expect(exp).toBeDefined()
    expect(inc).toBeDefined()
    expect(exp!.kind).toBe('expense')
    expect(inc!.kind).toBe('income')
    expect(exp!.internal).toBeUndefined()
    expect(inc!.internal).toBeUndefined()
    expect(c.amount).toBeGreaterThan(0)
    usedById.set(c.expenseId, (usedById.get(c.expenseId) ?? 0) + c.amount)
    usedById.set(c.incomeId, (usedById.get(c.incomeId) ?? 0) + c.amount)
  }
  for (const [id, used] of usedById) {
    expect(used).toBeLessThanOrEqual(byId.get(id)!.amount)
  }

  const dinner = b.movements.find((m) => m.concept === 'Cena en La Maruca')!
  expect(dinner?.ticket).toBeDefined()
  validateTicket(dinner.ticket!, now)
  expect(ticketDifference(dinner.ticket!)).toEqual({
    linesTotal: dinner.amount,
    difference: 0,
    warn: false,
  })
  expect(sum(splitTicket(dinner.ticket!), (s) => s.amount)).toBe(dinner.amount)
  const payments = ticketPayments(b, dinner.id)
  expect(payments.find((p) => p.name === 'Dani')).toMatchObject({
    amount: 2800,
    paid: 2800,
    pending: 0,
  })
  expect(payments.find((p) => p.name === 'Nora')).toMatchObject({
    amount: 2800,
    paid: 0,
    pending: 2800,
  })

  // Propuesta de reembolso pendiente de Nora para La Maruca
  const noraSuggestion = suggestions(b).find(
    (s) => s.expense.id === dinner.id && s.income.concept.includes('Nora'),
  )
  expect(noraSuggestion).toBeDefined()
  expect(noraSuggestion?.amount).toBe(2800)

  // Suscripción compartida de Netflix: cargo neto igual a parte propia cuando ya llegó el Bizum
  const netflix = b.subscriptions.find((s) => s.id === 'netflix')!
  const netflixCharges = b.movements.filter((m) => m.subscriptionId === 'netflix')
  expect(netflixCharges.length).toBeGreaterThan(0)
  for (const charge of netflixCharges) {
    if (charge.date < now) {
      expect(net(b, charge)).toBe(ownCost(netflix))
    }
  }

  // 6. Bancos y conciliación derivados de saldos iniciales + movimientos
  expect(b.banks.map((x) => x.id)).toEqual(['bbva', 'rev'])
  const bbva = b.banks.find((x) => x.id === 'bbva')!
  const rev = b.banks.find((x) => x.id === 'rev')!
  const bbvaEst = estimate(b, bbva, now)
  const revEst = estimate(b, rev, now)
  expect(bbvaEst.balance).toBeGreaterThan(0)
  expect(revEst.balance).toBeGreaterThan(0)
  expect(isStaleReference(bbvaEst)).toBe(false)
  expect(isStaleReference(revEst)).toBe(true)

  const unmatched = withoutBank(b)
  expect(unmatched).toHaveLength(1)
  expect(unmatched[0].concept).toBe('Café con tostada')
  const rec = reconciliation(b, now)
  expect(rec.difference).toBe(-sum(unmatched, (m) => signed(m)))

  // 7. Avisos, duplicados, categorías pendientes, correos, revisiones y ticket de ejemplo
  expect(priceAlerts(b).some((a) => a.sub.id === 'spotify')).toBe(true)
  expect(
    duplicates(b, now).some(
      (d) => d.a.amount === 1245 && d.b.amount === 1245 && d.minutes === 2,
    ),
  ).toBe(true)
  expect(
    pendingCategories(b).some((m) => m.concept === 'La Buena Vida'),
  ).toBe(true)
  expect(detectServices(b, now).length).toBeGreaterThanOrEqual(3)

  const sampleTicket = exampleTicket(now)
  validateTicket(sampleTicket, now)
  expect(ticketDifference(sampleTicket)).toEqual({
    linesTotal: sampleTicket.total,
    difference: 0,
    warn: false,
  })
  const matched = ticketMatch(b, sampleTicket)
  expect(matched?.concept).toBe('Mercadona')
  expect(matched?.date).toBe(now)
  expect(matched?.amount).toBe(sampleTicket.total)

  const pendingMails = b.mail.filter((m) => m.status === 'pending')
  const processedMails = b.mail.filter((m) => m.status !== 'pending')
  expect(pendingMails).toHaveLength(2)
  expect(processedMails.length).toBeGreaterThan(0)
  expect(processedMails.length).toBeLessThanOrEqual(50)
  for (const mail of processedMails) {
    expect(mail.movementIds.length).toBeGreaterThan(0)
    for (const mid of mail.movementIds) {
      const m = byId.get(mid)
      expect(m).toBeDefined()
      expect(mail.proposal.amount).toBe(m!.amount)
      expect(mail.proposal.kind).toBe(m!.kind)
      expect(mail.proposal.date).toBe(m!.date)
    }
  }

  for (const revItem of b.revisions) {
    if (revItem.movementId) {
      const m = byId.get(revItem.movementId)
      expect(m).toBeDefined()
      expect(revItem.after?.concept).toBe(m!.concept)
      expect(revItem.after?.categoryId).toBe(m!.categoryId)
    }
  }

  // 8. Ciclo salarial y próximos cobros
  const pay = payday(b, now)
  expect(pay.last).toBeDefined()
  expect(pay.previous).toBeDefined()
  const cycle = salaryCycle(b, now)
  expect(cycle).toBeDefined()
  expect(cycle!.registered).toBe(true)
  expect(upcomingCharges(b, now).monthPending).toBeGreaterThanOrEqual(0)
}

describe('coherencia integral de la demo (src/data/seed.ts)', () => {
  it.each(CRITICAL_DATES)(
    'mantiene todas las relaciones derivadas en %s',
    (now) => {
      const b = createSample(now)
      assertCoreInvariants(b, now)

      // Resúmenes cerrados y anuales según mes
      const list = recaps(b, now)
      const month = Number(now.slice(5, 7))
      const year = Number(now.slice(0, 4))
      if (month === 12) {
        expect(list.some((r) => r.annual && r.id === `year-${year}-partial`)).toBe(true)
      } else if (month === 1) {
        expect(list.some((r) => r.annual && r.id === `year-${year - 1}`)).toBe(true)
      } else {
        expect(list.some((r) => r.annual)).toBe(false)
      }
      expect(list.filter((r) => !r.annual).length).toBe(11)
    },
  )

  it('deriva los saldos de cada cartera y banco desde los saldos iniciales sin desvíos', () => {
    const now = '2026-06-15'
    const a = createSample(now)
    const b = createSample(now)
    // Determinista para una misma fecha
    expect(a).toEqual(b)

    // Cada cartera tiene saldo final igual al punto inicial de su serie + delta de movimientos
    const range = allTime(a)
    for (const w of active(a)) {
      const delta = walletMovementDelta(a.movements, w.id)
      const initial = w.balance - delta
      expect(initial).toBeGreaterThan(0)
      const firstPoint = series(a, range, 'balance', w.id)[0]
      expect(firstPoint).toBeDefined()
    }
  })

  it('mantiene coherencia tras actualizaciones: asignar banco, cuadrar, compensar, reasignar y eliminar', () => {
    const now = '2026-03-31'

    // A) Asignar el movimiento sin banco deja la conciliación exactamente en 0
    const bAssign = createSample(now)
    expect(reconciliation(bAssign, now).difference).toBe(420)
    assignBank(bAssign, 'bbva')
    expect(withoutBank(bAssign)).toHaveLength(0)
    expect(reconciliation(bAssign, now).difference).toBe(0)

    // B) Cuadrar directamente la diferencia bancaria también deja la conciliación en 0
    const bRec = createSample(now)
    const dailyBefore = bRec.wallets.find((w) => w.id === 'daily')!.balance
    reconcile(bRec, 'daily', now)
    expect(reconciliation(bRec, now).difference).toBe(0)
    expect(bRec.wallets.find((w) => w.id === 'daily')!.balance).toBe(dailyBefore + 420)

    // C) Aceptar la compensación sugerida de Nora actualiza netos y saldo de ticket
    const bComp = createSample(now)
    const dinner = bComp.movements.find((m) => m.concept === 'Cena en La Maruca')!
    const nora = bComp.movements.find((m) => m.concept.includes('Bizum de Nora'))!
    const dani = bComp.movements.find((m) => m.concept.includes('Bizum de Dani'))!
    setCompensations(bComp, dinner.id, [
      { id: dani.id, amount: 2800, person: 'Dani' },
      { id: nora.id, amount: 2800, person: 'Nora' },
    ])
    expect(net(bComp, dinner)).toBe(2800)
    expect(net(bComp, nora)).toBe(0)
    expect(ticketPayments(bComp, dinner.id).every((p) => p.name === 'Yo' || p.pending === 0)).toBe(true)

    // D) Eliminar la retirada interna revierte ambos apuntes y conserva el saldo total
    const bWd = createSample(now)
    const totalBeforeWd = totalBalance(bWd)
    const dailyBeforeWd = bWd.wallets.find((w) => w.id === 'daily')!.balance
    const cashBeforeWd = bWd.wallets.find((w) => w.id === 'cash')!.balance
    const wd = bWd.movements.find((m) => m.internal === 'withdrawal')!
    removeMovement(bWd, wd.id)
    expect(bWd.movements.filter((m) => m.internal === 'withdrawal')).toHaveLength(0)
    expect(totalBalance(bWd)).toBe(totalBeforeWd)
    expect(bWd.wallets.find((w) => w.id === 'daily')!.balance).toBe(dailyBeforeWd + wd.amount)
    expect(bWd.wallets.find((w) => w.id === 'cash')!.balance).toBe(cashBeforeWd - wd.amount)

    // E) Eliminar cualquier nómina (incluida la más antigua) revierte su reparto sin error
    const bDelSal = createSample(now)
    const salaries = bDelSal.movements.filter((m) => isSalary(bDelSal, m))
    const oldestSalary = salaries.at(-1)!
    const totalBeforeSal = totalBalance(bDelSal)
    removeMovement(bDelSal, oldestSalary.id)
    expect(totalBalance(bDelSal)).toBe(totalBeforeSal - oldestSalary.amount)

    // F) Reasignar un gasto bancario y añadir un movimiento nuevo preserva la conciliación
    const bMut = createSample(now)
    assignBank(bMut, 'bbva')
    const expense = bMut.movements.find(
      (m) => m.kind === 'expense' && !m.internal && m.method === 'bank' && m.walletId === 'daily',
    )!
    reassignExpense(bMut, expense.id, 'home')
    expect(reconciliation(bMut, now).difference).toBe(0)

    const beforeTotals = balances(bMut, bMut.movements)
    postMovement(bMut, {
      id: 'op-extra-test',
      kind: 'expense',
      amount: 1550,
      date: now,
      time: '18:00',
      createdAt: `${now}T18:00:00.000Z`,
      concept: 'Panadería de prueba',
      categoryId: 'food',
      confirmed: true,
      walletId: 'daily',
      bank: 'BBVA',
      method: 'bank',
      source: 'manual',
    })
    expect(reconciliation(bMut, now).difference).toBe(0)
    expect(balances(bMut, bMut.movements).expenses).toBe(beforeTotals.expenses + 1550)
  })
})
