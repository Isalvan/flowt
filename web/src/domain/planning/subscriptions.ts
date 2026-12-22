import type {Book, Day, ID, Money, Movement, Subscription, Wallet} from '../model'
import {
  addDays,
  addMonths,
  daysBetween,
  ensure,
  isSalary,
  median,
  monthEnd,
  net,
  norm,
  pad,
  recentFirst,
  shareOf,
  sum,
  today,
  uid,
  validDay,
} from '../common'

export interface ScheduledCharge {
  sub: Subscription
  date: Day
  amount: Money
}

export interface UpcomingCharge extends ScheduledCharge {
  days: number
}

export interface UpcomingSummary {
  items: UpcomingCharge[]
  monthPending: Money
}

export interface DetectedService {
  key: string
  name: string
  amount: Money
  months: string[]
  last: Movement
}

export interface PriceAlert {
  sub: Subscription
  movement: Movement
  monthlyDelta: Money
  annualDelta: Money
}

export interface PriceUpdateResult {
  subscription: Subscription
  reviewOwnCost: boolean
}

export interface SubscriptionItemSummary {
  sub: Subscription
  monthly: Money
  annual: Money
  ownMonthly: Money
  ownAnnual: Money
  sharedRecovery: Money
  sharedMonthly: Money
  sharedAnnual: Money
  weight: number
  ownWeight: number
}

export interface SubscriptionsSummary {
  items: SubscriptionItemSummary[]
  activeCount: number
  inactiveCount: number
  totalMonthly: Money
  totalAnnual: Money
  ownMonthly: Money
  ownAnnual: Money
  sharedSavingsMonthly: Money
  sharedSavingsAnnual: Money
  usualMonthlyIncome?: Money
  incomeShare?: number
  ownIncomeShare?: number
  monthlyReserve: Money
  accumulated: Money
}

const VALID_INTERVALS = new Set<number>([1, 3, 6, 12])

/** Parte propia que asume la persona usuaria en cada cuota (íntegra si no es compartida). */
export const ownCost = (s: Subscription): Money => s.own ?? s.amount

/** Importe a recuperar de las demás personas por cuota en una suscripción compartida. */
export const sharedRecovery = (s: Subscription): Money => Math.max(0, s.amount - ownCost(s))

/** Coste mensual equivalente en céntimos enteros. Con `own = true` usa la parte propia. */
export function monthly(s: Subscription, own = false): Money {
  const base = own ? ownCost(s) : s.amount
  return Math.round(base / s.interval)
}

/** Coste anual equivalente en céntimos enteros. Con `own = true` usa la parte propia. */
export function annual(s: Subscription, own = false): Money {
  const base = own ? ownCost(s) : s.amount
  return base * (12 / s.interval)
}

/** Próxima fecha de cobro inclusive desde `from`, respetando actividad, frecuencia y baja programada. */
export function nextDue(s: Subscription, from: Day): Day | undefined {
  ensure(validDay(from), 'La fecha de consulta no es válida.')
  ensure(validDay(s.start), 'La fecha de inicio de la suscripción no es válida.')
  ensure(
    VALID_INTERVALS.has(s.interval),
    'La frecuencia de la suscripción no es válida.',
  )
  if (!s.active) return undefined
  if (s.cancelOn && from >= s.cancelOn) return undefined

  const anchorDay = Number(s.start.slice(-2))
  let candidate: Day
  if (s.start >= from) {
    candidate = s.start
  } else {
    const startYear = Number(s.start.slice(0, 4))
    const startMonth = Number(s.start.slice(5, 7))
    const fromYear = Number(from.slice(0, 4))
    const fromMonth = Number(from.slice(5, 7))
    const monthsDiff = (fromYear - startYear) * 12 + (fromMonth - startMonth)
    let steps = Math.max(0, Math.floor(monthsDiff / s.interval))
    candidate = addMonths(s.start, steps * s.interval, anchorDay)
    while (candidate < from) {
      steps += 1
      candidate = addMonths(s.start, steps * s.interval, anchorDay)
    }
  }

  if (s.cancelOn && candidate >= s.cancelOn) return undefined
  return candidate
}

function findSubscriptionsWallet(b: Book): Wallet | undefined {
  return b.wallets.find(w => w.kind === 'subscriptions')
}

/** Calcula la reserva mensual necesaria para la cartera automática de suscripciones (Req 84). */
export function subscriptionReserve(b: Book): Money {
  const subsWallet = findSubscriptionsWallet(b)
  const subsWalletId = subsWallet?.id
  return sum(
    b.subscriptions.filter(s => s.active && (!s.walletId || (subsWalletId !== undefined && s.walletId === subsWalletId))),
    s => monthly(s, true),
  )
}

function syncReserve(b: Book): void {
  const reserve = subscriptionReserve(b)
  let wallet = findSubscriptionsWallet(b)
  if (!wallet) {
    if (reserve <= 0) return
    const nextPriority = b.wallets.reduce((max, w) => Math.max(max, w.priority), 0) + 1
    wallet = {
      id: uid(),
      name: 'Suscripciones',
      kind: 'subscriptions',
      active: true,
      balance: 0,
      color: '#6366f1',
      icon: 'Repeat',
      rule: {type: 'fixed', value: reserve},
      priority: nextPriority,
    }
    b.wallets.push(wallet)
    return
  }

  wallet.rule = {type: 'fixed', value: reserve}
  if (reserve > 0 && !wallet.active) wallet.active = true
}

/** Crea, actualiza, activa o pausa una suscripción validando todos sus campos y sincronizando la reserva. */
export function saveSubscription(b: Book, sub: Subscription): void {
  const name = sub.name.trim()
  ensure(name.length > 0, 'El nombre de la suscripción es obligatorio.')
  ensure(
    Number.isSafeInteger(sub.amount) && sub.amount > 0,
    'El importe de la suscripción debe ser un entero positivo en céntimos.',
  )
  if (sub.own !== undefined) {
    ensure(
      Number.isSafeInteger(sub.own) && sub.own >= 0 && sub.own <= sub.amount,
      'La parte propia debe ser un entero entre 0 y el importe total.',
    )
  }
  ensure(validDay(sub.start), 'La fecha del primer o próximo cobro no es válida.')
  ensure(
    VALID_INTERVALS.has(sub.interval),
    'La frecuencia debe ser mensual, trimestral, semestral o anual.',
  )
  const categoryId = sub.categoryId.trim()
  ensure(categoryId.length > 0, 'La categoría de la suscripción es obligatoria.')
  const category = b.categories.find(c => c.id === categoryId)
  ensure(category,"La categoría elegida ya no existe.")
  if (category) {
    ensure(
      category.kind === 'expense' || category.kind === 'both',
      'La categoría de la suscripción debe ser compatible con gastos.',
    )
  }
  const walletId = sub.walletId?.trim() || undefined
  if (walletId !== undefined) {
    const wallet = b.wallets.find(w => w.id === walletId)
    ensure(wallet !== undefined, 'La cartera indicada para la suscripción no existe.')
    ensure(wallet.kind !== 'internal', 'No se puede asignar una suscripción a una cartera interna.')
    if (sub.active) {
      ensure(wallet.active, 'La cartera asignada a una suscripción activa debe estar activa.')
    }
  }
  const cancelOn = sub.cancelOn?.trim() || undefined
  if (cancelOn !== undefined) {
    ensure(validDay(cancelOn), 'La fecha de baja programada no es válida.')
  }

  const normalized: Subscription = {
    ...sub,
    id: sub.id.trim() || uid(),
    name,
    categoryId,
    walletId,
    cancelOn,
  }
  if (normalized.own === undefined) delete normalized.own
  if (normalized.walletId === undefined) delete normalized.walletId
  if (normalized.cancelOn === undefined) delete normalized.cancelOn

  const index = b.subscriptions.findIndex(s => s.id === normalized.id)
  if (index >= 0) b.subscriptions[index] = normalized
  else b.subscriptions.push(normalized)

  syncReserve(b)
}

/** Elimina una suscripción por identificador y recalcula la reserva de suscripciones. */
export function deleteSubscription(b: Book, id: ID): void {
  const index = b.subscriptions.findIndex(s => s.id === id)
  ensure(index >= 0, 'No se ha encontrado la suscripción a eliminar.')
  b.subscriptions.splice(index, 1)
  syncReserve(b)
}

/** Primer vencimiento sin un gasto registrado, incluso si ya se cobró hoy. */
export function nextUnpaid(b:Book,sub:Subscription,now:Day=today()){
  const days=new Set(b.movements.filter(m=>!m.internal&&m.subscriptionId===sub.id&&m.kind==='expense'&&m.date>=now).map(m=>m.date))
  let due=nextDue(sub,now)
  while(due&&days.has(due))due=nextDue(sub,addDays(due,1))
  return due
}

/** Programa la baja de una suscripción activa para su próximo cobro y devuelve dicha fecha (Req 80). */
export function scheduleCancel(b: Book, id: ID, now: Day = today()): Day {
  ensure(validDay(now), 'La fecha de referencia no es válida.')
  const sub = b.subscriptions.find(s => s.id === id)
  ensure(sub !== undefined, 'No se ha encontrado la suscripción.')
  ensure(sub.active, 'Solo se puede programar la baja de una suscripción activa.')
  const due = nextUnpaid(b,{...sub, cancelOn: undefined},now)
  ensure(due !== undefined, 'No se ha podido calcular el próximo cobro para programar la baja.')
  sub.cancelOn = due
  return due
}

/** Deshace una baja programada antes de que venza (Req 80). */
export function undoCancel(b: Book, id: ID): void {
  const sub = b.subscriptions.find(s => s.id === id)
  ensure(sub !== undefined, 'No se ha encontrado la suscripción.')
  ensure(sub.cancelOn !== undefined, 'La suscripción no tiene ninguna baja programada.')
  delete sub.cancelOn
}

/** Retira las suscripciones cuya baja ha vencido y actualiza/crea la cartera automática de suscripciones. */
export function syncSubscriptions(b: Book, now: Day = today()): void {
  ensure(validDay(now), 'La fecha de referencia no es válida.')
  b.subscriptions = b.subscriptions.filter(s => !(s.cancelOn && s.cancelOn <= now))
  syncReserve(b)
}

/** Lista los cobros previstos en [from, to] (coste íntegro), omitiendo cargos ya registrados ese mismo día. */
export function schedule(b: Book, from: Day, to: Day): ScheduledCharge[] {
  ensure(validDay(from), 'La fecha inicial no es válida.')
  ensure(validDay(to), 'La fecha final no es válida.')
  if (from > to) return []

  const recorded = new Set<string>()
  for (const m of b.movements) {
    if (m.subscriptionId && m.kind === 'expense' && !m.internal && m.date >= from && m.date <= to) {
      recorded.add(`${m.subscriptionId}|${m.date}`)
    }
  }

  const items: ScheduledCharge[] = []
  for (const sub of b.subscriptions) {
    if (!sub.active) continue
    let due = nextDue(sub, from)
    while (due !== undefined && due <= to) {
      if (!recorded.has(`${sub.id}|${due}`)) {
        items.push({sub, date: due, amount: sub.amount})
      }
      due = nextDue(sub, addDays(due, 1))
    }
  }

  items.sort(
    (a, c) =>
      a.date.localeCompare(c.date) ||
      norm(a.sub.name).localeCompare(norm(c.sub.name)) ||
      a.sub.id.localeCompare(c.sub.id),
  )
  return items
}

/** Consulta los próximos cobros con días restantes y el total pendiente del mes natural en curso (Req 89). */
export function upcomingCharges(b: Book, now: Day = today(), to?: Day): UpcomingSummary {
  ensure(validDay(now), 'La fecha de referencia no es válida.')
  const end = to ?? monthEnd(now)
  ensure(validDay(end), 'La fecha límite no es válida.')

  const items: UpcomingCharge[] = schedule(b, now, end).map(item => ({
    ...item,
    days: daysBetween(now, item.date),
  }))
  const monthPending = sum(schedule(b, now, monthEnd(now)), item => item.amount)
  return {items, monthPending}
}

function estimateUsualMonthlyIncome(b: Book, now: Day): Money | undefined {
  const recentSalaries = b.movements
    .filter(m => isSalary(b, m) && m.date <= now && daysBetween(m.date, now) <= 190)
    .sort(recentFirst)
    .slice(0, 6)
  if (recentSalaries.length > 0) {
    const med = Math.round(median(recentSalaries.map(m => net(b, m))))
    if (med > 0) return med
  }

  const externalIncomes = b.movements.filter(m => m.kind === 'income' && !m.internal && m.date <= now)
  if (externalIncomes.length === 0) return undefined

  const allExternal = b.movements.filter(m => !m.internal && m.date <= now)
  let earliest = allExternal[0].date
  for (const m of allExternal) {
    if (m.date < earliest) earliest = m.date
  }
  const spanDays = Math.min(90, daysBetween(earliest, now) + 1)
  if (spanDays < 28) return undefined

  const cutoff = addDays(now, -(spanDays - 1))
  const windowIncome = sum(
    externalIncomes.filter(m => m.date >= cutoff),
    m => net(b, m),
  )
  if (windowIncome <= 0) return undefined
  return Math.round((windowIncome * 30) / spanDays)
}

/** Resumen de suscripciones filtrable por categoría: conteos, costes íntegro/propio, pesos y reserva (Req 82-84). */
export function subscriptionsSummary(
  b: Book,
  options?: {categoryId?: string; now?: Day},
): SubscriptionsSummary {
  const ref = options?.now ?? today()
  ensure(validDay(ref), 'La fecha de referencia no es válida.')
  const filterCat = options?.categoryId?.trim() || undefined

  const filtered = filterCat
    ? b.subscriptions.filter(s => s.categoryId === filterCat)
    : b.subscriptions

  const activeSubs = filtered.filter(s => s.active)
  const inactiveCount = filtered.length - activeSubs.length

  const sortedActive = [...activeSubs].sort(
    (a, c) => annual(c) - annual(a) || norm(a.name).localeCompare(norm(c.name)) || a.id.localeCompare(c.id),
  )

  const totalAnnual = sum(sortedActive, s => annual(s))
  const totalMonthly = sum(sortedActive, s => monthly(s))
  const ownAnnual = sum(sortedActive, s => annual(s, true))
  const ownMonthly = sum(sortedActive, s => monthly(s, true))

  const items: SubscriptionItemSummary[] = sortedActive.map(sub => {
    const mFull = monthly(sub)
    const aFull = annual(sub)
    const mOwn = monthly(sub, true)
    const aOwn = annual(sub, true)
    return {
      sub,
      monthly: mFull,
      annual: aFull,
      ownMonthly: mOwn,
      ownAnnual: aOwn,
      sharedRecovery: sharedRecovery(sub),
      sharedMonthly: Math.max(0, mFull - mOwn),
      sharedAnnual: Math.max(0, aFull - aOwn),
      weight: shareOf(aFull, totalAnnual),
      ownWeight: shareOf(aOwn, ownAnnual),
    }
  })

  const usualMonthlyIncome = estimateUsualMonthlyIncome(b, ref)
  const subsWallet = findSubscriptionsWallet(b)
  const result: SubscriptionsSummary = {
    items,
    activeCount: activeSubs.length,
    inactiveCount,
    totalMonthly,
    totalAnnual,
    ownMonthly,
    ownAnnual,
    sharedSavingsMonthly: Math.max(0, totalMonthly - ownMonthly),
    sharedSavingsAnnual: Math.max(0, totalAnnual - ownAnnual),
    monthlyReserve: subscriptionReserve(b),
    accumulated: subsWallet?.balance ?? 0,
  }
  if (usualMonthlyIncome !== undefined) {
    result.usualMonthlyIncome = usualMonthlyIncome
    result.incomeShare = shareOf(totalMonthly, usualMonthlyIncome)
    result.ownIncomeShare = shareOf(ownMonthly, usualMonthlyIncome)
  }
  return result
}

function prevYearMonth(ym: string): string {
  const year = Number(ym.slice(0, 4))
  const month = Number(ym.slice(5, 7))
  return month === 1 ? `${year - 1}-12` : `${year}-${pad(month - 1)}`
}

/** Detecta posibles suscripciones recurrentes entre gastos bancarios sin vincular (Req 85-86). */
export function detectServices(b: Book, now: Day = today()): DetectedService[] {
  ensure(validDay(now), 'La fecha de referencia no es válida.')

  const dismissed = new Set(b.dismissedServices.map(norm))
  const groups = new Map<string, Movement[]>()

  for (const m of b.movements) {
    if (m.kind !== 'expense' || m.internal || m.method !== 'bank' || m.subscriptionId) continue
    if (m.amount <= 0 || m.date > now) continue
    const rawName = (m.merchant?.trim() || m.concept.trim())
    const key = norm(rawName)
    if (!key || dismissed.has(key)) continue
    const list = groups.get(key)
    if (list) list.push(m)
    else groups.set(key, [m])
  }

  const detected: DetectedService[] = []

  for (const [key, list] of groups.entries()) {
    const sorted = [...list].sort(recentFirst)
    const last = sorted[0]
    const age = daysBetween(last.date, now)
    if (age < 0 || age > 45) continue

    const byMonth = new Map<string, Movement[]>()
    for (const m of list) {
      const ym = m.date.slice(0, 7)
      const bucket = byMonth.get(ym)
      if (bucket) bucket.push(m)
      else byMonth.set(ym, [m])
    }

    let cursor = last.date.slice(0, 7)
    const runMovements: Movement[] = []
    const runMonths: string[] = []

    while (true) {
      const bucket = byMonth.get(cursor)
      if (!bucket || bucket.length !== 1) break
      runMonths.push(cursor)
      runMovements.push(bucket[0])
      cursor = prevYearMonth(cursor)
    }

    if (runMonths.length < 3) continue

    const amounts = runMovements.map(m => m.amount)
    const med = median(amounts)
    const tolerance = Math.max(100, med * 0.15)
    const withinTolerance = amounts.every(a => Math.abs(a - med) <= tolerance + 1e-9)
    if (!withinTolerance) continue

    runMonths.reverse()
    detected.push({
      key,
      name: last.merchant?.trim() || last.concept.trim(),
      amount: Math.round(med),
      months: runMonths,
      last,
    })
  }

  detected.sort(
    (a, c) =>
      c.last.date.localeCompare(a.last.date) ||
      c.amount - a.amount ||
      a.key.localeCompare(c.key),
  )
  return detected
}

/** Los cargos originales no cambian de cartera ni de importe al aceptar la recurrencia. */
export function acceptService(b:Book,key:string,sub:Subscription,link:boolean,now:Day=today()){
  const detected=detectServices(b,now).find(item=>item.key===key)
  ensure(detected,'Esta sugerencia ya no está disponible.')
  ensure(sub.id&&!b.subscriptions.some(s=>s.id===sub.id),'La suscripción ya se ha registrado.')
  saveSubscription(b,sub)
  if(link){
    const periods=new Set(detected.months)
    for(const m of b.movements){
      if(!m.internal&&m.kind==='expense'&&m.method==='bank'&&!m.subscriptionId&&m.date<=now&&periods.has(m.date.slice(0,7))&&norm(m.merchant?.trim()||m.concept)===key)m.subscriptionId=sub.id
    }
  }else dismissService(b,key)
}

/** Descarta de forma persistente una sugerencia de servicio detectado (Req 86). */
export function dismissService(b: Book, key: string): void {
  const normalized = norm(key)
  ensure(normalized.length > 0, 'La clave del servicio a descartar es obligatoria.')
  if (!b.dismissedServices.some(k => norm(k) === normalized)) {
    b.dismissedServices.push(normalized)
  }
}

/** Detecta subidas de precio en suscripciones activas cuyo último cargo supera cuota en >0,50 € y >2 % (Req 87-88). */
export function priceAlerts(b: Book): PriceAlert[] {
  const ignored = new Set(b.ignoredPrices)
  const latestBySub = new Map<ID, Movement>()

  for (const m of b.movements) {
    if (!m.subscriptionId || m.kind !== 'expense' || m.internal) continue
    const prev = latestBySub.get(m.subscriptionId)
    if (!prev || recentFirst(m, prev) < 0) {
      latestBySub.set(m.subscriptionId, m)
    }
  }

  const alerts: PriceAlert[] = []
  for (const sub of b.subscriptions) {
    if (!sub.active) continue
    const last = latestBySub.get(sub.id)
    if (!last || ignored.has(last.id)) continue

    const diff = last.amount - sub.amount
    if (diff > 50 && diff * 50 > sub.amount) {
      alerts.push({
        sub,
        movement: last,
        monthlyDelta: Math.round(diff / sub.interval),
        annualDelta: diff * (12 / sub.interval),
      })
    }
  }

  alerts.sort(
    (a, c) =>
      c.annualDelta - a.annualDelta ||
      c.movement.date.localeCompare(a.movement.date) ||
      norm(a.sub.name).localeCompare(norm(c.sub.name)),
  )
  return alerts
}

/** Ignora una alerta de subida concreta por ID de movimiento (Req 88). */
export function ignorePriceAlert(b: Book, movementId: ID): void {
  const id = movementId.trim()
  ensure(id.length > 0, 'El identificador del movimiento es obligatorio.')
  if (!b.ignoredPrices.includes(id)) {
    b.ignoredPrices.push(id)
  }
}

/** Actualiza la cuota de una suscripción tras una subida conservando la parte propia y avisando si conviene revisarla (Req 88). */
export function applyPriceUpdate(b: Book, subscriptionId: ID, newAmount: Money): PriceUpdateResult {
  const sub = b.subscriptions.find(s => s.id === subscriptionId)
  ensure(sub !== undefined, 'No se ha encontrado la suscripción.')
  ensure(
    Number.isSafeInteger(newAmount) && newAmount > 0,
    'La nueva cuota debe ser un entero positivo en céntimos.',
  )
  if (sub.own !== undefined) {
    ensure(
      sub.own <= newAmount,
      'La nueva cuota no puede ser inferior a la parte propia actual.',
    )
  }

  sub.amount = newAmount
  syncReserve(b)
  return {
    subscription: sub,
    reviewOwnCost: sub.own !== undefined,
  }
}
