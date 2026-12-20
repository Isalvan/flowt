import type { Book, ID, Money, Movement, ReportFilters } from './model'
import {
  active,
  catName,
  linked,
  matchesWallet,
  net,
  norm,
  recentFirst,
  signed,
  totalBalance,
  walletName,
} from './common'

export type ReportFormat = 'json' | 'markdown'

export interface ReportTotals {
  /** Ingresos externos ordinarios: solo la parte neta sin asignar a reembolsos (req. 45 y 134). */
  income: Money
  /** Gastos externos netos tras descontar las compensaciones/reembolsos vinculados (req. 45). */
  expenses: Money
  /** Parte de los ingresos externos que actúa como devolución/reembolso vinculado a gastos (req. 134). */
  refunds: Money
  /** Balance externo neto: `income - expenses` (coincide con `bruto ingresos - bruto gastos` si el par completo está en `rows`). */
  external: Money
  /** Suma firmada de los ajustes internos (`internal === 'adjustment'`) que alteran el saldo agregado de carteras (req. 110 y 134). */
  internal: Money
  /** Suma actual de saldos de todas las carteras activas del libro (`totalBalance(b)`). */
  wallets: Money
  /** Contraste entre los saldos actuales de las carteras y el balance histórico del informe: `wallets - (external + internal)`. */
  difference: Money
}

const INTERNAL_LABELS: Record<NonNullable<Movement['internal']>, string> = {
  withdrawal: 'Retirada',
  transfer: 'Traspaso',
  adjustment: 'Ajuste interno',
  loan: 'Préstamo',
  reversal: 'Devolución de deuda',
}

const INTERVAL_LABELS: Record<1 | 3 | 6 | 12, string> = {
  1: 'Mensual',
  3: 'Trimestral',
  6: 'Semestral',
  12: 'Anual',
}

const FORMULA_RISK_RE = /^[\t\r\n ]*[=+\-@]|^[\t\r\n]/

function formatEur(amount: Money): string {
  const sign = amount < 0 ? '-' : ''
  const abs = Math.abs(amount)
  const euros = Math.floor(abs / 100)
  const cents = String(abs % 100).padStart(2, '0')
  return `${sign}${euros},${cents} €`
}

function formatCsvAmount(amount: Money): string {
  return (amount / 100).toFixed(2)
}

function classificationStatus(m: Movement): string {
  if (m.internal) return 'interno'
  if (m.confirmed && m.categoryId) return 'confirmada'
  if (m.categoryId) return 'propuesta'
  return 'pendiente'
}

function walletLabel(b: Book, m: Movement): string {
  if (m.walletId) return walletName(b, m.walletId)
  const allocations = m.distribution?.allocations ?? []
  if (allocations.length > 0) {
    const names = [...new Set(allocations.map((a) => walletName(b, a.walletId)))]
    return names.join(' / ')
  }
  return walletName(b, undefined)
}

function originDestinationLabel(m: Movement): string {
  if (m.internal) {
    const label = INTERNAL_LABELS[m.internal]
    const bank = m.bank?.trim()
    return bank ? `${label} (${bank})` : label
  }
  if (m.method === 'cash') return 'Efectivo'
  const bank = m.bank?.trim()
  return bank || 'Banco sin asignar'
}

function compensationNotes(b: Book, m: Movement, byId: Map<ID, Movement>): string {
  const links = linked(b, m.id)
  if (links.length === 0) return ''

  return links
    .map((c) => {
      const counterpartId = c.expenseId === m.id ? c.incomeId : c.expenseId
      const counterpart = byId.get(counterpartId)
      const label = counterpart ? counterpart.concept : counterpartId
      const person = c.person?.trim() ? `, ${c.person.trim()}` : ''
      return `${label} (${formatEur(c.amount)}${person})`
    })
    .join('; ')
}

function escapeMd(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|')
}

function csvEscape(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

/**
 * Neutraliza fórmulas de hoja de cálculo (Excel, Calc, Sheets) prefijando comilla simple
 * cuando un texto comienza por `=`, `+`, `-`, `@`, tabulador o salto de línea
 * (incluso precedido de espacios).
 */
function csvTextCell(raw: string): string {
  const safe = FORMULA_RISK_RE.test(raw) ? `'${raw}` : raw
  return csvEscape(safe)
}

/** Devuelve un juego de filtros de informe vacío para restablecer la consulta. */
export function emptyReportFilters(): ReportFilters {
  return { from: '', to: '', kind: '', walletId: '', search: '' }
}

/**
 * Filtra los movimientos del libro sin duplicados por identificador, aplicando de forma
 * inclusiva los límites de fecha (`from`/`to`), tipo, cartera (incluido reparto) y búsqueda
 * insensible a mayúsculas y tildes sobre concepto, concepto original y comercio.
 */
export function filterReport(b: Book, filters: ReportFilters): Movement[] {
  const seen = new Set<ID>()
  const from = filters.from.trim()
  const to = filters.to.trim()
  const kind = filters.kind
  const walletId = filters.walletId.trim()
  const query = norm(filters.search)

  const filtered: Movement[] = []
  for (const m of b.movements) {
    if (seen.has(m.id)) continue
    seen.add(m.id)

    if (from && m.date < from) continue
    if (to && m.date > to) continue
    if (kind && m.kind !== kind) continue
    if (!matchesWallet(m, walletId)) continue

    if (query) {
      const haystack = norm(`${m.concept} ${m.originalConcept ?? ''} ${m.merchant ?? ''}`)
      if (!haystack.includes(query)) continue
    }

    filtered.push(m)
  }

  return filtered.sort(recentFirst)
}

/**
 * Calcula los totales contables del informe separando ingresos ordinarios, devoluciones,
 * gastos netos y ajustes internos, y contrastando el balance histórico con las carteras activas.
 *
 * Criterio contable:
 * - `income`: suma de `net(b, m)` en ingresos externos (`!m.internal && m.kind === 'income'`).
 *   Representa solo la parte no asignada a reembolsos (req. 45 y 134).
 * - `refunds`: suma de `m.amount - net(b, m)` en ingresos externos, es decir, la parte
 *   recibida que compensa gastos (devoluciones/reembolsos).
 * - `expenses`: suma de `net(b, m)` en gastos externos (`!m.internal && m.kind === 'expense'`),
 *   equivalente al gasto pendiente tras aplicar reembolsos (req. 45).
 * - `external`: balance externo neto = `income - expenses`. Cuando gasto e ingreso compensado
 *   están ambos en `rows`, coincide exactamente con `ingresos brutos - gastos brutos`.
 * - `internal`: suma firmada (`+` ingreso, `-` gasto) de los ajustes internos
 *   (`m.internal === 'adjustment'`). Las operaciones internas emparejadas entre carteras
 *   (retiradas, traspasos, préstamos y reversiones) tienen efecto neto cero sobre el total
 *   agregado de carteras y no se computan como ajuste de saldo global.
 * - `wallets`: suma de saldos actuales de las carteras activas (`totalBalance(b)`).
 * - `difference`: `wallets - (external + internal)`, contraste entre el saldo real en carteras
 *   y el balance histórico resultante de `rows`.
 */
export function reportTotals(b: Book, rows: Movement[]): ReportTotals {
  let income: Money = 0
  let refunds: Money = 0
  let expenses: Money = 0
  let internal: Money = 0

  for (const m of rows) {
    if (m.internal) {
      if (m.internal === 'adjustment') {
        internal += signed(m)
      }
      continue
    }

    const netAmount = net(b, m)
    if (m.kind === 'income') {
      income += netAmount
      refunds += Math.max(0, m.amount - netAmount)
    } else {
      expenses += netAmount
    }
  }

  const external = income - expenses
  const wallets = totalBalance(b)
  const difference = wallets - (external + internal)

  return {
    income,
    expenses,
    refunds,
    external,
    internal,
    wallets,
    difference,
  }
}

/**
 * Serializa el informe en JSON o Markdown incluyendo movimientos seleccionados,
 * totales, compensaciones asociadas, carteras activas y suscripciones activas.
 */
export function reportText(
  b: Book,
  rows: Movement[],
  format: ReportFormat,
): string {
  const totals = reportTotals(b, rows)
  const rowIds = new Set<ID>(rows.map((m) => m.id))
  const byId = new Map<ID, Movement>(b.movements.map((m) => [m.id, m]))
  const compensations = b.compensations.filter(
    (c) => rowIds.has(c.expenseId) || rowIds.has(c.incomeId),
  )
  const activeWallets = active(b)
  const activeSubscriptions = b.subscriptions.filter((s) => s.active)

  if (format === 'json') {
    const payload = {
      count: rows.length,
      totals,
      movements: rows.map((m) => ({
        id: m.id,
        date: m.date,
        ...(m.time ? { time: m.time } : {}),
        kind: m.kind,
        concept: m.concept,
        ...(m.originalConcept ? { originalConcept: m.originalConcept } : {}),
        ...(m.merchant ? { merchant: m.merchant } : {}),
        ...(m.categoryId ? { categoryId: m.categoryId } : {}),
        category: catName(b, m.categoryId),
        classification: classificationStatus(m),
        amount: m.amount,
        net: net(b, m),
        method: m.method,
        ...(m.bank ? { bank: m.bank } : {}),
        ...(m.walletId ? { walletId: m.walletId } : {}),
        wallet: walletLabel(b, m),
        originDestination: originDestinationLabel(m),
        source: m.source,
        ...(m.internal ? { internal: m.internal } : {}),
      })),
      compensations: compensations.map((c) => ({
        id: c.id,
        expenseId: c.expenseId,
        incomeId: c.incomeId,
        amount: c.amount,
        ...(c.person ? { person: c.person } : {}),
      })),
      wallets: activeWallets.map((w) => ({
        id: w.id,
        name: w.name,
        kind: w.kind,
        balance: w.balance,
        ...(w.main ? { main: true } : {}),
        ...(w.remainder ? { remainder: true } : {}),
        ...(w.goal !== undefined ? { goal: w.goal } : {}),
      })),
      subscriptions: activeSubscriptions.map((s) => ({
        id: s.id,
        name: s.name,
        amount: s.amount,
        ...(s.own !== undefined ? { own: s.own } : {}),
        start: s.start,
        interval: s.interval,
        categoryId: s.categoryId,
        category: catName(b, s.categoryId),
        ...(s.walletId ? { walletId: s.walletId, wallet: walletName(b, s.walletId) } : {}),
        ...(s.cancelOn ? { cancelOn: s.cancelOn } : {}),
      })),
    }
    return JSON.stringify(payload, null, 2)
  }

  const out: string[] = [
    '# Informe financiero',
    '',
    '## Resumen',
    `- Movimientos: ${rows.length}`,
    `- Ingresos ordinarios: ${formatEur(totals.income)}`,
    `- Devoluciones: ${formatEur(totals.refunds)}`,
    `- Gastos netos: ${formatEur(totals.expenses)}`,
    `- Balance externo: ${formatEur(totals.external)}`,
    `- Ajustes internos: ${formatEur(totals.internal)}`,
    `- Saldo en carteras: ${formatEur(totals.wallets)}`,
    `- Diferencia: ${formatEur(totals.difference)}`,
    '',
    '## Movimientos',
  ]

  if (rows.length === 0) {
    out.push('_Sin movimientos._')
  } else {
    out.push('| Fecha | Tipo | Concepto | Categoría | Cartera | Bruto | Neto |')
    out.push('| --- | --- | --- | --- | --- | ---: | ---: |')
    for (const m of rows) {
      const tipo = m.internal ? INTERNAL_LABELS[m.internal] : m.kind === 'expense' ? 'Gasto' : 'Ingreso'
      out.push(
        `| ${escapeMd(m.date)} | ${escapeMd(tipo)} | ${escapeMd(m.concept)} | ${escapeMd(catName(b, m.categoryId))} | ${escapeMd(walletLabel(b, m))} | ${formatEur(m.amount)} | ${formatEur(net(b, m))} |`,
      )
    }
  }

  out.push('', '## Compensaciones')
  if (compensations.length === 0) {
    out.push('_Sin compensaciones._')
  } else {
    out.push('| Gasto | Ingreso | Importe | Persona |')
    out.push('| --- | --- | ---: | --- |')
    for (const c of compensations) {
      const exp = byId.get(c.expenseId)?.concept ?? c.expenseId
      const inc = byId.get(c.incomeId)?.concept ?? c.incomeId
      out.push(
        `| ${escapeMd(exp)} | ${escapeMd(inc)} | ${formatEur(c.amount)} | ${escapeMd(c.person ?? '')} |`,
      )
    }
  }

  out.push('', '## Carteras')
  if (activeWallets.length === 0) {
    out.push('_Sin carteras activas._')
  } else {
    out.push('| Cartera | Tipo | Saldo |')
    out.push('| --- | --- | ---: |')
    for (const w of activeWallets) {
      out.push(`| ${escapeMd(w.name)} | ${escapeMd(w.kind)} | ${formatEur(w.balance)} |`)
    }
  }

  out.push('', '## Suscripciones activas')
  if (activeSubscriptions.length === 0) {
    out.push('_Sin suscripciones activas._')
  } else {
    out.push('| Suscripción | Importe | Propia | Frecuencia | Inicio |')
    out.push('| --- | ---: | ---: | --- | --- |')
    for (const s of activeSubscriptions) {
      const ownText = s.own !== undefined ? formatEur(s.own) : formatEur(s.amount)
      out.push(
        `| ${escapeMd(s.name)} | ${formatEur(s.amount)} | ${ownText} | ${INTERVAL_LABELS[s.interval]} | ${escapeMd(s.start)} |`,
      )
    }
  }

  return out.join('\n')
}

/**
 * Exporta los movimientos seleccionados a CSV incluyendo todos los campos del requisito 51
 * (identificador, fecha, tipo, concepto, categoría, estado de clasificación, importe bruto,
 * importe neto y cartera) y del 136 (origen o destino y notas de compensación), protegiendo
 * los campos de texto frente a inyección de fórmulas en hojas de cálculo.
 */
export function reportCsv(b: Book, rows: Movement[]): string {
  const byId = new Map<ID, Movement>(b.movements.map((m) => [m.id, m]))
  const header = [
    'id',
    'fecha',
    'tipo',
    'concepto',
    'categoria',
    'estado_clasificacion',
    'importe_bruto',
    'importe_neto',
    'cartera',
    'origen_destino',
    'notas_compensacion',
  ].join(',')

  const lines = [header]

  for (const m of rows) {
    const row = [
      csvTextCell(m.id),
      csvEscape(m.date),
      csvTextCell(m.kind === 'expense' ? 'gasto' : 'ingreso'),
      csvTextCell(m.concept),
      csvTextCell(catName(b, m.categoryId)),
      csvTextCell(classificationStatus(m)),
      formatCsvAmount(m.amount),
      formatCsvAmount(net(b, m)),
      csvTextCell(walletLabel(b, m)),
      csvTextCell(originDestinationLabel(m)),
      csvTextCell(compensationNotes(b, m, byId)),
    ]
    lines.push(row.join(','))
  }

  return lines.join('\n')
}
