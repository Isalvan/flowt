import type {Book, Day, Distribution, ID, Money, Wallet} from '../model'
import {
  active,
  addDays,
  addMonths,
  daysBetween,
  defaultWallet,
  ensure,
  external,
  monthEnd,
  net,
  sum,
  today,
  totalBalance,
  validDay,
} from '../common'
import {ownCost, schedule} from './subscriptions'
import {payday, period, salaryDates} from './calendar'

export type DistributeFn = (b: Book, amount: number, date: Day, salary: boolean) => Distribution

export interface WalletForecast {
  wallet: Wallet
  days: number
  daily?: Money
  variable?: Money
  scheduled: Money
  salary: Money
  balance: Money
}

export type Scenario = {
  id: ID
  date: Day
  mode: 'once' | 'monthly' | 'cancel'
  amount: number
  subscriptionId?: ID
  name: string
}

export interface ProjectionPoint {
  month: number
  date: Day
  balance: Money
  baseBalance: Money
  income: Money
  variable: Money
  subscriptions: Money
  scenarioEffect: Money
  prudent?: Money
  optimistic?: Money
}

export interface ProjectionExtreme {
  month: number
  date: Day
  balance: Money
}

export interface ProjectionLowMoment {
  month: number
  date: Day
  balance: Money
  level: 'low' | 'deficit'
}

export interface ProjectionResult {
  months: number
  from: Day
  to: Day
  startBalance: Money
  finalBalance: Money
  variation: Money
  baseFinalBalance: Money
  scenarioDelta: Money
  monthlyIncome: Money
  monthlyVariable: Money
  hasRange: boolean
  periodVariation?: Money
  prudentFinal?: Money
  optimisticFinal?: Money
  min: ProjectionExtreme
  max: ProjectionExtreme
  lowThreshold: Money
  lowMoments: ProjectionLowMoment[]
  points: ProjectionPoint[]
}

/** Estima el saldo de cada cartera activa al cierre del mes natural actual sin mutar el libro (Req 125-126). */
export function forecastWallets(
  b: Book,
  distribute: DistributeFn,
  now: Day = today(),
): WalletForecast[] {
  ensure(validDay(now), 'La fecha de referencia no es válida.')

  const end = monthEnd(now)
  const days = Math.max(0, daysBetween(now, end))
  const activeWallets = active(b)
  const activeIds = new Set(activeWallets.map(w => w.id))
  const subsWallet = activeWallets.find(w => w.kind === 'subscriptions')
  const fallbackWallet = defaultWallet(b)

  const pastExternal = b.movements.filter(m => !m.internal && m.date <= now)
  let earliest: Day | undefined
  for (const m of pastExternal) {
    if (!earliest || m.date < earliest) earliest = m.date
  }
  const spanDays = earliest ? Math.min(90, daysBetween(earliest, now) + 1) : 0
  const hasVariableData = spanDays >= 14

  const varByWallet = new Map<ID, Money>()
  if (hasVariableData) {
    const cutoff = addDays(now, -(spanDays - 1))
    for (const m of pastExternal) {
      if (m.kind !== 'expense' || m.subscriptionId || m.date < cutoff || !m.walletId) continue
      const amount = net(b, m)
      if (amount <= 0) continue
      varByWallet.set(m.walletId, (varByWallet.get(m.walletId) ?? 0) + amount)
    }
  }

  const scheduledByWallet = new Map<ID, Money>()
  for (const item of schedule(b, now, end)) {
    const targetId =
      item.sub.walletId && activeIds.has(item.sub.walletId)
        ? item.sub.walletId
        : subsWallet?.id ?? fallbackWallet?.id
    if (!targetId) continue
    scheduledByWallet.set(targetId, (scheduledByWallet.get(targetId) ?? 0) + item.amount)
  }

  const salaryByWallet = new Map<ID, Money>()
  const expectedSalaries = salaryDates(b, now, end, now)
  const lastSalary = payday(b, now).last
  if (expectedSalaries.length > 0 && lastSalary) {
    for (const salDate of expectedSalaries) {
      const dist = distribute(b, lastSalary.amount, salDate, true)
      for (const alloc of dist.allocations) {
        salaryByWallet.set(alloc.walletId, (salaryByWallet.get(alloc.walletId) ?? 0) + alloc.amount)
      }
    }
  }

  return activeWallets.map(wallet => {
    const scheduled = scheduledByWallet.get(wallet.id) ?? 0
    const salary = salaryByWallet.get(wallet.id) ?? 0

    if (!hasVariableData) {
      return {
        wallet,
        days,
        scheduled,
        salary,
        balance: wallet.balance + salary - scheduled,
      }
    }

    const daily = Math.round((varByWallet.get(wallet.id) ?? 0) / spanDays)
    const variable = daily * days
    return {
      wallet,
      days,
      daily,
      variable,
      scheduled,
      salary,
      balance: wallet.balance + salary - scheduled - variable,
    }
  })
}

/** Guarda el horizonte de proyección elegido (1 a 60 meses) en las preferencias del libro (Req 127). */
export function setHorizon(b: Book, months: number): void {
  ensure(
    Number.isInteger(months) && months >= 1 && months <= 60,
    'El plazo de proyección debe ser un entero entre 1 y 60 meses.',
  )
  b.settings.horizon = months
}

/** Proyecta la evolución del saldo entre 1 y 60 meses, separando cuotas, escenarios y rango prudente/optimista, sin mutar el libro (Req 127-131). */
export function projection(
  b: Book,
  months: number,
  scenarios?: Scenario[],
  now: Day = today(),
): ProjectionResult {
  ensure(validDay(now), 'La fecha de referencia no es válida.')
  ensure(
    Number.isInteger(months) && months >= 1 && months <= 60,
    'El plazo de proyección debe ser un entero entre 1 y 60 meses.',
  )

  const extMoves = b.movements.filter(m => !m.internal && m.date <= now)
  ensure(extMoves.length > 0, 'Se necesita al menos un mes de historial de actividad para proyectar.')

  let earliest = extMoves[0].date
  for (const m of extMoves) {
    if (m.date < earliest) earliest = m.date
  }

  const nextDay = addDays(now, 1)
  const oneMonthStart = addMonths(nextDay, -1)
  const twoMonthsStart = addMonths(nextDay, -2)
  const threeMonthsStart = addMonths(nextDay, -3)

  const hasOneMonth = earliest <= oneMonthStart || daysBetween(earliest, now) + 1 >= 30
  ensure(hasOneMonth, 'Se necesita al menos un mes de historial de actividad para proyectar.')

  let windowStart: Day
  let activeMonths: number
  if (earliest <= threeMonthsStart) {
    windowStart = threeMonthsStart
    activeMonths = 3
  } else if (earliest <= twoMonthsStart) {
    windowStart = earliest
    if (earliest === twoMonthsStart) {
      activeMonths = 2
    } else {
      const span = Math.max(1, daysBetween(threeMonthsStart, twoMonthsStart))
      activeMonths = 2 + daysBetween(earliest, twoMonthsStart) / span
    }
  } else if (earliest <= oneMonthStart) {
    windowStart = earliest
    if (earliest === oneMonthStart) {
      activeMonths = 1
    } else {
      const span = Math.max(1, daysBetween(twoMonthsStart, oneMonthStart))
      activeMonths = 1 + daysBetween(earliest, oneMonthStart) / span
    }
  } else {
    windowStart = earliest
    activeMonths = 1
  }

  const windowMoves = extMoves.filter(m => m.date >= windowStart)
  const windowIncome = sum(
    windowMoves.filter(m => m.kind === 'income'),
    m => net(b, m),
  )
  ensure(windowIncome > 0, 'Se necesitan ingresos positivos en el historial reciente para proyectar.')

  const monthlyIncome = Math.round(windowIncome / activeMonths)
  ensure(monthlyIncome > 0, 'Se necesitan ingresos positivos en el historial reciente para proyectar.')

  const windowVariable = sum(
    windowMoves.filter(m => m.kind === 'expense' && !m.subscriptionId),
    m => net(b, m),
  )
  const monthlyVariable = Math.round(windowVariable / activeMonths)

  const scenarioList = scenarios ?? []
  const maxScenarioDate = addMonths(now, 60)
  const cancelDates = new Map<ID, Day>()

  for (const sc of scenarioList) {
    ensure(sc.name.trim().length > 0, 'El nombre de la simulación es obligatorio.')
    ensure(validDay(sc.date), 'La fecha de la simulación no es válida.')
    ensure(
      sc.date >= now && sc.date <= maxScenarioDate,
      'La fecha de la simulación debe estar entre hoy y un máximo de 60 meses.',
    )
    ensure(
      sc.mode === 'once' || sc.mode === 'monthly' || sc.mode === 'cancel',
      'El modo de simulación no es válido.',
    )
    if (sc.mode === 'cancel') {
      ensure(sc.amount === 0, 'Una cancelación simulada debe tener importe 0.')
      ensure(Boolean(sc.subscriptionId), 'Una cancelación simulada debe indicar la suscripción.')
      const sub = b.subscriptions.find(s => s.id === sc.subscriptionId)
      ensure(sub !== undefined && sub.active, 'Solo se puede simular la cancelación de una suscripción activa.')
      const prev = cancelDates.get(sub.id)
      if (!prev || sc.date < prev) cancelDates.set(sub.id, sc.date)
    } else {
      ensure(
        Number.isSafeInteger(sc.amount) && sc.amount !== 0,
        'El importe de la simulación debe ser un entero distinto de cero en céntimos.',
      )
    }
  }

  const simulatedBook: Book =
    cancelDates.size === 0
      ? b
      : {
          ...b,
          subscriptions: b.subscriptions.map(s => {
            const simCancel = cancelDates.get(s.id)
            if (!simCancel) return s
            const effectiveCancel = s.cancelOn && s.cancelOn < simCancel ? s.cancelOn : simCancel
            return {...s, cancelOn: effectiveCancel}
          }),
        }

  const closedBalances: Money[] = []
  for (let offset = -1; offset >= -6; offset--) {
    const range = period(b, now, offset)
    if (range.to >= now) continue
    if (range.from < earliest) break
    const periodNet = sum(
      extMoves.filter(m => m.date >= range.from && m.date <= range.to),
      m => external(b, m),
    )
    closedBalances.push(periodNet)
  }

  const hasRange = closedBalances.length >= 3
  let sigma = 0
  if (hasRange) {
    const mean = sum(closedBalances, x => x) / closedBalances.length
    const variance = sum(closedBalances, x => (x - mean) ** 2) / (closedBalances.length - 1)
    sigma = Math.sqrt(variance)
  }

  const startBalance = totalBalance(b)
  let baseBalance = startBalance
  let balance = startBalance
  let totalBaseSubs = 0
  const points: ProjectionPoint[] = []

  for (let i = 1; i <= months; i++) {
    const prevEnd = i === 1 ? now : addMonths(now, i - 1)
    const stepEnd = addMonths(now, i)
    const stepStart = i === 1 ? now : addDays(prevEnd, 1)

    const baseSubs = sum(schedule(b, stepStart, stepEnd), item => ownCost(item.sub))
    const simSubs =
      cancelDates.size === 0
        ? baseSubs
        : sum(schedule(simulatedBook, stepStart, stepEnd), item => ownCost(item.sub))
    totalBaseSubs += baseSubs

    let cashScenarios = 0
    for (const sc of scenarioList) {
      if (sc.mode === 'once') {
        if (sc.date >= stepStart && sc.date <= stepEnd) cashScenarios += sc.amount
      } else if (sc.mode === 'monthly') {
        if (stepEnd >= sc.date) cashScenarios += sc.amount
      }
    }

    const cancelSavings = baseSubs - simSubs
    const scenarioEffect = cashScenarios + cancelSavings

    baseBalance += monthlyIncome - monthlyVariable - baseSubs
    balance += monthlyIncome - monthlyVariable - baseSubs + scenarioEffect

    const point: ProjectionPoint = {
      month: i,
      date: stepEnd,
      balance,
      baseBalance,
      income: monthlyIncome,
      variable: monthlyVariable,
      subscriptions: simSubs,
      scenarioEffect,
    }
    if (hasRange) {
      const spread = Math.round(sigma * Math.sqrt(i))
      point.prudent = balance - spread
      point.optimistic = balance + spread
    }
    points.push(point)
  }

  let min: ProjectionExtreme = {month: points[0].month, date: points[0].date, balance: points[0].balance}
  let max: ProjectionExtreme = {month: points[0].month, date: points[0].date, balance: points[0].balance}
  for (const p of points) {
    if (p.balance < min.balance) min = {month: p.month, date: p.date, balance: p.balance}
    if (p.balance > max.balance) max = {month: p.month, date: p.date, balance: p.balance}
  }

  const avgMonthlySubs = Math.round(totalBaseSubs / months)
  const monthlyOutflow = monthlyVariable + avgMonthlySubs
  const lowThreshold =
    monthlyOutflow > 0 ? Math.round(monthlyOutflow * 0.5) : Math.round(monthlyIncome * 0.25)

  const lowMoments: ProjectionLowMoment[] = points
    .filter(p => p.balance <= 0 || p.balance < lowThreshold)
    .map(p => ({
      month: p.month,
      date: p.date,
      balance: p.balance,
      level: p.balance <= 0 ? 'deficit' : 'low',
    }))

  const lastPoint = points[points.length - 1]
  const result: ProjectionResult = {
    months,
    from: now,
    to: lastPoint.date,
    startBalance,
    finalBalance: lastPoint.balance,
    variation: lastPoint.balance - startBalance,
    baseFinalBalance: lastPoint.baseBalance,
    scenarioDelta: lastPoint.balance - lastPoint.baseBalance,
    monthlyIncome,
    monthlyVariable,
    hasRange,
    min,
    max,
    lowThreshold,
    lowMoments,
    points,
  }
  if (hasRange) {
    result.periodVariation = Math.round(sigma)
    result.prudentFinal = lastPoint.prudent
    result.optimisticFinal = lastPoint.optimistic
  }
  return result
}
