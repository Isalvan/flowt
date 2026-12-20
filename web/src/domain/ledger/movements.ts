import type {
  Book,
  Day,
  Distribution,
  ExplicitRule,
  ID,
  Kind,
  Movement,
  Wallet,
} from '../model'
import {
  defaultWallet,
  ensure,
  isSalary,
  norm,
  uid,
  validDay,
} from '../common'
import {
  applyDistribution,
  cloneDistribution,
  distribute,
  explicitDistribution,
  revertDistribution,
  validateDistribution,
  validateRevertDistribution,
} from './distribution'
import { ensureCashWallet } from './wallets'

function resolveBankName(
  b: Book,
  rawBank: string | undefined,
  requiredWhenConfigured: boolean,
): string | undefined {
  const trimmed = rawBank?.trim() ?? ''
  if (requiredWhenConfigured && b.banks.length > 0) {
    ensure(
      trimmed.length > 0,
      'Debes elegir un banco para registrar una operación bancaria.',
    )
  }
  if (!trimmed) return undefined
  const key = norm(trimmed)
  const matched = b.banks.find((bank) => norm(bank.name) === key)
  return matched ? matched.name : trimmed
}

function validateCategory(
  b: Book,
  categoryId: ID | undefined,
  kind: Kind,
): void {
  if (categoryId === undefined) return
  const cat = b.categories.find((c) => c.id === categoryId)
  ensure(
    cat && (cat.kind === kind || cat.kind === 'both'),
    'La categoría seleccionada no es compatible con este tipo de movimiento.',
  )
}

function isCompatibleCategory(
  b: Book,
  categoryId: ID | undefined,
  kind: Kind,
): boolean {
  if (categoryId === undefined) return false
  const cat = b.categories.find((c) => c.id === categoryId)
  return Boolean(cat && (cat.kind === kind || cat.kind === 'both'))
}

function cloneMovementInput(
  input: Movement,
  concept: string,
  createdAt: string,
): Movement {
  return {
    ...input,
    concept,
    createdAt,
    ...(input.suggestion ? { suggestion: { ...input.suggestion } } : {}),
    ...(input.ticket
      ? {
          ticket: {
            ...input.ticket,
            people: [...input.ticket.people],
            lines: input.ticket.lines.map((l) => ({
              ...l,
              people: [...l.people],
            })),
          },
        }
      : {}),
  }
}

/**
 * Valida y registra un movimiento en el libro (req. 17-22).
 * - El identificador viene del caller y se impiden duplicados.
 * - En efectivo elimina cualquier banco asociado y crea/reactiva la cartera de efectivo si falta.
 * - En banco exige banco solo si `b.banks` no está vacío (salvo movimientos internos).
 * - En ingresos bancarios: cartera única si trae `walletId`, reparto explícito validado si trae
 *   `distribution`, o reparto automático (reconociendo nómina con `isSalary`) si no trae ninguno.
 * - En gastos externos permite saldo negativo; en retiradas y traspasos exige saldo suficiente.
 */
export function postMovement(b: Book, input: Movement): Movement {
  ensure(
    typeof input.id === 'string' && input.id.trim().length > 0,
    'El movimiento debe tener un identificador válido.',
  )
  ensure(
    !b.movements.some((m) => m.id === input.id),
    'Ya existe un movimiento registrado con ese identificador.',
  )
  ensure(
    input.kind === 'expense' || input.kind === 'income',
    'El tipo de movimiento debe ser gasto o ingreso.',
  )
  ensure(
    input.method === 'bank' || input.method === 'cash',
    'El medio de pago debe ser bancario o en efectivo.',
  )

  const concept = input.concept.trim()
  ensure(concept.length > 0, 'El concepto del movimiento es obligatorio.')
  ensure(
    Number.isSafeInteger(input.amount) && input.amount > 0,
    'El importe del movimiento debe ser positivo.',
  )
  ensure(validDay(input.date), 'La fecha del movimiento no es válida.')
  validateCategory(b, input.categoryId, input.kind)

  const createdAt = input.createdAt?.trim() || new Date().toISOString()
  const strictBalance =
    input.internal === 'withdrawal' || input.internal === 'transfer'

  // --- Movimientos en efectivo (req. 21) ---
  if (input.method === 'cash') {
    ensure(
      !input.bank?.trim(),
      'Los movimientos en efectivo no pueden tener banco asociado.',
    )
    ensure(
      !input.distribution,
      'Los movimientos en efectivo no admiten reparto bancario.',
    )

    let targetCash: Wallet | undefined
    if (input.walletId !== undefined) {
      const explicit = b.wallets.find((w) => w.id === input.walletId)
      ensure(
        explicit && explicit.active && explicit.kind === 'cash',
        'La cartera indicada para un movimiento en efectivo debe ser la cartera de efectivo activa.',
      )
      targetCash = explicit
    } else {
      targetCash = b.wallets.find((w) => w.kind === 'cash' && w.active)
    }

    if (input.kind === 'expense' && strictBalance) {
      const currentCashBalance = targetCash?.balance ?? 0
      ensure(
        currentCashBalance >= input.amount,
        'Saldo insuficiente en la cartera de efectivo.',
      )
    }

    const cash = targetCash ?? ensureCashWallet(b)
    if (input.kind === 'expense') {
      cash.balance -= input.amount
    } else {
      cash.balance += input.amount
    }

    const stored = cloneMovementInput(input, concept, createdAt)
    delete stored.bank
    delete stored.distribution
    stored.walletId = cash.id
    b.movements.push(stored)
    return stored
  }

  // --- Movimientos bancarios (req. 18-20) ---
  const resolvedBank = resolveBankName(b, input.bank, !input.internal)

  if (input.kind === 'expense') {
    ensure(
      !input.distribution,
      'Un gasto bancario no puede incluir reparto de ingresos.',
    )
    const wallet =
      input.walletId !== undefined
        ? b.wallets.find((w) => w.id === input.walletId)
        : defaultWallet(b)
    ensure(
      wallet &&
        wallet.active &&
        wallet.kind !== 'cash' &&
        wallet.kind !== 'internal',
      'Debes elegir una cartera bancaria activa para el gasto.',
    )
    if (strictBalance) {
      ensure(
        wallet.balance >= input.amount,
        'Saldo insuficiente en la cartera bancaria seleccionada.',
      )
    }

    wallet.balance -= input.amount

    const stored = cloneMovementInput(input, concept, createdAt)
    if (resolvedBank !== undefined) {
      stored.bank = resolvedBank
    } else {
      delete stored.bank
    }
    delete stored.distribution
    stored.walletId = wallet.id
    b.movements.push(stored)
    return stored
  }

  // Ingreso bancario.
  ensure(
    !(input.walletId && input.distribution),
    'Un ingreso bancario no puede indicar cartera única y reparto a la vez.',
  )

  const stored = cloneMovementInput(input, concept, createdAt)
  if (resolvedBank !== undefined) {
    stored.bank = resolvedBank
  } else {
    delete stored.bank
  }

  if (input.walletId !== undefined) {
    const wallet = b.wallets.find((w) => w.id === input.walletId)
    ensure(
      wallet &&
        wallet.active &&
        wallet.kind !== 'cash' &&
        wallet.kind !== 'internal',
      'La cartera de destino debe ser una cartera bancaria activa.',
    )
    wallet.balance += input.amount
    stored.walletId = wallet.id
    delete stored.distribution
    b.movements.push(stored)
    return stored
  }

  if (input.distribution !== undefined) {
    validateDistribution(b, input.amount, input.distribution)
    const dist = cloneDistribution(input.distribution)
    applyDistribution(b, dist)
    delete stored.walletId
    stored.distribution = dist
    b.movements.push(stored)
    return stored
  }

  // Reparto automático reconociendo nómina con isSalary.
  const salary = isSalary(b, stored)
  const dist = distribute(b, input.amount, input.date, salary)
  applyDistribution(b, dist)
  delete stored.walletId
  stored.distribution = dist
  b.movements.push(stored)
  return stored
}

/**
 * Registra una retirada como salida de una cartera bancaria y entrada en efectivo
 * por el mismo importe, vinculando ambos apuntes como internos (req. 22).
 */
export function withdraw(
  b: Book,
  walletId: string,
  amount: number,
  date: Day,
  bank?: string,
): void {
  ensure(
    Number.isSafeInteger(amount) && amount > 0,
    'El importe de la retirada debe ser positivo.',
  )
  ensure(validDay(date), 'La fecha de la retirada no es válida.')

  const src = b.wallets.find((w) => w.id === walletId)
  ensure(
    src && src.active && src.kind === 'bank',
    'La cartera de origen debe ser una cartera bancaria activa.',
  )
  ensure(
    src.balance >= amount,
    'Saldo insuficiente en la cartera bancaria para realizar la retirada.',
  )

  const resolvedBank = resolveBankName(b, bank, false)
  const cash = ensureCashWallet(b)
  const outId = uid()
  const inId = uid()
  const createdAt = new Date().toISOString()

  const outflow: Movement = {
    id: outId,
    kind: 'expense',
    amount,
    date,
    createdAt,
    concept: 'Retirada de efectivo',
    ...(resolvedBank !== undefined ? { bank: resolvedBank } : {}),
    walletId: src.id,
    method: 'bank',
    source: 'transfer',
    internal: 'withdrawal',
    pairId: inId,
  }

  const inflow: Movement = {
    id: inId,
    kind: 'income',
    amount,
    date,
    createdAt,
    concept: 'Retirada de efectivo',
    walletId: cash.id,
    method: 'cash',
    source: 'transfer',
    internal: 'withdrawal',
    pairId: outId,
  }

  src.balance -= amount
  cash.balance += amount
  b.movements.push(outflow, inflow)
}

/**
 * Reasigna un gasto bancario externo a otra cartera válida (req. 35).
 * Impide el cambio si la cartera anterior ya no está activa (evita pérdida de saldo).
 */
export function reassignExpense(b: Book, id: ID, walletId: ID): void {
  const m = b.movements.find((x) => x.id === id)
  ensure(m, 'No se encontró el movimiento indicado.')
  ensure(m.kind === 'expense', 'Solo se pueden reasignar gastos.')
  ensure(m.method === 'bank', 'Solo se pueden reasignar gastos bancarios.')
  ensure(!m.internal, 'No se pueden reasignar movimientos internos.')
  ensure(m.walletId, 'El gasto no tiene una cartera de origen asignada.')

  const prev = b.wallets.find((w) => w.id === m.walletId)
  ensure(
    prev && prev.active,
    'La cartera anterior ya no está activa; reasignar el gasto provocaría pérdida de saldo.',
  )

  const next = b.wallets.find((w) => w.id === walletId)
  ensure(
    next && next.active && next.kind !== 'cash' && next.kind !== 'internal',
    'La cartera de destino debe ser una cartera bancaria activa.',
  )

  if (prev.id === next.id) return

  prev.balance += m.amount
  next.balance -= m.amount
  m.walletId = next.id
}

/**
 * Convierte un ingreso en gasto o un gasto en ingreso (req. 36-38).
 * - Invierte el signo revirtiendo el efecto original (incluidas deudas y extras).
 * - En nuevo gasto usa `walletId` (o la cartera por defecto).
 * - En nuevo ingreso bancario usa `rules` (reparto explícito), `walletId` (destino único)
 *   o reparto automático con límites y deudas vigentes.
 * - Retira compensaciones incompatibles y limpia categorías incompatibles.
 */
export function convertMovement(
  b: Book,
  id: ID,
  walletId?: ID,
  rules?: ExplicitRule[],
): Movement {
  const m = b.movements.find((x) => x.id === id)
  ensure(m, 'No se encontró el movimiento indicado.')
  ensure(!m.internal, 'No se pueden convertir movimientos internos.')

  const nextKind: Kind = m.kind === 'expense' ? 'income' : 'expense'
  const keepCategory = isCompatibleCategory(b, m.categoryId, nextKind)
  const nextCategoryId = keepCategory ? m.categoryId : undefined

  if (m.kind === 'income') {
    // --- Ingreso -> Gasto (req. 36) ---
    ensure(
      rules === undefined || rules.length === 0,
      'Un gasto no admite reglas de reparto de ingresos.',
    )

    let origWallet: Wallet | undefined
    if (m.distribution) {
      validateRevertDistribution(b, m.distribution)
    } else {
      origWallet = b.wallets.find((w) => w.id === m.walletId)
      ensure(
        origWallet && origWallet.active,
        'La cartera original del ingreso ya no está activa.',
      )
    }

    let target: Wallet | undefined
    if (m.method === 'cash') {
      if (walletId !== undefined) {
        const w = b.wallets.find((x) => x.id === walletId)
        ensure(
          w && w.active && w.kind === 'cash',
          'La cartera de destino debe ser la cartera de efectivo activa.',
        )
        target = w
      }
    } else {
      target =
        walletId !== undefined
          ? b.wallets.find((x) => x.id === walletId)
          : defaultWallet(b)
      ensure(
        target &&
          target.active &&
          target.kind !== 'cash' &&
          target.kind !== 'internal',
        'Debes elegir una cartera bancaria activa para el gasto.',
      )
    }

    // Revertir ingreso original.
    if (m.distribution) {
      revertDistribution(b, m.distribution)
    } else if (origWallet) {
      origWallet.balance -= m.amount
    }

    // Cargar nuevo gasto.
    const expenseWallet =
      m.method === 'cash' ? (target ?? ensureCashWallet(b)) : target!
    expenseWallet.balance -= m.amount

    m.kind = 'expense'
    m.walletId = expenseWallet.id
    delete m.distribution
    if (!keepCategory) {
      delete m.categoryId
      delete m.confirmed
    }

    b.compensations = b.compensations.filter(
      (c) => c.incomeId !== m.id && c.expenseId !== m.id,
    )
    return m
  }

  // --- Gasto -> Ingreso (req. 37-38) ---
  ensure(
    !(walletId !== undefined && rules !== undefined),
    'No puedes indicar cartera única y reglas de reparto a la vez.',
  )

  const origWallet = b.wallets.find((w) => w.id === m.walletId)
  ensure(
    origWallet && origWallet.active,
    'La cartera original del gasto ya no está activa.',
  )

  if (m.method === 'cash') {
    ensure(
      rules === undefined,
      'Un ingreso en efectivo no admite reparto bancario.',
    )
    let cashTarget: Wallet | undefined
    if (walletId !== undefined) {
      const w = b.wallets.find((x) => x.id === walletId)
      ensure(
        w && w.active && w.kind === 'cash',
        'La cartera de destino debe ser la cartera de efectivo activa.',
      )
      cashTarget = w
    }

    origWallet.balance += m.amount
    const cash = cashTarget ?? ensureCashWallet(b)
    cash.balance += m.amount

    m.kind = 'income'
    m.walletId = cash.id
    delete m.distribution
    if (!keepCategory) {
      delete m.categoryId
      delete m.confirmed
    }
    b.compensations = b.compensations.filter(
      (c) => c.incomeId !== m.id && c.expenseId !== m.id,
    )
    return m
  }

  // Gasto bancario -> Ingreso bancario.
  if (rules !== undefined) {
    const dist = explicitDistribution(b, m.amount, rules)
    origWallet.balance += m.amount
    applyDistribution(b, dist)

    m.kind = 'income'
    delete m.walletId
    m.distribution = dist
  } else if (walletId !== undefined) {
    const target = b.wallets.find((x) => x.id === walletId)
    ensure(
      target &&
        target.active &&
        target.kind !== 'cash' &&
        target.kind !== 'internal',
      'La cartera de destino debe ser una cartera bancaria activa.',
    )
    origWallet.balance += m.amount
    target.balance += m.amount

    m.kind = 'income'
    m.walletId = target.id
    delete m.distribution
  } else {
    // Reparto automático tras devolver el cargo original (req. 37).
    const salaryCandidate: Movement = { ...m, kind: 'income' }
    if (nextCategoryId !== undefined) {
      salaryCandidate.categoryId = nextCategoryId
    } else {
      delete salaryCandidate.categoryId
    }
    const salary = isSalary(b, salaryCandidate)

    origWallet.balance += m.amount
    let dist: Distribution
    try {
      dist = distribute(b, m.amount, m.date, salary)
    } catch (err) {
      origWallet.balance -= m.amount
      throw err
    }
    applyDistribution(b, dist)

    m.kind = 'income'
    delete m.walletId
    m.distribution = dist
  }

  if (!keepCategory) {
    delete m.categoryId
    delete m.confirmed
  }

  b.compensations = b.compensations.filter(
    (c) => c.incomeId !== m.id && c.expenseId !== m.id,
  )
  return m
}

/**
 * Elimina un movimiento y revierte su efecto sobre saldos, reparto, deudas amortizadas,
 * aportaciones extra, compensaciones vinculadas y parejas de retiradas internas (req. 49-50).
 */
export function removeMovement(b: Book, id: ID): void {
  const m = b.movements.find((x) => x.id === id)
  ensure(m, 'No se encontró el movimiento indicado.')

  const targets: Movement[] = [m]

  if (m.internal === 'withdrawal') {
    ensure(
      m.pairId,
      'Falta la referencia al apunte vinculado de la retirada y no se puede revertir.',
    )
    const pair = b.movements.find((x) => x.id === m.pairId)
    ensure(
      pair && pair.id !== m.id && pair.internal === 'withdrawal' && pair.pairId === m.id &&
        pair.kind !== m.kind && pair.method !== m.method && pair.amount === m.amount,
      'Falta el apunte vinculado de la retirada y no se puede revertir.',
    )
    targets.push(pair)
  } else if (m.pairId) {
    const pair = b.movements.find((x) => x.id === m.pairId)
    ensure(
      pair && pair.pairId === m.id,
      'Falta el apunte vinculado del movimiento y no se puede revertir.',
    )
    targets.push(pair)
  }

  // Validar disponibilidad de todas las carteras y deudas antes de mutar.
  for (const t of targets) {
    if (t.kind === 'income' && t.distribution) {
      validateRevertDistribution(b, t.distribution)
    } else {
      const w = b.wallets.find((x) => x.id === t.walletId)
      ensure(
        w && w.active,
        'Falta alguna cartera activa necesaria para revertir el movimiento.',
      )
    }
  }

  // Revertir todos los apuntes implicados.
  for (const t of targets) {
    if (t.kind === 'expense') {
      const w = b.wallets.find((x) => x.id === t.walletId)
      if (w) w.balance += t.amount
    } else if (t.distribution) {
      revertDistribution(b, t.distribution)
    } else {
      const w = b.wallets.find((x) => x.id === t.walletId)
      if (w) w.balance -= t.amount
    }
  }

  const removedIds = new Set<ID>(targets.map((t) => t.id))
  b.movements = b.movements.filter((x) => !removedIds.has(x.id))
  b.compensations = b.compensations.filter(
    (c) => !removedIds.has(c.expenseId) && !removedIds.has(c.incomeId),
  )
}
