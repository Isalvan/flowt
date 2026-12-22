import type { Book, Compensation, Day, ID, Money, Movement } from './model'
import {
  addDays,
  daysBetween,
  ensure,
  isSalary,
  linked,
  net,
  norm,
  recentFirst,
  sum,
  today,
  uid,
} from './common'

export interface CompensationSuggestion {
  expense: Movement
  income: Movement
  amount: Money
  key: string
  reason: string
}

export interface DuplicateCandidate {
  a: Movement
  b: Movement
  key: string
  minutes?: number
}

export interface CompensationTarget {
  id: ID
  amount: Money
  person?: string
}

export interface CompensationSummary {
  assigned: Money
  pending: Money
  links: Compensation[]
}

const STOPWORDS = new Set([
  'abono',
  'banco',
  'bizum',
  'cargo',
  'casa',
  'compra',
  'con',
  'del',
  'devolucion',
  'eur',
  'euro',
  'euros',
  'gasto',
  'ingreso',
  'las',
  'los',
  'movimiento',
  'pago',
  'para',
  'por',
  'recibo',
  'reembolso',
  'refund',
  'reintegro',
  'tarjeta',
  'transferencia',
  'una',
  'uno',
])

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/
const BIZUM_RE = /\bbizum\b/
const REFUND_RE = /\b(devolucion|reembolso|reintegro|refund|cashback|abono|retorno)\b/

/** Clave canónica e independiente del orden para identificar una pareja de movimientos. */
export const pairKey = (a: ID, b: ID): string => (a < b ? `${a}|${b}` : `${b}|${a}`)

function tokenize(text: string): Set<string> {
  const words = norm(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
  return new Set(words)
}

function hasCleanSplit(expenseAmount: Money, incomeAmount: Money): boolean {
  if (incomeAmount <= 0 || incomeAmount >= expenseAmount) return false
  for (let n = 2; n <= 12; n++) {
    const share = Math.round(expenseAmount / n)
    if (Math.abs(incomeAmount - share) <= 2) return true
  }
  return false
}

function hasPhrase(haystack: string, phrase: string): boolean {
  if (phrase.length < 2) return false
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(haystack)
}

function toMinutes(time: string | undefined): number | undefined {
  if (!time) return undefined
  const match = TIME_RE.exec(time.trim())
  if (!match) return undefined
  return Number(match[1]) * 60 + Number(match[2])
}

/** Movimientos externos (gastos e ingresos) cuya categoría aún no está confirmada. */
export function pendingCategories(b: Book): Movement[] {
  return b.movements.filter((m) => !m.internal && (!m.confirmed || !m.categoryId))
}

/** Resumen de importes asignados y pendientes de compensación para un movimiento. */
export function compensationSummary(b: Book, movementId: ID): CompensationSummary {
  const movement = b.movements.find((m) => m.id === movementId)
  ensure(movement, 'No se ha encontrado el movimiento indicado.')
  const links = linked(b, movementId)
  const assigned = sum(links, (c) => c.amount)
  return {
    assigned,
    pending: Math.max(0, movement.amount - assigned),
    links,
  }
}

/**
 * Propone posibles parejas de reembolso/compensación por afinidad de fecha, importe y concepto.
 * Excluye movimientos internos, importes agotados, parejas ya vinculadas o descartadas y nóminas.
 * Incluye propuestas aunque la categoría de los movimientos ya esté confirmada.
 */
export function suggestions(b: Book): CompensationSuggestion[] {
  const dismissed = new Set(b.dismissedPairs)
  const existing = new Set(b.compensations.map((c) => pairKey(c.expenseId, c.incomeId)))

  const expenses = b.movements
    .filter((m) => m.kind === 'expense' && !m.internal)
    .map((m) => ({
      movement: m,
      remaining: net(b, m),
      tokens: tokenize([m.concept, m.merchant ?? '', m.ticket?.merchant ?? ''].join(' ')),
      merchantNorm: norm(m.merchant ?? m.ticket?.merchant ?? ''),
      ticketPeople: (m.ticket?.people ?? []).slice(1).map((p) => norm(p)).filter(Boolean),
    }))
    .filter((entry) => entry.remaining > 0)

  const incomes = b.movements
    .filter((m) => m.kind === 'income' && !m.internal && !isSalary(b, m))
    .map((m) => {
      const fullText = [m.concept, m.merchant ?? ''].join(' ')
      const normalized = norm(fullText)
      return {
        movement: m,
        remaining: net(b, m),
        normalized,
        tokens: tokenize(fullText),
        merchantNorm: norm(m.merchant ?? ''),
        isBizum: BIZUM_RE.test(normalized),
        isRefund: REFUND_RE.test(normalized),
      }
    })
    .filter((entry) => entry.remaining > 0)

  const ranked: { item: CompensationSuggestion; score: number; absDays: number }[] = []

  for (const exp of expenses) {
    for (const inc of incomes) {
      const key = pairKey(exp.movement.id, inc.movement.id)
      if (dismissed.has(key) || existing.has(key)) continue

      const days = daysBetween(exp.movement.date, inc.movement.date)
      if (days < -7 || days > 45) continue
      const absDays = Math.abs(days)

      let dateScore: number
      if (days >= 0 && days <= 3) dateScore = 25
      else if (days >= -3 && days < 0) dateScore = 20
      else if (days > 3 && days <= 14) dateScore = 20
      else if (days >= -7 && days < -3) dateScore = 15
      else if (days > 14 && days <= 30) dateScore = 15
      else dateScore = 10

      const exactAmount =
        inc.remaining === exp.remaining || inc.movement.amount === exp.movement.amount
      const cleanSplit =
        !exactAmount &&
        (hasCleanSplit(exp.remaining, inc.remaining) ||
          hasCleanSplit(exp.movement.amount, inc.remaining))
      const partial = !exactAmount && !cleanSplit && inc.remaining < exp.remaining

      let amountScore = 0
      if (exactAmount) amountScore = 45
      else if (cleanSplit) amountScore = 25
      else if (partial) amountScore = 10
      else amountScore = 5

      let sharedCount = 0
      for (const token of exp.tokens) {
        if (inc.tokens.has(token)) sharedCount++
      }
      const sameMerchant =
        exp.merchantNorm.length > 0 &&
        inc.merchantNorm.length > 0 &&
        (exp.merchantNorm === inc.merchantNorm ||
          exp.merchantNorm.includes(inc.merchantNorm) ||
          inc.merchantNorm.includes(exp.merchantNorm))
      const conceptMatch = sharedCount > 0 || sameMerchant

      const personMatch = exp.ticketPeople.some((person) => hasPhrase(inc.normalized, person))

      let textScore = 0
      if (conceptMatch) textScore += sharedCount >= 2 || sameMerchant ? 40 : 35
      if (personMatch) textScore += 25
      if (inc.isBizum && inc.remaining <= exp.remaining) textScore += 25
      else if (inc.isBizum) textScore += 10
      if (inc.isRefund) textScore += 15

      // Una sola palabra en común no convierte un ingreso mayor en una devolución.
      if (inc.remaining > exp.remaining && !exactAmount && !inc.isBizum && !inc.isRefund && !sameMerchant && sharedCount < 2) continue
      const score = dateScore + amountScore + textScore
      if (score < 60 || (!conceptMatch && !personMatch && !cleanSplit && !exactAmount)) continue

      const reasons: string[] = []
      if (exactAmount) reasons.push('mismo importe')
      else if (cleanSplit) reasons.push('importe proporcional')
      if (conceptMatch) reasons.push('concepto afín')
      if (personMatch) reasons.push('participante del ticket')
      if (inc.isBizum) reasons.push('Bizum')
      if (inc.isRefund) reasons.push('posible devolución')
      if (days === 0) reasons.push('mismo día')
      else if (absDays <= 3) reasons.push('fecha muy cercana')
      else reasons.push('fecha cercana')

      const reason = reasons.length
        ? reasons[0].charAt(0).toUpperCase() + reasons[0].slice(1) + (reasons.length > 1 ? ', ' + reasons.slice(1).join(', ') : '')
        : 'Afinidad de operación'

      ranked.push({
        score,
        absDays,
        item: {
          expense: exp.movement,
          income: inc.movement,
          amount: Math.min(exp.remaining, inc.remaining),
          key,
          reason,
        },
      })
    }
  }

  ranked.sort((x, y) => {
    if (y.score !== x.score) return y.score - x.score
    if (x.absDays !== y.absDays) return x.absDays - y.absDays
    const byDate = recentFirst(x.item.expense, y.item.expense)
    if (byDate !== 0) return byDate
    return x.item.key.localeCompare(y.item.key)
  })

  return ranked.map((entry) => entry.item)
}

/**
 * Detecta posibles cargos duplicados de los últimos 60 días por banco, concepto normalizado
 * e importe exacto al céntimo. Excluye suscripciones identificadas, apuntes del mismo correo
 * y parejas previamente descartadas.
 */
export function duplicates(b: Book, now?: Day): DuplicateCandidate[] {
  const refDay = now ?? today()
  const cutoff = addDays(refDay, -60)
  const dismissed = new Set(b.dismissedDuplicates)

  const candidates = b.movements.filter((m) => {
    if (m.kind !== 'expense' || m.internal || m.method !== 'bank') return false
    if (m.amount <= 0 || !norm(m.concept)) return false
    if (m.subscriptionId || m.source === 'subscription') return false
    return m.date >= cutoff && m.date <= refDay
  })

  const groups = new Map<string, Movement[]>()
  for (const m of candidates) {
    const groupKey = `${norm(m.bank ?? '')}|${norm(m.concept)}|${m.amount}`
    const list = groups.get(groupKey)
    if (list) list.push(m)
    else groups.set(groupKey, [m])
  }

  const found: DuplicateCandidate[] = []

  for (const list of groups.values()) {
    if (list.length < 2) continue

    const sorted = [...list].sort((x, y) => {
      const cmp = `${x.date}${x.time ?? ''}${x.createdAt}`.localeCompare(
        `${y.date}${y.time ?? ''}${y.createdAt}`,
      )
      return cmp !== 0 ? cmp : x.id.localeCompare(y.id)
    })

    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const first = sorted[i]
        const second = sorted[j]
        const key = pairKey(first.id, second.id)
        if (dismissed.has(key)) continue
        if (first.gmailId && second.gmailId && first.gmailId === second.gmailId) continue

        const minA = toMinutes(first.time)
        const minB = toMinutes(second.time)

        if (minA !== undefined && minB !== undefined) {
          const dayDiff = daysBetween(first.date, second.date)
          if (Math.abs(dayDiff) > 1) continue
          const diffMinutes = Math.abs(dayDiff * 1440 + (minB - minA))
          if (diffMinutes > 15) continue
          found.push({ a: first, b: second, key, minutes: diffMinutes })
        } else if (first.date === second.date) {
          found.push({ a: first, b: second, key })
        }
      }
    }
  }

  found.sort((x, y) => {
    const minX = x.minutes ?? Number.POSITIVE_INFINITY
    const minY = y.minutes ?? Number.POSITIVE_INFINITY
    if (minX !== minY) return minX - minY
    const byRecent = recentFirst(x.b, y.b)
    if (byRecent !== 0) return byRecent
    return x.key.localeCompare(y.key)
  })

  return found
}

/**
 * Reemplaza todos los vínculos de compensación de un movimiento.
 * Controla los límites disponibles del movimiento origen y de cada destino,
 * acumulando importes cuando un mismo destino aparece repetido en `targets`.
 */
export function setCompensations(
  b: Book,
  movementId: ID,
  targets: CompensationTarget[],
): void {
  const source = b.movements.find((m) => m.id === movementId)
  ensure(source, 'No se ha encontrado el movimiento indicado.')
  ensure(!source.internal, 'Los movimientos internos no pueden vincularse en compensaciones.')

  const byId = new Map<ID, Movement>(b.movements.map((m) => [m.id, m]))
  const kept = b.compensations.filter(
    (c) => c.expenseId !== source.id && c.incomeId !== source.id,
  )

  const usedOnOther = new Map<ID, Money>()
  for (const c of kept) {
    usedOnOther.set(c.expenseId, (usedOnOther.get(c.expenseId) ?? 0) + c.amount)
    usedOnOther.set(c.incomeId, (usedOnOther.get(c.incomeId) ?? 0) + c.amount)
  }

  let sourceTotal = 0
  const addedByTarget = new Map<ID, Money>()
  const normalizedTargets: { target: Movement; amount: Money; person?: string }[] = []

  for (const entry of targets) {
    ensure(
      Number.isSafeInteger(entry.amount) && entry.amount > 0,
      'El importe de cada compensación debe ser un entero positivo en céntimos.',
    )
    ensure(entry.id !== source.id, 'Un movimiento no puede compensarse consigo mismo.')

    const target = byId.get(entry.id)
    ensure(target, 'No se ha encontrado uno de los movimientos destino indicados.')
    ensure(!target.internal, 'No se puede compensar con un movimiento interno.')
    ensure(
      target.kind !== source.kind,
      'Solo se pueden vincular operaciones de signo contrario.',
    )

    sourceTotal += entry.amount
    addedByTarget.set(target.id, (addedByTarget.get(target.id) ?? 0) + entry.amount)

    const person = entry.person?.trim()
    normalizedTargets.push(
      person ? { target, amount: entry.amount, person } : { target, amount: entry.amount },
    )
  }

  ensure(
    sourceTotal <= source.amount,
    'El total asignado supera el importe disponible del movimiento.',
  )

  for (const [targetId, assigned] of addedByTarget) {
    const target = byId.get(targetId)!
    const available = target.amount - (usedOnOther.get(targetId) ?? 0)
    ensure(
      assigned <= available,
      `El importe asignado supera el disponible en "${target.concept}".`,
    )
  }

  const created: Compensation[] = normalizedTargets.map(({ target, amount, person }) => {
    const comp: Compensation =
      source.kind === 'expense'
        ? { id: uid(), expenseId: source.id, incomeId: target.id, amount }
        : { id: uid(), expenseId: target.id, incomeId: source.id, amount }
    return person ? { ...comp, person } : comp
  })

  b.compensations = [...kept, ...created]
}

/** Descarta de forma persistente una propuesta de compensación sin crear vínculos. */
export function dismissPair(b: Book, a: ID, c: ID): void {
  ensure(a !== c, 'Los identificadores de la pareja deben ser distintos.')
  const key = pairKey(a, c)
  if (!b.dismissedPairs.includes(key)) {
    b.dismissedPairs.push(key)
  }
}

/** Descarta de forma persistente un aviso de posible duplicado sin eliminar movimientos. */
export function dismissDuplicate(b: Book, a: ID, c: ID): void {
  ensure(a !== c, 'Los identificadores de la pareja deben ser distintos.')
  const key = pairKey(a, c)
  if (!b.dismissedDuplicates.includes(key)) {
    b.dismissedDuplicates.push(key)
  }
}

/**
 * Cuenta todas las revisiones pendientes: propuestas de compensación, gastos e ingresos
 * externos sin categoría confirmada y posibles cargos duplicados.
 */
export function reviewCount(b: Book, now?: Day): number {
  return suggestions(b).length + pendingCategories(b).length + duplicates(b, now).length
}
