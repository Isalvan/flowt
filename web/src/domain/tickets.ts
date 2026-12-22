import type { Book, Day, ID, Money, Movement, Ticket } from './model'
import { daysBetween, ensure, linked, norm, recentFirst, sum, today, validDay } from './common'

export interface TicketShare {
  name: string
  amount: Money
}

export interface TicketDifference {
  linesTotal: Money
  difference: Money
  warn: boolean
}

export interface TicketPaymentStatus {
  name: string
  amount: Money
  paid: Money
  pending: Money
}

const MAX_TEXT_LENGTH = 120
const MAX_PERSON_LENGTH = 40
const MAX_PEOPLE = 12
const MAX_TICKET_TOTAL: Money = 1_000_000 // 10.000,00 en la moneda del ticket
const MAX_MATCH_DAYS = 3
const MAX_MATCH_CENTS: Money = 1
const LINES_WARN_THRESHOLD: Money = 5

function formatMoney(amount: Money, currency: string): string {
  const sign = amount < 0 ? '-' : ''
  const abs = Math.abs(amount)
  const units = Math.floor(abs / 100)
  const cents = String(abs % 100).padStart(2, '0')
  const code = currency.trim().toUpperCase()
  const symbol = code === 'EUR' ? '€' : code || '€'
  return `${sign}${units},${cents} ${symbol}`
}

function tokenizeMerchant(text: string): Set<string> {
  return new Set(
    norm(text)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3),
  )
}

function merchantAffinity(ticketMerchant: string, movement: Movement): number {
  const target = norm(ticketMerchant)
  if (!target) return 0

  const movMerchant = norm(movement.merchant ?? '')
  const movConcept = norm(movement.concept)

  if (movMerchant === target || movConcept === target) return 3
  if (
    (movMerchant && (movMerchant.includes(target) || target.includes(movMerchant))) ||
    movConcept.includes(target) ||
    (movConcept.length >= 3 && target.includes(movConcept))
  ) {
    return 2
  }

  const ticketTokens = tokenizeMerchant(target)
  const movTokens = tokenizeMerchant(`${movMerchant} ${movConcept}`)
  for (const token of ticketTokens) {
    if (movTokens.has(token)) return 1
  }
  return 0
}

/**
 * Valida comercio, fecha, total, moneda, líneas y participantes de un ticket.
 * Lanza Error con mensaje accionable en español si incumple alguna regla.
 */
export function validateTicket(ticket: Ticket, now?: Day): void {
  const merchant = ticket.merchant.trim()
  ensure(
    merchant.length >= 1 && merchant.length <= MAX_TEXT_LENGTH,
    'El comercio del ticket debe tener entre 1 y 120 caracteres.',
  )

  ensure(validDay(ticket.date), 'La fecha del ticket no es válida.')
  const refDay = now ?? today()
  ensure(ticket.date <= refDay, 'La fecha del ticket no puede ser futura.')

  ensure(
    Number.isSafeInteger(ticket.total) &&
      ticket.total > 0 &&
      ticket.total <= MAX_TICKET_TOTAL,
    'El total del ticket debe ser positivo y no superar 10.000 en la moneda del ticket.',
  )

  ensure(ticket.currency.trim().length > 0, 'Indica la moneda del ticket.')

  const seenPeople = new Set<string>()
  if (ticket.people.length > 0) {
    ensure(
      ticket.people.length <= MAX_PEOPLE,
      'Un ticket puede repartirse entre un máximo de 12 participantes.',
    )
    for (const rawName of ticket.people) {
      const clean = rawName.trim()
      ensure(
        clean.length >= 1 && clean.length <= MAX_PERSON_LENGTH,
        'Cada participante debe tener un nombre de 1 a 40 caracteres.',
      )
      const key = norm(clean)
      ensure(!seenPeople.has(key), `El participante "${clean}" está duplicado en el ticket.`)
      seenPeople.add(key)
    }
  }

  for (const line of ticket.lines) {
    const desc = line.description.trim()
    ensure(
      desc.length >= 1 && desc.length <= MAX_TEXT_LENGTH,
      'La descripción de cada línea debe tener entre 1 y 120 caracteres.',
    )
    ensure(
      Number.isSafeInteger(line.amount) && line.amount > 0,
      'El importe de cada línea debe ser un entero positivo en céntimos.',
    )
    if (ticket.people.length > 0) {
      for (const assigned of line.people) {
        const key = norm(assigned)
        ensure(
          seenPeople.has(key),
          `La línea "${desc}" hace referencia a un participante no incluido en el ticket.`,
        )
      }
    }
  }
}

/**
 * Calcula la diferencia entre el total del ticket y la suma de sus líneas,
 * indicando si debe mostrarse aviso (> 5 céntimos).
 */
export function ticketDifference(ticket: Ticket): TicketDifference {
  const linesTotal = sum(ticket.lines, (l) => l.amount)
  const difference = ticket.total - linesTotal
  return {
    linesTotal,
    difference,
    warn: ticket.lines.length > 0 && Math.abs(difference) > LINES_WARN_THRESHOLD,
  }
}

/**
 * Busca el gasto externo sin ticket más afín en un rango de hasta 3 días
 * y 1 céntimo de diferencia. Prioriza coincidencia de comercio y después
 * la fecha más cercana.
 */
export function ticketMatch(b: Book, ticket: Ticket): Movement | undefined {
  const candidates = b.movements
    .filter((m) => {
      if (m.kind !== 'expense' || m.internal || m.ticket) return false
      const dayDiff = Math.abs(daysBetween(m.date, ticket.date))
      if (dayDiff > MAX_MATCH_DAYS) return false
      const amountDiff = Math.abs(m.amount - ticket.total)
      return amountDiff <= MAX_MATCH_CENTS
    })
    .map((m) => ({
      movement: m,
      affinity: merchantAffinity(ticket.merchant, m),
      dayDiff: Math.abs(daysBetween(m.date, ticket.date)),
      amountDiff: Math.abs(m.amount - ticket.total),
    }))

  if (candidates.length === 0) return undefined

  candidates.sort((x, y) => {
    if (y.affinity !== x.affinity) return y.affinity - x.affinity
    if (x.dayDiff !== y.dayDiff) return x.dayDiff - y.dayDiff
    if (x.amountDiff !== y.amountDiff) return x.amountDiff - y.amountDiff
    return recentFirst(x.movement, y.movement)
  })

  return candidates[0].movement
}

/**
 * Reparte el importe del ticket entre sus participantes con redondeo exacto
 * al céntimo (método del resto mayor). Devuelve lista vacía si no se divide.
 */
export function splitTicket(ticket: Ticket): TicketShare[] {
  const count = ticket.people.length
  if (count === 0) return []

  if (ticket.total <= 0) {
    return ticket.people.map((name) => ({ name: name.trim(), amount: 0 }))
  }

  const indexByNorm = new Map<string, number>()
  ticket.people.forEach((name, idx) => {
    indexByNorm.set(norm(name), idx)
  })

  const raw = new Array<number>(count).fill(0)
  const linesTotal = sum(ticket.lines, (l) => l.amount)

  if (ticket.lines.length === 0 || linesTotal <= 0) {
    const equal = ticket.total / count
    for (let i = 0; i < count; i++) raw[i] = equal
  } else {
    for (const line of ticket.lines) {
      const uniqueIndices = new Set<number>()
      for (const person of line.people) {
        const idx = indexByNorm.get(norm(person))
        if (idx !== undefined) uniqueIndices.add(idx)
      }
      const assigned =
        uniqueIndices.size > 0
          ? [...uniqueIndices]
          : Array.from({ length: count }, (_, idx) => idx)

      const piece = line.amount / assigned.length
      for (const idx of assigned) {
        raw[idx] += piece
      }
    }

    if (linesTotal !== ticket.total) {
      const factor = ticket.total / linesTotal
      for (let i = 0; i < count; i++) {
        raw[i] *= factor
      }
    }
  }

  const floors = raw.map((v) => Math.max(0, Math.floor(v)))
  const fracs = raw.map((v, i) => v - floors[i])
  const remainder = ticket.total - sum(floors, (v) => v)

  if (remainder > 0) {
    const order = Array.from({ length: count }, (_, idx) => idx).sort((a, b) => {
      const diff = fracs[b] - fracs[a]
      return Math.abs(diff) > 1e-12 ? diff : a - b
    })
    for (let k = 0; k < remainder; k++) {
      floors[order[k % count]] += 1
    }
  } else if (remainder < 0) {
    const order = Array.from({ length: count }, (_, idx) => idx).sort((a, b) => {
      const diff = fracs[a] - fracs[b]
      return Math.abs(diff) > 1e-12 ? diff : b - a
    })
    let toRemove = -remainder
    for (const idx of order) {
      if (toRemove <= 0) break
      if (floors[idx] > 0) {
        floors[idx] -= 1
        toRemove -= 1
      }
    }
  }

  return ticket.people.map((name, idx) => ({
    name: name.trim(),
    amount: floors[idx],
  }))
}

/** Genera el texto compartible del ticket con comercio, fecha, reparto y total. */
export function ticketText(ticket: Ticket): string {
  const shares = splitTicket(ticket)
  const lines: string[] = [`${ticket.merchant.trim()} (${ticket.date})`]

  if (shares.length > 0) {
    for (const share of shares) {
      lines.push(`- ${share.name}: ${formatMoney(share.amount, ticket.currency)}`)
    }
  }

  lines.push(`Total: ${formatMoney(ticket.total, ticket.currency)}`)
  return lines.join('\n')
}

/**
 * Consulta desde un gasto con ticket cuánto corresponde a cada participante
 * y cuánto se ha recibido ya mediante las compensaciones vinculadas.
 */
export function ticketPayments(b: Book, movementId: ID): TicketPaymentStatus[] {
  const movement = b.movements.find((m) => m.id === movementId)
  ensure(movement, 'No se ha encontrado el gasto indicado.')
  if (!movement.ticket) return []

  const shares = splitTicket(movement.ticket)
  if (shares.length === 0) return []

  const comps = linked(b, movement.id)
  const paidByNorm = new Map<string, Money>()
  for (const c of comps) {
    if (!c.person) continue
    const key = norm(c.person)
    paidByNorm.set(key, (paidByNorm.get(key) ?? 0) + c.amount)
  }

  return shares.map((share) => {
    const paid = paidByNorm.get(norm(share.name)) ?? 0
    return {
      name: share.name,
      amount: share.amount,
      paid,
      pending: Math.max(0, share.amount - paid),
    }
  })
}
