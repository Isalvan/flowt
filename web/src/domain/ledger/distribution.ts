import type {
  Allocation,
  Book,
  Day,
  Debt,
  Distribution,
  ExplicitRule,
  ID,
  Money,
  Wallet,
} from '../model'
import { bankWallets, ensure, sum, validDay } from '../common'

export const MAX_PERCENT_BPS = 10_000

/** Carteras activas elegibles para reparto bancario automático o explícito. */
export const distributableWallets = (b: Book): Wallet[] =>
  b.wallets
    .filter((w) => w.active && w.kind !== 'cash' && w.kind !== 'internal')
    .sort((a, c) => a.priority - c.priority)

/** Suma de porcentajes activos (en puntos básicos) en carteras elegibles. */
export const activePercentTotal = (wallets: readonly Wallet[]): number =>
  sum(
    wallets.filter(
      (w) =>
        w.active &&
        w.kind !== 'cash' &&
        w.kind !== 'internal' &&
        w.rule.type === 'percent',
    ),
    (w) => w.rule.value,
  )

/** Clona una distribución para evitar aliasing con el borrador del libro. */
export function cloneDistribution(dist: Distribution): Distribution {
  return {
    allocations: dist.allocations.map((a) => ({ ...a })),
    repayments: dist.repayments.map((r) => ({ ...r })),
    extras: [...dist.extras],
    unassigned: dist.unassigned,
  }
}

/**
 * Calculadora pura de reparto automático de ingresos bancarios.
 * Orden de prioridad (req. 53):
 * 1. Cantidades fijas por prioridad.
 * 2. Extras de nómina (una sola vez por mes natural, solo carteras bancarias).
 * 3. Porcentajes sobre el ingreso original por prioridad.
 * 4. Cuotas de préstamo en nómina pendientes de cubrir.
 * 5. Sobrante (incluido exceso por topes) a la cartera de remanente o a la principal disponible.
 * Las deudas sin cuota se amortizan con las aportaciones de la cartera deudora.
 * Las deudas con cuota se amortizan solo en nómina.
 */
export function distribute(
  b: Book,
  amount: number,
  date: Day,
  salary: boolean,
): Distribution {
  ensure(
    Number.isSafeInteger(amount) && amount > 0,
    'El importe a repartir debe ser positivo.',
  )
  ensure(validDay(date), 'La fecha del reparto no es válida.')

  const eligible = distributableWallets(b)
  ensure(
    activePercentTotal(eligible) <= MAX_PERCENT_BPS,
    'La suma de porcentajes de las carteras activas supera el 100 %.',
  )

  const byId = new Map<ID, Wallet>(b.wallets.map((w) => [w.id, w]))
  const balances = new Map<ID, Money>(b.wallets.map((w) => [w.id, w.balance]))
  const debts = new Map<ID, Debt>()
  const installmentDue = new Map<ID, Money>()

  for (const w of eligible) {
    if (w.debt && w.debt.amount > 0) {
      debts.set(w.id, { ...w.debt })
      if (salary && w.debt.installment && w.debt.installment > 0) {
        installmentDue.set(w.id, Math.min(w.debt.amount, w.debt.installment))
      }
    }
  }

  // Extras ya aplicados en nóminas del mismo mes (AAAA-MM).
  const ym = date.slice(0, 7)
  const month = Number(date.slice(5, 7))
  const appliedExtras = new Set<ID>()
  if (salary) {
    for (const m of b.movements) {
      if (
        m.kind === 'income' &&
        !m.internal &&
        m.date.slice(0, 7) === ym &&
        m.distribution?.extras.length
      ) {
        for (const wid of m.distribution.extras) appliedExtras.add(wid)
      }
    }
  }

  const allocations: Allocation[] = []
  const repaymentMap = new Map<
    ID,
    { borrowerId: ID; lenderId: ID; amount: Money; installment?: Money }
  >()
  const extras: ID[] = []

  let remaining = amount
  let overflow = 0

  const room = (w: Wallet): number => {
    if (!w.goal || !w.cap) return Infinity
    const cur = balances.get(w.id) ?? w.balance
    return Math.max(0, w.goal - cur)
  }

  const addAllocation = (
    walletId: ID,
    amt: Money,
    reason: Allocation['reason'],
    debtorId?: ID,
  ): void => {
    if (amt <= 0) return
    const existing = allocations.find(
      (a) =>
        a.walletId === walletId &&
        a.reason === reason &&
        a.debtorId === debtorId,
    )
    if (existing) {
      existing.amount += amt
    } else {
      const entry: Allocation =
        debtorId !== undefined
          ? { walletId, amount: amt, reason, debtorId }
          : { walletId, amount: amt, reason }
      allocations.push(entry)
    }
  }

  const creditWallet = (
    w: Wallet,
    amt: Money,
    reason: Allocation['reason'],
    debtorId?: ID,
  ): Money => {
    if (amt <= 0) return 0
    const credited = Math.min(amt, room(w))
    if (credited > 0) {
      balances.set(w.id, (balances.get(w.id) ?? w.balance) + credited)
      addAllocation(w.id, credited, reason, debtorId)
    }
    return credited
  }

  const recordRepayment = (
    borrowerId: ID,
    debt: Debt,
    amortized: Money,
  ): void => {
    const prev = repaymentMap.get(borrowerId)
    if (prev) {
      prev.amount += amortized
    } else {
      repaymentMap.set(borrowerId, {
        borrowerId,
        lenderId: debt.lenderId,
        amount: amortized,
        ...(debt.installment !== undefined
          ? { installment: debt.installment }
          : {}),
      })
    }
  }

  /**
   * Amortiza hasta `maxPay` de la deuda activa de `borrower` (si su prestamista está activa).
   * Descuenta `amortized` del saldo disponible (`remaining`) y desvía a `overflow` cualquier
   * parte que la prestamista no pueda absorber por tope de objetivo.
   */
  const payDebt = (borrower: Wallet, maxPay: Money): Money => {
    if (maxPay <= 0) return 0
    const debt = debts.get(borrower.id)
    if (!debt || debt.amount <= 0) return 0

    const lender = byId.get(debt.lenderId)
    if (!lender || !lender.active) return 0

    let payable = 0
    if (debt.installment && debt.installment > 0) {
      if (!salary) return 0
      const due = installmentDue.get(borrower.id) ?? 0
      payable = Math.min(maxPay, debt.amount, due)
    } else {
      payable = Math.min(maxPay, debt.amount)
    }

    if (payable <= 0) return 0

    debt.amount -= payable
    if (debt.installment && debt.installment > 0) {
      installmentDue.set(
        borrower.id,
        Math.max(0, (installmentDue.get(borrower.id) ?? 0) - payable),
      )
    }
    recordRepayment(borrower.id, debt, payable)

    const credited = creditWallet(lender, payable, 'repayment', borrower.id)
    remaining -= payable
    overflow += payable - credited
    return payable
  }

  /**
   * Asigna hasta `desired` (limitado por `remaining`) a `w`.
   * Primero amortiza la deuda aplicable de `w`, luego abona el resto a `w` respetando su tope.
   * Devuelve el total efectivamente aplicado (amortizado + abonado a `w`).
   */
  const allocateTo = (
    w: Wallet,
    desired: Money,
    reason: 'fixed' | 'extra' | 'percent' | 'remainder',
  ): Money => {
    const budget = Math.min(remaining, desired)
    if (budget <= 0) return 0

    const amortized = payDebt(w, budget)
    const afterDebt = Math.min(remaining, budget - amortized)
    const credited = creditWallet(w, afterDebt, reason)
    // El exceso de un tope queda reservado para el remanente.
    remaining -= afterDebt
    overflow += afterDebt - credited
    return amortized + credited
  }

  // 1. Cantidades fijas por orden de prioridad.
  for (const w of eligible) {
    if (remaining <= 0) break
    if (w.rule.type === 'fixed' && w.rule.value > 0) {
      allocateTo(w, w.rule.value, 'fixed')
    }
  }

  // 2. Extras de nómina (una sola vez por mes natural, solo carteras bancarias).
  if (salary && remaining > 0) {
    for (const w of eligible) {
      if (remaining <= 0) break
      if (
        w.kind === 'bank' &&
        w.extra &&
        w.extra.amount > 0 &&
        w.extra.months.includes(month) &&
        !appliedExtras.has(w.id)
      ) {
        const applied = allocateTo(w, w.extra.amount, 'extra')
        if (applied > 0) {
          extras.push(w.id)
        }
      }
    }
  }

  // 3. Porcentajes sobre el ingreso original por orden de prioridad.
  if (remaining > 0) {
    for (const w of eligible) {
      if (remaining <= 0) break
      if (w.rule.type === 'percent' && w.rule.value > 0) {
        const target = Math.round((amount * w.rule.value) / MAX_PERCENT_BPS)
        if (target > 0) {
          allocateTo(w, target, 'percent')
        }
      }
    }
  }

  // 4. Cuotas de préstamo en nómina aún pendientes de cubrir.
  if (salary && remaining > 0) {
    for (const w of eligible) {
      if (remaining <= 0) break
      const due = installmentDue.get(w.id) ?? 0
      if (due > 0) {
        payDebt(w, Math.min(remaining, due))
      }
    }
  }

  // 5. Sobrante (remaining + overflow) a la cartera de remanente o a la principal disponible.
  const banks = bankWallets(b)
  const remWallet = banks.find((w) => w.remainder)
  const mainWallet = banks.find((w) => w.main) ?? (!remWallet ? banks[0] : undefined)
  const fallbackTargets: Wallet[] = []
  if (remWallet) fallbackTargets.push(remWallet)
  if (mainWallet && mainWallet.id !== remWallet?.id) {
    fallbackTargets.push(mainWallet)
  }

  remaining += overflow
  overflow = 0

  for (const target of fallbackTargets) {
    if (remaining <= 0) break
    const debt = debts.get(target.id)
    // Si la cartera de remanente tiene deuda sin cuota, la amortiza primero con su remanente.
    if (debt && debt.amount > 0 && !(debt.installment && debt.installment > 0)) {
      payDebt(target, remaining)
    }
    const credited = creditWallet(target, remaining, 'remainder')
    remaining -= credited
    // Si al pagar la deuda de la propia cartera de remanente la prestamista tenía tope,
    // el exceso vuelve al pool para intentar abonarlo a la cartera de remanente o a la principal.
    if (overflow > 0) {
      const extraFromLenderCap = overflow
      overflow = 0
      const creditedOverflow = creditWallet(
        target,
        extraFromLenderCap,
        'remainder',
      )
      remaining += extraFromLenderCap - creditedOverflow
    }
  }

  const unassigned = remaining + overflow

  return {
    allocations,
    repayments: [...repaymentMap.values()],
    extras,
    unassigned,
  }
}

/**
 * Calculadora pura de reparto explícito (req. 38).
 * Admite repetición de cartera, calcula el remanente al final, exige cuadre al céntimo
 * y aplica los importes explícitos sin recalcular topes ni deudas.
 */
export function explicitDistribution(
  b: Book,
  amount: number,
  rules: ExplicitRule[],
): Distribution {
  ensure(
    Number.isSafeInteger(amount) && amount > 0,
    'El importe a repartir debe ser positivo.',
  )
  ensure(
    Array.isArray(rules) && rules.length > 0,
    'Debes indicar al menos una asignación para el reparto explícito.',
  )

  const byId = new Map<ID, Wallet>(b.wallets.map((w) => [w.id, w]))
  const fixedAndPercent: ExplicitRule[] = []
  const remainderRules: ExplicitRule[] = []

  for (const rule of rules) {
    const w = byId.get(rule.walletId)
    ensure(
      w && w.active && w.kind !== 'cash' && w.kind !== 'internal',
      'Todas las carteras del reparto explícito deben ser carteras bancarias activas.',
    )
    if (rule.type === 'remainder') {
      remainderRules.push(rule)
    } else if (rule.type === 'fixed') {
      ensure(
        Number.isSafeInteger(rule.value) && rule.value > 0,
        'Los importes fijos del reparto explícito deben ser positivos.',
      )
      fixedAndPercent.push(rule)
    } else if (rule.type === 'percent') {
      ensure(
        Number.isSafeInteger(rule.value) &&
          rule.value > 0 &&
          rule.value <= MAX_PERCENT_BPS,
        'Los porcentajes del reparto explícito deben estar entre 0,01 % y 100 %.',
      )
      fixedAndPercent.push(rule)
    } else {
      ensure(false, 'Tipo de regla de reparto explícito no válido.')
    }
  }

  ensure(
    remainderRules.length <= 1,
    'Solo puede haber una asignación de remanente en el reparto explícito.',
  )

  const allocations: Allocation[] = []
  let assigned = 0

  for (const rule of fixedAndPercent) {
    const value =
      rule.type === 'fixed'
        ? rule.value
        : Math.round((amount * rule.value) / MAX_PERCENT_BPS)
    ensure(
      value > 0,
      'El importe calculado de una asignación porcentual debe ser al menos de 1 céntimo.',
    )
    allocations.push({
      walletId: rule.walletId,
      amount: value,
      reason: 'explicit',
    })
    assigned += value
  }

  if (remainderRules.length === 1) {
    const rem = amount - assigned
    ensure(
      rem >= 0,
      'La suma de las asignaciones supera el importe total del ingreso.',
    )
    if (rem > 0) {
      allocations.push({
        walletId: remainderRules[0].walletId,
        amount: rem,
        reason: 'explicit',
      })
    }
  } else {
    ensure(
      assigned === amount,
      'La suma de las asignaciones debe coincidir exactamente al céntimo con el importe total.',
    )
  }

  return {
    allocations,
    repayments: [],
    extras: [],
    unassigned: 0,
  }
}

/** Valida que una distribución pueda aplicarse sobre el libro actual. */
export function validateDistribution(
  b: Book,
  amount: Money,
  dist: Distribution,
): void {
  ensure(
    Array.isArray(dist.allocations) &&
      Array.isArray(dist.repayments) &&
      Array.isArray(dist.extras),
    'La distribución del ingreso no tiene un formato válido.',
  )
  ensure(
    Number.isSafeInteger(dist.unassigned) && dist.unassigned >= 0,
    'El importe sin asignar de la distribución no es válido.',
  )

  const byId = new Map<ID, Wallet>(b.wallets.map((w) => [w.id, w]))
  let total = 0
  let hasExplicit = false

  for (const a of dist.allocations) {
    ensure(
      Number.isSafeInteger(a.amount) && a.amount > 0,
      'Todos los abonos del reparto deben ser importes positivos.',
    )
    const w = byId.get(a.walletId)
    ensure(
      w && w.active && w.kind !== 'cash' && w.kind !== 'internal',
      'Una cartera incluida en el reparto no existe o está inactiva.',
    )
    if (a.reason === 'explicit') hasExplicit = true
    total += a.amount
  }

  if (hasExplicit) {
    ensure(
      dist.unassigned === 0,
      'Un reparto explícito debe cuadrar exactamente con el importe total.',
    )
  }

  ensure(
    total + dist.unassigned === amount,
    'La suma del reparto no coincide con el importe del movimiento.',
  )

  const repaidByBorrower = new Map<ID, Money>()
  for (const r of dist.repayments) {
    ensure(
      Number.isSafeInteger(r.amount) && r.amount > 0,
      'Los importes amortizados de deuda deben ser positivos.',
    )
    const borrower = byId.get(r.borrowerId)
    const lender = byId.get(r.lenderId)
    ensure(
      borrower && borrower.active && lender && lender.active,
      'Alguna cartera implicada en la amortización de deuda no está activa.',
    )
    ensure(
      borrower.debt && borrower.debt.lenderId === r.lenderId,
      'La cartera deudora no tiene una deuda activa con la prestamista indicada.',
    )
    const nextRepaid = (repaidByBorrower.get(r.borrowerId) ?? 0) + r.amount
    ensure(
      nextRepaid <= borrower.debt.amount,
      'La amortización supera la deuda pendiente de la cartera.',
    )
    repaidByBorrower.set(r.borrowerId, nextRepaid)
  }

  for (const extraWalletId of dist.extras) {
    ensure(
      byId.has(extraWalletId),
      'Una cartera marcada con aportación extra en el reparto no existe.',
    )
  }
}

/** Aplica sobre el libro los abonos y amortizaciones de una distribución ya validada. */
export function applyDistribution(b: Book, dist: Distribution): void {
  const byId = new Map<ID, Wallet>(b.wallets.map((w) => [w.id, w]))

  for (const a of dist.allocations) {
    const w = byId.get(a.walletId)
    if (w) w.balance += a.amount
  }

  for (const r of dist.repayments) {
    const borrower = byId.get(r.borrowerId)
    if (borrower?.debt) {
      borrower.debt.amount -= r.amount
      if (borrower.debt.amount <= 0) {
        delete borrower.debt
      }
    }
  }
}

/** Valida que una distribución pueda revertirse de forma íntegra. */
export function validateRevertDistribution(b: Book, dist: Distribution): void {
  const byId = new Map<ID, Wallet>(b.wallets.map((w) => [w.id, w]))

  for (const a of dist.allocations) {
    const w = byId.get(a.walletId)
    ensure(
      w && w.active,
      'Falta alguna cartera activa necesaria para revertir el reparto.',
    )
  }

  for (const r of dist.repayments) {
    const borrower = byId.get(r.borrowerId)
    const lender = byId.get(r.lenderId)
    ensure(
      borrower && borrower.active && lender && lender.active,
      'Falta alguna cartera activa necesaria para restaurar la deuda amortizada.',
    )
    if (borrower.debt && borrower.debt.lenderId !== r.lenderId) {
      ensure(
        false,
        'No se puede restaurar la deuda amortizada porque la cartera tiene una deuda activa con otra prestamista.',
      )
    }
  }
}

/** Revierte sobre el libro los abonos y amortizaciones de una distribución ya validada. */
export function revertDistribution(b: Book, dist: Distribution): void {
  const byId = new Map<ID, Wallet>(b.wallets.map((w) => [w.id, w]))

  for (const a of dist.allocations) {
    const w = byId.get(a.walletId)
    if (w) w.balance -= a.amount
  }

  for (const r of dist.repayments) {
    const borrower = byId.get(r.borrowerId)
    if (!borrower) continue
    if (borrower.debt) {
      borrower.debt.amount += r.amount
      if (
        borrower.debt.installment === undefined &&
        r.installment !== undefined
      ) {
        borrower.debt.installment = r.installment
      }
    } else {
      borrower.debt = {
        lenderId: r.lenderId,
        amount: r.amount,
        ...(r.installment !== undefined ? { installment: r.installment } : {}),
      }
    }
  }
}
