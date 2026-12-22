import type { Bank, Book, Day, ID, Kind, Money, Movement } from './model'
import { active, daysBetween, ensure, norm, pad, signed, sum, today, uid, validDay, ymd } from './common'

export interface BankEstimate {
  balance?: Money
  age?: number
  count: number
  since: number
}

export interface ReconciliationSummary {
  banks: Money
  wallets: Money
  difference?: Money
}

export interface ReconcilePreview {
  walletId: ID
  currentBalance: Money
  difference: Money
  newBalance: Money
}

const MAX_BANK_NAME = 40
const MIN_REFERENCE_BALANCE: Money = -100_000_000 // -1.000.000,00 €
const MAX_REFERENCE_BALANCE: Money = 10_000_000_000 // 100.000.000,00 €
const STALE_REFERENCE_DAYS = 30

const ISO_WITH_ZONE_RE =
  /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,9})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

function localIsoNow(): string {
  const d = new Date()
  const offsetMinutes = -d.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMinutes)
  const hh = pad(Math.floor(abs / 60))
  const mm = pad(abs % 60)
  return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${hh}:${mm}`
}

function isIsoWithZone(value: string): boolean {
  const match = ISO_WITH_ZONE_RE.exec(value)
  if (!match) return false
  return validDay(match[1]) && !Number.isNaN(Date.parse(value))
}

function referenceDay(isoAt: string): Day {
  const match = ISO_WITH_ZONE_RE.exec(isoAt)
  if (match && validDay(match[1])) return match[1]
  return ymd(new Date(Date.parse(isoAt)))
}

function isAfterReference(movement: Movement, refAt: string): boolean {
  const refMs = Date.parse(refAt)
  const match = ISO_WITH_ZONE_RE.exec(refAt)
  if (!match) {
    const createdMs = Date.parse(movement.createdAt)
    return !Number.isNaN(createdMs) && createdMs > refMs
  }

  const refDay = match[1]
  const refZone = match[5]

  if (movement.date > refDay) return true
  if (movement.date < refDay) return false

  const time = movement.time?.trim()
  if (time && TIME_RE.test(time)) {
    const movMs = Date.parse(`${movement.date}T${time}:00${refZone}`)
    return !Number.isNaN(movMs) && movMs > refMs
  }

  const createdMs = Date.parse(movement.createdAt)
  return !Number.isNaN(createdMs) && createdMs > refMs
}

function bankMovements(b: Book, bank: Bank): Movement[] {
  const key = norm(bank.name)
  if (!key) return []
  return b.movements.filter((m) => {
    if (m.method === 'cash') return false
    if (m.internal && m.internal !== 'withdrawal') return false
    return norm(m.bank ?? '') === key
  })
}

/**
 * Añade una entidad bancaria de 1 a 40 caracteres evitando duplicados
 * por diferencias de mayúsculas, espacios o tildes.
 */
export function addBank(b: Book, name: string): Bank {
  const clean = name.trim()
  ensure(
    clean.length >= 1 && clean.length <= MAX_BANK_NAME,
    'El nombre del banco debe tener entre 1 y 40 caracteres.',
  )

  const key = norm(clean)
  ensure(
    !b.banks.some((existing) => norm(existing.name) === key),
    `Ya existe un banco registrado con el nombre "${clean}".`,
  )

  const bank: Bank = { id: uid(), name: clean }
  b.banks.push(bank)
  return bank
}

/** Elimina una entidad bancaria configurada sin borrar sus movimientos asociados. */
export function removeBank(b: Book, bankId: ID): void {
  const idx = b.banks.findIndex((bank) => bank.id === bankId)
  ensure(idx !== -1, 'No se ha encontrado el banco indicado.')
  b.banks.splice(idx, 1)
}

/**
 * Devuelve los movimientos sin banco asignado, excluyendo los movimientos internos
 * y las operaciones en efectivo.
 */
export function withoutBank(b: Book): Movement[] {
  return b.movements.filter(
    (m) => !m.internal && m.method !== 'cash' && norm(m.bank ?? '') === '',
  )
}

/** Asigna en bloque todos los movimientos sin banco a la entidad elegida. */
export function assignBank(b: Book, bankId: ID): void {
  const bank = b.banks.find((x) => x.id === bankId)
  ensure(bank, 'No se ha encontrado el banco indicado.')

  for (const movement of withoutBank(b)) {
    movement.bank = bank.name
  }
}

/**
 * Estima el saldo actual de un banco a partir de su última referencia real,
 * sumando ingresos y restando cargos posteriores. Para operaciones del mismo día
 * sin hora registrada, utiliza `createdAt`.
 */
export function estimate(b: Book, bank: Bank, now?: Day): BankEstimate {
  const moves = bankMovements(b, bank)
  const count = moves.length

  if (!bank.reference) {
    return { count, since: 0 }
  }

  const after = moves.filter((m) => isAfterReference(m, bank.reference!.at))
  const balance = bank.reference.balance + sum(after, (m) => signed(m))
  const refDay = referenceDay(bank.reference.at)
  const age = Math.max(0, daysBetween(refDay, now ?? today()))

  return {
    balance,
    age,
    count,
    since: after.length,
  }
}

/** Indica si la anotación de saldo de referencia supera los 30 días de antigüedad. */
export function isStaleReference(est: BankEstimate): boolean {
  return est.age !== undefined && est.age > STALE_REFERENCE_DAYS
}

/**
 * Anota o renueva el saldo real de un banco en céntimos (entre -1.000.000 y 100.000.000 €)
 * con marca temporal ISO con zona horaria. Al renovar, guarda la diferencia respecto
 * a la estimación anterior.
 */
export function setReference(
  b: Book,
  bankId: ID,
  balance: Money,
  at?: string,
): void {
  const bank = b.banks.find((x) => x.id === bankId)
  ensure(bank, 'No se ha encontrado el banco indicado.')

  ensure(
    Number.isSafeInteger(balance) &&
      balance >= MIN_REFERENCE_BALANCE &&
      balance <= MAX_REFERENCE_BALANCE,
    'El saldo real del banco debe estar entre -1.000.000 € y 100.000.000 €.',
  )

  const isoAt = at ?? localIsoNow()
  ensure(
    isIsoWithZone(isoAt),
    'La fecha y hora de la anotación debe estar en formato ISO con zona horaria.',
  )

  let difference: Money | undefined
  if (bank.reference) {
    const oldRef = bank.reference
    const moves = bankMovements(b, bank)
    const oldMs = Date.parse(oldRef.at)
    const newMs = Date.parse(isoAt)
    const relevant =
      newMs >= oldMs
        ? moves.filter(
            (m) => isAfterReference(m, oldRef.at) && !isAfterReference(m, isoAt),
          )
        : moves.filter((m) => isAfterReference(m, oldRef.at))
    const previousEstimate = oldRef.balance + sum(relevant, (m) => signed(m))
    difference = balance - previousEstimate
  }

  bank.reference =
    difference === undefined
      ? { balance, at: isoAt }
      : { balance, at: isoAt, difference }
}

/**
 * Compara la suma estimada de los bancos configurados con la suma de las carteras
 * activas excluyendo el efectivo. Solo calcula `difference` cuando todos los bancos
 * tienen saldo de referencia.
 */
export function reconciliation(b: Book, now?: Day): ReconciliationSummary {
  const wallets = sum(
    active(b).filter((w) => w.kind !== 'cash'),
    (w) => w.balance,
  )

  const estimates = b.banks.map((bank) => estimate(b, bank, now))
  const banks = sum(estimates, (e) => e.balance ?? 0)
  const allReferenced =
    b.banks.length > 0 && b.banks.every((bank) => bank.reference !== undefined)

  if (!allReferenced) {
    return { banks, wallets }
  }

  return {
    banks,
    wallets,
    difference: banks - wallets,
  }
}

/** Anticipa el resultado de cuadrar la diferencia bancaria contra una cartera elegida. */
export function previewReconcile(
  b: Book,
  walletId: ID,
  now?: Day,
): ReconcilePreview {
  const rec = reconciliation(b, now)
  ensure(
    rec.difference !== undefined,
    'Todos los bancos deben tener un saldo de referencia antes de cuadrar.',
  )
  ensure(rec.difference !== 0, 'No existe diferencia que cuadrar entre bancos y carteras.')

  const wallet = b.wallets.find((w) => w.id === walletId)
  ensure(wallet, 'No se ha encontrado la cartera indicada.')
  ensure(wallet.active, 'La cartera elegida para el ajuste debe estar activa.')
  ensure(
    wallet.kind !== 'cash',
    'No se puede cuadrar la diferencia bancaria con una cartera de efectivo.',
  )

  return {
    walletId: wallet.id,
    currentBalance: wallet.balance,
    difference: rec.difference,
    newBalance: wallet.balance + rec.difference,
  }
}

/**
 * Cuadra una diferencia distinta de cero entre bancos y carteras aplicando el ajuste
 * sobre una cartera activa que no sea de efectivo y registrando un movimiento interno.
 */
export function reconcile(b: Book, walletId: ID, now?: Day): Movement {
  const preview = previewReconcile(b, walletId, now)
  const wallet = b.wallets.find((w) => w.id === walletId)!

  const kind: Kind = preview.difference > 0 ? 'income' : 'expense'
  const movement: Movement = {
    id: uid(),
    kind,
    amount: Math.abs(preview.difference),
    date: now ?? today(),
    createdAt: localIsoNow(),
    concept: 'Ajuste de conciliación bancaria',
    walletId: wallet.id,
    method: 'bank',
    source: 'adjustment',
    internal: 'adjustment',
    confirmed: true,
  }

  wallet.balance = preview.newBalance
  b.movements.push(movement)
  return movement
}
