import type {
  AllocationRule,
  Book,
  ID,
  Money,
  Wallet,
} from '../model'
import {
  active,
  availableGoal,
  bankWallets,
  defaultWallet,
  ensure,
  sum,
  today,
  uid,
} from '../common'
import {
  MAX_PERCENT_BPS,
  activePercentTotal,
  applyDistribution,
  distribute,
} from './distribution'

export interface TransferResult {
  excess: number
  remainderId?: ID
}

export interface WalletStatus {
  id: ID
  name: string
  balance: Money
  rule: AllocationRule
  extra?: { amount: Money; months: number[] }
  goal?: Money
  cap: boolean
  progress?: number
  remainingToGoal?: Money
  reached: boolean
}

export interface DebtInfo {
  borrowerId: ID
  lenderId: ID
  lenderName: string
  lenderActive: boolean
  amount: Money
  installment?: Money
  mode: 'installment' | 'contributions'
  canReverse: boolean
}

export interface RetireImpact {
  walletId: ID
  balance: Money
  debt?: {
    lenderId: ID
    lenderName: string
    amount: Money
    installment?: Money
  }
  debtCancelledLoss: Money
  affectedCategoryIds: ID[]
  affectedSubscriptionIds: ID[]
  affectedMinimumWalletIds: ID[]
  isReferenceWallet: boolean
}

/** Banco propuesto por defecto para operaciones bancarias (req. 18). */
export const defaultBank = (b: Book): string | undefined => b.banks[0]?.name

/** Cartera propuesta por defecto para gastos bancarios (req. 19). */
export const defaultExpenseWallet = (b: Book): Wallet | undefined =>
  defaultWallet(b)

/** Carteras inactivas disponibles para consultar o restaurar (req. 66). */
export const inactiveWallets = (b: Book): Wallet[] =>
  b.wallets.filter((w) => !w.active)

/** Resumen de estado y progreso hacia objetivo de una cartera (req. 57). */
export function walletStatus(w: Wallet): WalletStatus {
  const hasGoal = w.goal !== undefined && w.goal > 0
  return {
    id: w.id,
    name: w.name,
    balance: w.balance,
    rule: { ...w.rule },
    ...(w.extra
      ? { extra: { amount: w.extra.amount, months: [...w.extra.months] } }
      : {}),
    ...(hasGoal ? { goal: w.goal } : {}),
    cap: Boolean(w.cap && hasGoal),
    ...(hasGoal
      ? {
          progress: Math.max(0, Math.min(1, w.balance / w.goal!)),
          remainingToGoal: Math.max(0, w.goal! - w.balance),
        }
      : {}),
    reached: hasGoal ? w.balance >= w.goal! : false,
  }
}

/** Consulta la deuda activa de una cartera y la disponibilidad de su prestamista (req. 62). */
export function debtInfo(b: Book, walletId: ID): DebtInfo | undefined {
  const w = b.wallets.find((x) => x.id === walletId)
  if (!w?.debt || w.debt.amount <= 0) return undefined
  const lender = b.wallets.find((x) => x.id === w.debt!.lenderId)
  const lenderActive = Boolean(lender?.active)
  return {
    borrowerId: w.id,
    lenderId: w.debt.lenderId,
    lenderName: lender?.name ?? 'Cartera retirada',
    lenderActive,
    amount: w.debt.amount,
    ...(w.debt.installment !== undefined
      ? { installment: w.debt.installment }
      : {}),
    mode:
      w.debt.installment && w.debt.installment > 0
        ? 'installment'
        : 'contributions',
    canReverse: w.active && lenderActive,
  }
}

/** Calcula el impacto de retirar una cartera sin mutar el libro (req. 64-65). */
export function retireImpact(
  b: Book,
  id: ID,
  assumeDebtId?: ID,
): RetireImpact {
  const w = b.wallets.find((x) => x.id === id)
  ensure(w, 'No se encontró la cartera indicada.')
  const debt =
    w.debt && w.debt.amount > 0
      ? {
          lenderId: w.debt.lenderId,
          lenderName:
            b.wallets.find((x) => x.id === w.debt!.lenderId)?.name ??
            'Cartera retirada',
          amount: w.debt.amount,
          ...(w.debt.installment !== undefined
            ? { installment: w.debt.installment }
            : {}),
        }
      : undefined
  const debtCancelledLoss =
    debt && assumeDebtId === debt.lenderId ? debt.amount : 0

  return {
    walletId: w.id,
    balance: w.balance,
    ...(debt ? { debt } : {}),
    debtCancelledLoss,
    affectedCategoryIds: b.categories
      .filter((c) => c.walletId === w.id)
      .map((c) => c.id),
    affectedSubscriptionIds: b.subscriptions
      .filter((s) => s.walletId === w.id)
      .map((s) => s.id),
    affectedMinimumWalletIds: b.wallets
      .filter((o) => o.id !== w.id && o.minimum?.lenderId === w.id)
      .map((o) => o.id),
    isReferenceWallet: b.settings.reference === w.id,
  }
}

/** Obtiene la cartera de efectivo activa, la reactiva si estaba inactiva o la crea (req. 21). */
export function ensureCashWallet(b: Book): Wallet {
  const activeCash = b.wallets.find((w) => w.kind === 'cash' && w.active)
  if (activeCash) return activeCash

  const inactiveCash = b.wallets.find((w) => w.kind === 'cash' && !w.active)
  if (inactiveCash) {
    inactiveCash.active = true
    return inactiveCash
  }

  const cash: Wallet = {
    id: uid(),
    name: 'Efectivo',
    kind: 'cash',
    active: true,
    balance: 0,
    color: '#4a89e3',
    icon: 'Banknote',
    rule: { type: 'none', value: 0 },
    priority: 999,
  }
  b.wallets.push(cash)
  return cash
}

/**
 * Crea o actualiza una cartera por ID (req. 52, 54, 55, 56, 60).
 * Conserva saldo, deuda y estado activo de una cartera existente, impide cambiar
 * reglas especiales y desmarca automáticamente la anterior principal/remanente.
 */
export function saveWallet(b: Book, wallet: Wallet): void {
  ensure(
    typeof wallet.id === 'string' && wallet.id.trim().length > 0,
    'La cartera debe tener un identificador válido.',
  )
  const name = wallet.name.trim()
  ensure(name.length > 0, 'El nombre de la cartera es obligatorio.')
  ensure(
    Number.isSafeInteger(wallet.priority),
    'La prioridad de la cartera debe ser un número entero.',
  )

  const existing = b.wallets.find((w) => w.id === wallet.id)
  if (existing) {
    ensure(
      wallet.kind === existing.kind,
      'No se puede cambiar el tipo de una cartera existente.',
    )
  } else {
    ensure(
      Number.isSafeInteger(wallet.balance),
      'El saldo inicial de la cartera debe ser un entero en céntimos.',
    )
  }

  const isActive = existing ? existing.active : Boolean(wallet.active)
  const isSpecialNoRule =
    wallet.kind === 'cash' || wallet.kind === 'internal'
  const isSubscriptions = wallet.kind === 'subscriptions'

  // Reglas especiales (efectivo, interna y suscripciones).
  if (isSpecialNoRule) {
    ensure(
      wallet.rule.type === 'none' && wallet.rule.value === 0,
      'Las carteras de efectivo o internas no admiten reglas de aportación.',
    )
    ensure(
      !wallet.main && !wallet.remainder,
      'Las carteras de efectivo o internas no pueden ser principal ni remanente.',
    )
    ensure(
      !wallet.extra,
      'Las carteras de efectivo o internas no admiten aportaciones extra.',
    )
    ensure(
      !wallet.minimum,
      'Las carteras de efectivo o internas no admiten saldo mínimo con préstamo.',
    )
  } else if (isSubscriptions) {
    if (existing) {
      ensure(
        wallet.rule.type === existing.rule.type &&
          wallet.rule.value === existing.rule.value,
        'No se puede modificar manualmente la regla de aportación de la cartera de suscripciones.',
      )
    } else {
      ensure(
        wallet.rule.type === 'none' ||
          (wallet.rule.type === 'fixed' &&
            Number.isSafeInteger(wallet.rule.value) &&
            wallet.rule.value >= 0),
        'La cartera de suscripciones solo admite regla fija no negativa o sin regla.',
      )
    }
    ensure(
      !wallet.main && !wallet.remainder,
      'La cartera de suscripciones no puede ser principal ni remanente.',
    )
    ensure(
      !wallet.extra,
      'La cartera de suscripciones no admite aportaciones extra.',
    )
  } else {
    // Cartera bancaria estándar.
    if (wallet.rule.type === 'none') {
      ensure(
        Number.isSafeInteger(wallet.rule.value) && wallet.rule.value >= 0,
        'El valor de la regla de aportación no es válido.',
      )
    } else if (wallet.rule.type === 'fixed') {
      ensure(
        Number.isSafeInteger(wallet.rule.value) && wallet.rule.value > 0,
        'La aportación fija debe ser un importe positivo.',
      )
    } else if (wallet.rule.type === 'percent') {
      ensure(
        Number.isSafeInteger(wallet.rule.value) &&
          wallet.rule.value > 0 &&
          wallet.rule.value <= MAX_PERCENT_BPS,
        'El porcentaje debe estar entre 0,01 % y 100 %.',
      )
    } else {
      ensure(false, 'Tipo de regla de aportación no válido.')
    }
  }

  if (!isActive) {
    ensure(
      !wallet.main && !wallet.remainder,
      'Una cartera inactiva no puede marcarse como principal ni como remanente.',
    )
  }

  // Objetivo y tope (req. 55).
  if (wallet.goal !== undefined) {
    ensure(
      Number.isSafeInteger(wallet.goal) && wallet.goal > 0,
      'El objetivo de ahorro debe ser un importe positivo.',
    )
  }
  if (wallet.cap) {
    ensure(
      wallet.goal !== undefined && wallet.goal > 0,
      'Para activar el tope es necesario definir un objetivo de ahorro.',
    )
  }

  // Aportación extra (req. 56).
  let normalizedExtra: { amount: Money; months: number[] } | undefined
  if (wallet.extra !== undefined) {
    ensure(
      wallet.kind === 'bank',
      'Solo las carteras bancarias admiten aportaciones extra.',
    )
    ensure(
      Number.isSafeInteger(wallet.extra.amount) && wallet.extra.amount > 0,
      'La aportación extra debe ser un importe positivo.',
    )
    ensure(
      Array.isArray(wallet.extra.months) && wallet.extra.months.length > 0,
      'Debes seleccionar al menos un mes para la aportación extra.',
    )
    for (const m of wallet.extra.months) {
      ensure(
        Number.isSafeInteger(m) && m >= 1 && m <= 12,
        'Los meses de la aportación extra deben estar entre 1 y 12.',
      )
    }
    normalizedExtra = {
      amount: wallet.extra.amount,
      months: [...new Set(wallet.extra.months)].sort((a, c) => a - c),
    }
  }

  // Saldo mínimo y prestamista (req. 60).
  let normalizedMinimum: { amount: Money; lenderId?: ID } | undefined
  if (wallet.minimum !== undefined) {
    ensure(
      Number.isSafeInteger(wallet.minimum.amount) && wallet.minimum.amount > 0,
      'El saldo mínimo debe ser un importe positivo.',
    )
    if (wallet.minimum.lenderId !== undefined) {
      ensure(
        wallet.minimum.lenderId !== wallet.id,
        'Una cartera no puede ser su propia prestamista.',
      )
      const lender = b.wallets.find((w) => w.id === wallet.minimum!.lenderId)
      ensure(
        lender &&
          lender.active &&
          lender.kind !== 'cash' &&
          lender.kind !== 'internal',
        'La cartera prestamista seleccionada no está disponible.',
      )
      normalizedMinimum = {
        amount: wallet.minimum.amount,
        lenderId: lender.id,
      }
    } else {
      normalizedMinimum = { amount: wallet.minimum.amount }
    }
  }

  const normalizedRule: AllocationRule =
    wallet.rule.type === 'none'
      ? { type: 'none', value: 0 }
      : { type: wallet.rule.type, value: wallet.rule.value }

  // Validar deuda si se crea cartera nueva con deuda explícita.
  let preservedDebt = existing?.debt ? { ...existing.debt } : undefined
  if (!existing && wallet.debt) {
    ensure(
      wallet.debt.lenderId !== wallet.id &&
        Number.isSafeInteger(wallet.debt.amount) &&
        wallet.debt.amount > 0,
      'Los datos de deuda inicial de la cartera no son válidos.',
    )
    preservedDebt = { ...wallet.debt }
  }

  const nextWallet: Wallet = {
    id: wallet.id,
    name,
    kind: wallet.kind,
    active: isActive,
    balance: existing ? existing.balance : wallet.balance,
    color: wallet.color,
    icon: wallet.icon,
    ...(wallet.main ? { main: true } : {}),
    ...(wallet.remainder ? { remainder: true } : {}),
    rule: normalizedRule,
    priority: wallet.priority,
    ...(wallet.goal !== undefined ? { goal: wallet.goal } : {}),
    ...(wallet.cap ? { cap: true } : {}),
    ...(normalizedExtra ? { extra: normalizedExtra } : {}),
    ...(normalizedMinimum ? { minimum: normalizedMinimum } : {}),
    ...(preservedDebt ? { debt: preservedDebt } : {}),
  }

  // Validar suma de porcentajes activos <= 100 % (req. 54).
  const candidateList = existing
    ? b.wallets.map((w) => (w.id === existing.id ? nextWallet : w))
    : [...b.wallets, nextWallet]
  ensure(
    activePercentTotal(candidateList) <= MAX_PERCENT_BPS,
    'La suma de porcentajes de las carteras activas no puede superar el 100 %.',
  )

  // Desmarcar principal / remanente anterior si corresponde (req. 52).
  if (nextWallet.main) {
    for (const w of b.wallets) {
      if (w.id !== nextWallet.id && w.main) {
        delete w.main
      }
    }
  }
  if (nextWallet.remainder) {
    for (const w of b.wallets) {
      if (w.id !== nextWallet.id && w.remainder) {
        delete w.remainder
      }
    }
  }

  if (existing) {
    const idx = b.wallets.indexOf(existing)
    b.wallets[idx] = nextWallet
  } else {
    b.wallets.push(nextWallet)
  }
}

/**
 * Traspasa saldo entre carteras distintas respetando saldo de origen y tope de destino (req. 58).
 * Si hay exceso sobre el tope, lo desvía a la cartera de remanente o a la principal disponible;
 * si no cabe, lo conserva en origen, impidiendo que todo el importe vuelva al origen.
 */
export function transfer(
  b: Book,
  from: ID,
  to: ID,
  amount: number,
): TransferResult {
  ensure(from !== to, 'Las carteras de origen y destino deben ser distintas.')
  ensure(
    Number.isSafeInteger(amount) && amount > 0,
    'El importe del traspaso debe ser positivo.',
  )

  const src = b.wallets.find((w) => w.id === from)
  const dst = b.wallets.find((w) => w.id === to)
  ensure(src && src.active, 'La cartera de origen no existe o está inactiva.')
  ensure(dst && dst.active, 'La cartera de destino no existe o está inactiva.')
  ensure(
    src.balance >= amount,
    'El importe del traspaso supera el saldo disponible en la cartera de origen.',
  )

  const dstRoom = availableGoal(dst)
  const toDst = Math.min(amount, dstRoom)
  const excess = amount - toDst

  if (excess === 0) {
    src.balance -= amount
    dst.balance += amount
    return { excess: 0 }
  }

  // Buscar cartera para desviar el exceso: primero remanente, luego principal.
  const banks = bankWallets(b)
  const rem = banks.find((w) => w.remainder)
  const main = banks.find((w) => w.main)

  let overflowTarget: Wallet | undefined
  if (
    rem &&
    rem.id !== dst.id &&
    rem.id !== src.id &&
    availableGoal(rem) > 0
  ) {
    overflowTarget = rem
  } else if (
    main &&
    main.id !== dst.id &&
    main.id !== src.id &&
    availableGoal(main) > 0
  ) {
    overflowTarget = main
  }

  const toOverflow = overflowTarget
    ? Math.min(excess, availableGoal(overflowTarget))
    : 0
  const moved = toDst + toOverflow

  ensure(
    moved > 0,
    'No hay capacidad disponible en el destino ni en el remanente; todo el importe volvería al origen.',
  )

  src.balance -= moved
  dst.balance += toDst
  if (overflowTarget && toOverflow > 0) {
    overflowTarget.balance += toOverflow
  }

  return {
    excess,
    ...(overflowTarget && toOverflow > 0
      ? { remainderId: overflowTarget.id }
      : {}),
  }
}

/**
 * Presta dinero entre carteras sin aplicar tope de ahorro (req. 59).
 * Excluye efectivo, carteras internas y destinatarias con deuda pendiente.
 * Plazo entre 1 y 36 meses, cuota por nómina redondeada al alza al céntimo para
 * garantizar amortización completa dentro del plazo.
 */
export function lend(
  b: Book,
  from: ID,
  to: ID,
  amount: number,
  months: number,
): void {
  ensure(from !== to, 'Una cartera no puede prestarse dinero a sí misma.')
  ensure(
    Number.isSafeInteger(amount) && amount > 0,
    'El importe del préstamo debe ser positivo.',
  )
  ensure(
    Number.isSafeInteger(months) && months >= 1 && months <= 36,
    'El plazo del préstamo debe estar entre 1 y 36 meses.',
  )

  const lender = b.wallets.find((w) => w.id === from)
  const borrower = b.wallets.find((w) => w.id === to)
  ensure(
    lender && lender.active,
    'La cartera prestamista no existe o está inactiva.',
  )
  ensure(
    borrower && borrower.active,
    'La cartera destinataria no existe o está inactiva.',
  )
  ensure(
    lender.kind !== 'cash' && lender.kind !== 'internal',
    'No se puede prestar dinero desde efectivo ni desde una cartera interna.',
  )
  ensure(
    borrower.kind !== 'cash' && borrower.kind !== 'internal',
    'No se puede prestar dinero a efectivo ni a una cartera interna.',
  )
  ensure(
    !borrower.debt || borrower.debt.amount <= 0,
    'La cartera destinataria ya tiene una deuda pendiente.',
  )
  ensure(
    lender.balance >= amount,
    'Saldo insuficiente en la cartera prestamista para realizar el préstamo.',
  )

  const installment = Math.ceil(amount / months)

  lender.balance -= amount
  borrower.balance += amount
  borrower.debt = {
    lenderId: lender.id,
    amount,
    installment,
  }
}

/**
 * Cubre la diferencia hasta el saldo mínimo configurado en la cartera y registra la deuda (req. 60-61).
 * Si ya existe deuda con la misma prestamista, la amplía conservando su cuota;
 * si la deuda es con otra prestamista, impide la operación.
 */
export function topUp(b: Book, walletId: ID): void {
  const w = b.wallets.find((x) => x.id === walletId)
  ensure(w && w.active, 'La cartera indicada no existe o está inactiva.')
  ensure(
    w.kind !== 'cash' && w.kind !== 'internal',
    'Esta cartera no admite reposición de saldo mínimo.',
  )
  ensure(
    w.minimum && w.minimum.amount > 0,
    'La cartera no tiene un saldo mínimo configurado.',
  )

  const diff = w.minimum.amount - w.balance
  ensure(diff > 0, 'La cartera ya alcanza o supera su saldo mínimo.')

  let lender: Wallet | undefined
  if (w.minimum.lenderId) {
    const configured = b.wallets.find((x) => x.id === w.minimum!.lenderId)
    ensure(
      configured &&
        configured.active &&
        configured.id !== w.id &&
        configured.kind !== 'cash' &&
        configured.kind !== 'internal',
      'La cartera prestamista configurada no está disponible.',
    )
    lender = configured
  } else {
    const banks = bankWallets(b)
    lender =
      banks.find((x) => x.remainder && x.id !== w.id) ??
      banks.find((x) => x.main && x.id !== w.id)
    ensure(
      lender,
      'No hay ninguna cartera de remanente o principal disponible como prestamista.',
    )
  }

  if (w.debt && w.debt.amount > 0) {
    ensure(
      w.debt.lenderId === lender.id,
      'La cartera ya tiene una deuda pendiente con otra prestamista.',
    )
  }

  ensure(
    lender.balance >= diff,
    'Saldo insuficiente en la cartera prestamista para cubrir el saldo mínimo.',
  )

  lender.balance -= diff
  w.balance += diff

  if (w.debt && w.debt.amount > 0) {
    w.debt.amount += diff
  } else {
    w.debt = {
      lenderId: lender.id,
      amount: diff,
    }
  }
}

/**
 * Revierte la deuda pendiente entre la cartera deudora y la prestamista si sigue disponible (req. 62).
 */
export function reverseDebt(b: Book, walletId: ID): void {
  const w = b.wallets.find((x) => x.id === walletId)
  ensure(w && w.active, 'La cartera indicada no existe o está inactiva.')
  ensure(
    w.debt && w.debt.amount > 0,
    'La cartera no tiene ninguna deuda pendiente que revertir.',
  )

  const lender = b.wallets.find((x) => x.id === w.debt!.lenderId)
  ensure(
    lender && lender.active,
    'La cartera prestamista ya no está disponible para revertir la deuda.',
  )

  const pending = w.debt.amount
  w.balance -= pending
  lender.balance += pending
  delete w.debt
}

/**
 * Desactiva una cartera sin alterar el historial (req. 63-65).
 * Impide eliminar la única cartera, la de suscripciones o una prestamista con deuda activa.
 * Redistribuye fondos (automática o manualmente) y traslada o cancela su deuda si la tuviera.
 * Limpia referencias obsoletas en categorías, suscripciones, mínimos y referencia de saldo.
 */
export function retireWallet(
  b: Book,
  id: ID,
  manual?: { walletId: ID; amount: number }[],
  assumeDebtId?: ID,
): void {
  const w = b.wallets.find((x) => x.id === id)
  ensure(w && w.active, 'La cartera indicada no existe o ya está inactiva.')
  ensure(
    w.kind !== 'subscriptions',
    'No se puede eliminar la cartera gestionada automáticamente para suscripciones.',
  )

  const activeList = active(b)
  ensure(
    activeList.length > 1,
    'No se puede eliminar la única cartera activa.',
  )
  if (w.kind === 'bank') {
    ensure(
      bankWallets(b).length > 1,
      'No se puede eliminar la única cartera bancaria activa.',
    )
  }

  // Impedir si es prestamista en una deuda activa de otra cartera.
  const isActiveLender = b.wallets.some(
    (other) =>
      other.active &&
      other.id !== w.id &&
      other.debt &&
      other.debt.amount > 0 &&
      other.debt.lenderId === w.id,
  )
  ensure(
    !isActiveLender,
    'No se puede eliminar una cartera que es prestamista de una deuda activa; resuélvela primero.',
  )

  ensure(
    w.balance >= 0,
    'No se puede eliminar una cartera con saldo negativo; compénsalo antes con un traspaso.',
  )

  // Validar asunción de deuda si la cartera está endeudada (req. 65).
  let assumeTarget: Wallet | undefined
  if (w.debt && w.debt.amount > 0) {
    ensure(
      assumeDebtId,
      'Debes elegir qué cartera asume la deuda pendiente antes de eliminar esta cartera.',
    )
    ensure(
      assumeDebtId !== w.id,
      'La cartera que vas a eliminar no puede asumir su propia deuda.',
    )
    const candidate = b.wallets.find((x) => x.id === assumeDebtId)
    ensure(
      candidate &&
        candidate.active &&
        candidate.kind !== 'cash' &&
        candidate.kind !== 'internal',
      'La cartera elegida para asumir la deuda no está disponible.',
    )
    if (
      candidate.id !== w.debt.lenderId &&
      candidate.debt &&
      candidate.debt.amount > 0
    ) {
      ensure(
        candidate.debt.lenderId === w.debt.lenderId,
        'La cartera elegida ya tiene una deuda activa con otra prestamista.',
      )
    }
    assumeTarget = candidate
  }

  // Validar redistribución manual si se proporcionó (req. 64).
  const byId = new Map<ID, Wallet>(b.wallets.map((x) => [x.id, x]))
  if (manual !== undefined) {
    if (w.balance === 0) {
      ensure(
        manual.length === 0,
        'La cartera no tiene saldo disponible para redistribuir.',
      )
    } else {
      ensure(
        manual.length > 0,
        'Debes indicar cómo repartir el saldo de la cartera.',
      )
      for (const entry of manual) {
        ensure(
          entry.walletId !== w.id,
          'No puedes asignar saldo a la cartera que se va a eliminar.',
        )
        ensure(
          Number.isSafeInteger(entry.amount) && entry.amount > 0,
          'Cada cantidad asignada debe ser positiva.',
        )
        const dest = byId.get(entry.walletId)
        ensure(
          dest &&
            dest.active &&
            dest.kind !== 'internal' &&
            (w.kind === 'cash' || dest.kind !== 'cash'),
          'Todas las carteras de destino deben estar activas y ser compatibles.',
        )
      }
      ensure(
        sum(manual, (entry) => entry.amount) === w.balance,
        'Las cantidades asignadas deben cuadrar exactamente con el saldo de la cartera.',
      )
    }
  } else if (w.balance > 0) {
    const remainingWallets = b.wallets.filter((x) => x.id !== w.id)
    ensure(
      activePercentTotal(remainingWallets) <= MAX_PERCENT_BPS,
      'La suma de porcentajes de las carteras restantes supera el 100 %.',
    )
  }

  // --- Todas las validaciones superadas: aplicar cambios ---

  // 1. Desactivar y reasignar bandera de principal si la tenía.
  const wasMain = Boolean(w.main)
  w.active = false
  if (w.main) delete w.main
  if (w.remainder) delete w.remainder

  if (wasMain) {
    const remainingBanks = bankWallets(b).sort((a, c) => a.priority - c.priority)
    const nextMain =
      remainingBanks.find((x) => x.remainder) ?? remainingBanks[0]
    if (nextMain) {
      nextMain.main = true
    }
  }

  // 2. Redistribuir saldo positivo antes de trasladar la deuda asumida.
  const funds = w.balance
  if (funds > 0) {
    if (manual && manual.length > 0) {
      for (const entry of manual) {
        const dest = byId.get(entry.walletId)
        if (dest) dest.balance += entry.amount
      }
    } else {
      const dist = distribute(b, funds, today(), false)
      applyDistribution(b, dist)
      if (dist.unassigned > 0) {
        const banks = bankWallets(b).sort((a, c) => a.priority - c.priority)
        const fallback =
          banks.find((x) => x.remainder) ??
          banks.find((x) => x.main) ??
          banks[0] ??
          active(b).find((x) => x.kind !== 'internal')
        if (fallback) {
          fallback.balance += dist.unassigned
        }
      }
    }
    w.balance = 0
  }

  // 3. Resolver deuda de la cartera saliente (trasladar o cancelar si la asume la prestamista).
  if (w.debt && w.debt.amount > 0 && assumeTarget) {
    if (assumeTarget.id !== w.debt.lenderId) {
      if (assumeTarget.debt && assumeTarget.debt.amount > 0) {
        assumeTarget.debt.amount += w.debt.amount
        if (
          assumeTarget.debt.installment !== undefined &&
          w.debt.installment !== undefined
        ) {
          assumeTarget.debt.installment += w.debt.installment
        } else if (
          assumeTarget.debt.installment === undefined &&
          w.debt.installment !== undefined
        ) {
          assumeTarget.debt.installment = w.debt.installment
        }
      } else {
        assumeTarget.debt = { ...w.debt }
      }
    }
    // Si assumeTarget.id === w.debt.lenderId, la deuda se cancela directamente.
    delete w.debt
  }

  // 4. Limpiar referencias en asociaciones de categorías, suscripciones, mínimos y referencia.
  for (const c of b.categories) {
    if (c.walletId === w.id) {
      delete c.walletId
    }
  }
  for (const s of b.subscriptions) {
    if (s.walletId === w.id) {
      delete s.walletId
    }
  }
  for (const other of b.wallets) {
    if (other.id !== w.id && other.minimum?.lenderId === w.id) {
      delete other.minimum.lenderId
    }
  }
  if (b.settings.reference === w.id) {
    delete b.settings.reference
  }
}

/** Restaura una cartera inactiva para volver a operar con ella (req. 66). */
export function restoreWallet(b: Book, id: ID): void {
  const w = b.wallets.find((x) => x.id === id)
  ensure(w, 'No se encontró la cartera indicada.')
  ensure(!w.active, 'La cartera ya está activa.')

  if (
    w.kind !== 'cash' &&
    w.kind !== 'internal' &&
    w.rule.type === 'percent' &&
    w.rule.value > 0
  ) {
    const nextPercent = activePercentTotal(b.wallets) + w.rule.value
    ensure(
      nextPercent <= MAX_PERCENT_BPS,
      'No se puede restaurar la cartera porque la suma de porcentajes activos superaría el 100 %.',
    )
  }

  if (w.main && b.wallets.some((o) => o.active && o.main)) {
    delete w.main
  }
  if (w.remainder && b.wallets.some((o) => o.active && o.remainder)) {
    delete w.remainder
  }
  if (w.minimum?.lenderId) {
    const lender = b.wallets.find((o) => o.id === w.minimum!.lenderId)
    if (!lender || !lender.active) {
      delete w.minimum.lenderId
    }
  }

  w.active = true
}
