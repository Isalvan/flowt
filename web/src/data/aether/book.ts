import {rentaFromApi} from '../../domain/renta'
import type {RentaType} from '../../domain/model'
/**
 * Traduce los recursos de aether-backend (`/api/v1/flowt/*`) al `Book` que usan las pantallas.
 *
 * El servidor es la fuente de verdad: saldos, repartos, deudas y compensaciones llegan ya
 * calculados y aquí solo se cambian de forma. Nada de este módulo recalcula dinero.
 */
import type {
  Bank, Book, Category, ChangeSet, Compensation, Connection, Kind, Mail, Movement, Revision,
  Settings, Source, Subscription, Ticket, Wallet, WalletKind,
} from '../../domain/model'
import {colors, newSettings} from '../catalog'
import {previousLook} from './previous'
import type {
  ApiBank, ApiBankEmail, ApiCategory, ApiReceipt, ApiSettings, ApiSubscription, ApiSubscriptionFrequency,
  ApiTransaction, ApiWallet,
} from './types'

export interface ApiReviewHistoryItem {
  id: string
  transaction_id: string | null
  effects: Record<string, {before?: Record<string, unknown>; after?: Record<string, unknown>}> | null
  reason: string | null
  reverted: boolean
  created_at: string
}

export interface ApiReviewQuestions {
  items: {id: string; question: string; transaction_ids: string[]; state: string; created_at?: string}[]
  errors: {job_id: string; transaction_id: string; last_error: string | null}[]
}

/** Preguntas sin contestar y revisiones que fallaron, junto al historial. */
export function toQuestions(q: ApiReviewQuestions, now = new Date().toISOString()): Revision[] {
  return [
    ...q.items.filter(i => i.state !== 'resolved').map(i => ({
      id: i.id, at: i.created_at ?? now, reason: 'Pregunta de la revisión automática', issue: i.question,
      ...(i.transaction_ids[0] ? {movementId: i.transaction_ids[0]} : {}),
    })),
    ...q.errors.map(e => ({
      id: e.job_id, at: now, reason: 'No se pudo revisar', issue: e.last_error ?? 'No se pudo completar una revisión.',
      movementId: e.transaction_id, failed: true,
    })),
  ]
}

/** Conexión OAuth de un asistente (`/api/v1/account/mcp-connections`). */
export interface ApiConnection {
  id: string
  application: string
  client_name: string | null
  write: boolean
  redirect_host: string | null
  created_at: string | null
  last_used_at: string | null
}

export interface ApiSnapshot {
  wallets: ApiWallet[]
  categories: ApiCategory[]
  transactions: ApiTransaction[]
  banks: ApiBank[]
  subscriptions: ApiSubscription[]
  emails: ApiBankEmail[]
  reviews: ApiReviewHistoryItem[]
  questions?: ApiReviewQuestions
  categoryWallets: Record<string, string>
  settings: ApiSettings | null
  theme?: string | null
  connections?: ApiConnection[]
}

/** Fecha civil local (AAAA-MM-DD) y hora (HH:mm) de un instante ISO. */
export function localDay(iso: string): {date: string; time: string} {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return {date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}`}
}

/** Las transferencias son una transacción en la API y dos patas en pantalla. */
export const OUT_LEG = ':out'
export const IN_LEG = ':in'
export const apiTransactionId = (movementId: string) => movementId.replace(/:(out|in)$/, '')

/** Aspecto de las categorías del sistema (la API solo guarda código y nombre). */
const categoryLook: Record<string, {icon: string; color: string}> = {
  alimentacion: {icon: 'ShoppingBasket', color: '#6c94e8'},
  vivienda: {icon: 'House', color: '#3e61e3'},
  transporte: {icon: 'TrainFront', color: '#a48ae0'},
  restaurantes: {icon: 'Utensils', color: '#ef9b61'},
  ocio: {icon: 'Gamepad2', color: '#e4bb4d'},
  salud: {icon: 'Stethoscope', color: '#cf699e'},
  compras: {icon: 'ShoppingBag', color: '#e6788c'},
  tecnologia: {icon: 'Monitor', color: '#6179c2'},
  formacion: {icon: 'GraduationCap', color: '#649ce5'},
  inversion: {icon: 'PiggyBank', color: '#557ed5'},
  otros_gastos: {icon: 'Wallet', color: '#81919e'},
  nomina: {icon: 'BriefcaseBusiness', color: '#416aee'},
  trabajos: {icon: 'BriefcaseBusiness', color: '#4a89e3'},
  ventas: {icon: 'Banknote', color: '#557ed5'},
  intereses: {icon: 'Landmark', color: '#4085c5'},
  regalos: {icon: 'Gift', color: '#bd6a9c'},
  reembolsos: {icon: 'Repeat', color: '#4085c5'},
  otros_ingresos: {icon: 'Banknote', color: '#708196'},
}

/** Color estable a partir de un id, para lo que la API no guarda (carteras y categorías propias). */
const stableIndex = (id: string, size: number) => {
  let hash = 0
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return hash % size
}

export function toCategory(c: ApiCategory, walletId?: string): Category {
  const look = (c.code && categoryLook[c.code]) || {icon: 'Tag', color: colors[stableIndex(c.id, colors.length)]}
  return {
    id: c.id, name: c.label, kind: c.kind, icon: look.icon, color: look.color,
    ...(c.is_system ? {} : {custom: true}),
    ...(walletId ? {walletId} : {}),
  }
}

const walletKind: Record<ApiWallet['wallet_type'], WalletKind> = {
  standard: 'bank', primary: 'bank', subscriptions: 'subscriptions', cash: 'cash', internal: 'internal',
}
export function toWallet(w: ApiWallet, index: number): Wallet {
  const kind = walletKind[w.wallet_type]
  const rule: Wallet['rule'] = w.allocation_type === 'fixed'
    ? {type: 'fixed', value: w.fixed_allocation_minor ?? 0}
    : w.allocation_type === 'percentage'
      ? {type: 'percent', value: w.allocation_basis_points ?? 0}
      : {type: 'none', value: 0}
  return {
    id: w.id,
    name: w.name,
    kind,
    active: w.is_active,
    balance: w.balance_minor,
    ...previousLook(w, index),
    ...(w.wallet_type === 'primary' ? {main: true} : {}),
    ...(w.allocation_type === 'remainder' ? {remainder: true} : {}),
    rule,
    priority: w.sort_order,
    ...(w.goal_amount_minor ? {goal: w.goal_amount_minor} : {}),
    ...(w.cap_at_goal ? {cap: true} : {}),
    ...(w.extra_allocation_minor && w.extra_allocation_months?.length
      ? {extra: {amount: w.extra_allocation_minor, months: w.extra_allocation_months}} : {}),
    ...(w.top_up_target_minor
      ? {minimum: {amount: w.top_up_target_minor, ...(w.top_up_source_wallet_id ? {lenderId: w.top_up_source_wallet_id} : {})}} : {}),
    ...(w.debt && w.debt.outstanding_minor > 0
      ? {debt: {lenderId: w.debt.lender_wallet_id, amount: w.debt.outstanding_minor, ...(w.debt_installment_minor ? {installment: w.debt_installment_minor} : {})}} : {}),
  }
}

const confidence = {alta: 0.9, media: 0.6, baja: 0.3} as const

const sourceOf = (tx: ApiTransaction): Source => {
  const s = (tx.source ?? '').toLowerCase()
  if (tx.receipt) return 'ticket'
  if (s.includes('mail') || s.includes('gmail') || s.includes('email')) return 'gmail'
  if (s.includes('subscription') || tx.subscription) return 'subscription'
  return 'manual'
}

export function toTicket(r: ApiReceipt, date: string, currency: string, categoryId?: string): Ticket {
  const people = r.people?.length ? r.people.map(p => (p.is_me ? 'Yo' : p.name)) : []
  return {
    merchant: r.merchant,
    date,
    total: r.total_minor,
    currency,
    ...(categoryId ? {categoryId} : {}),
    lines: r.lines.map(l => ({description: l.description, amount: l.amount_minor, people: (l.people ?? []).map(i => people[i]).filter(Boolean)})),
    people,
  }
}

/** Una transacción contabilizada se convierte en un movimiento, o en dos si es una transferencia. */
export function toMovements(tx: ApiTransaction, wallets: Map<string, ApiWallet>): Movement[] {
  const {date, time} = localDay(tx.occurred_at)
  const isCash = (id?: string) => !!id && wallets.get(id)?.wallet_type === 'cash'
  const category = tx.category?.id ?? (tx.suggested_category?.id || undefined)
  const base = {
    date, time,
    createdAt: tx.created_at,
    concept: tx.concept,
    ...(tx.original_concept ? {originalConcept: tx.original_concept} : {}),
    ...(tx.financial_account ? {bank: tx.financial_account.name} : {}),
    ...(tx.subscription ? {subscriptionId: tx.subscription.id} : {}),
    ...(tx.notes ? {note: tx.notes} : {}),
    ...(rentaFromApi(tx.tax?.user_mark) ? {renta: rentaFromApi(tx.tax?.user_mark)} : {}),
    ...(rentaFromApi(tx.tax?.suggested) ? {rentaSuggested: rentaFromApi(tx.tax?.suggested) as RentaType} : {}),
    ...(tx.tax?.suggested || tx.tax?.user_mark ? {rentaReviewed: true} : {}),
    ...(tx.category?.code ? {categoryCode: tx.category.code} : {}),
  }
  const entries = tx.entries.filter(e => e.amount_minor !== 0)

  if (tx.kind === 'transfer') {
    const out = entries.find(e => e.amount_minor < 0)
    const into = entries.find(e => e.amount_minor > 0)
    const internal = isCash(into?.wallet_id) && !isCash(out?.wallet_id) ? 'withdrawal' as const : 'transfer' as const
    const outId = tx.id + OUT_LEG, inId = tx.id + IN_LEG
    return [
      {...base, id: outId, kind: 'expense', amount: tx.amount_minor, walletId: out?.wallet_id, method: isCash(out?.wallet_id) ? 'cash' : 'bank', source: 'transfer', internal, pairId: inId},
      // FLOWT-BANCOS-3: el banco va en la salida de la retirada, no en el efectivo que entra.
      {...base, ...(internal === 'withdrawal' ? {bank: undefined} : {}), id: inId, kind: 'income', amount: tx.amount_minor, walletId: into?.wallet_id, method: isCash(into?.wallet_id) ? 'cash' : 'bank', source: 'transfer', internal, pairId: outId},
    ]
  }

  const net = entries.reduce((s, e) => s + e.amount_minor, 0)
  const kind: Kind = tx.kind === 'income' || (tx.kind === 'adjustment' && net > 0) ? 'income' : 'expense'
  const sign = kind === 'income' ? 1 : -1
  const own = entries.filter(e => Math.sign(e.amount_minor) === sign)
  const movement: Movement = {
    ...base,
    id: tx.id,
    kind,
    amount: tx.amount_minor,
    method: own.length > 0 && own.every(e => isCash(e.wallet_id)) ? 'cash' : 'bank',
    source: sourceOf(tx),
    ...(category ? {categoryId: category} : {}),
    ...(tx.category ? {confirmed: true} : tx.suggested_category
      ? {confirmed: false, suggestion: {reason: 'Propuesta del lector de correos', confidence: confidence[tx.suggested_category.confidence] ?? 0.5}} : {}),
    ...(tx.kind === 'adjustment' ? {internal: 'adjustment' as const} : tx.is_internal ? {internal: 'transfer' as const} : {}),
  }
  if (kind === 'income' && own.length > 1) {
    movement.distribution = {
      allocations: own.map(e => ({walletId: e.wallet_id, amount: Math.abs(e.amount_minor), reason: 'explicit' as const})),
      repayments: [], extras: [], unassigned: 0,
    }
  } else if (own.length > 0) {
    // Un gasto movido de cartera deja entradas netas en varias: la que lo soporta es la mayor.
    movement.walletId = own.reduce((a, b) => (Math.abs(b.amount_minor) > Math.abs(a.amount_minor) ? b : a)).wallet_id
  }
  if (tx.receipt) movement.ticket = toTicket(tx.receipt, date, tx.currency, movement.categoryId)
  return [movement]
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

const intervals: Record<ApiSubscriptionFrequency, Subscription['interval']> = {monthly: 1, quarterly: 3, semiannual: 6, annual: 12}

/** Las suscripciones tienen su propio catálogo en la API; en pantalla se muestran con la categoría de gasto equivalente. */
const subscriptionCategory: Record<string, string> = {
  streaming: 'ocio', musica: 'ocio', gaming: 'ocio', noticias: 'ocio', software: 'tecnologia', fitness: 'salud', otros: 'otros_gastos',
}

export function toSubscription(s: ApiSubscription, categories: ApiCategory[]): Subscription {
  const code = subscriptionCategory[s.category] ?? 'otros_gastos'
  const category = categories.find(c => c.code === code) ?? categories.find(c => c.code === 'otros_gastos') ?? categories.find(c => c.kind !== 'income')
  return {
    id: s.id,
    name: s.name,
    amount: s.total_amount_minor,
    ...(s.user_amount_minor !== null && s.user_amount_minor < s.total_amount_minor ? {own: s.user_amount_minor} : {}),
    start: s.start_date,
    interval: intervals[s.frequency] ?? 1,
    categoryId: category?.id ?? s.category,
    ...(s.wallet_id ? {walletId: s.wallet_id} : {}),
    active: s.is_active,
    ...(s.cancel_effective_date ? {cancelOn: s.cancel_effective_date} : {}),
  }
}

export function toBank(b: ApiBank): Bank {
  return {
    id: b.id,
    name: b.name,
    ...(b.anchor_balance_minor !== null && b.anchored_at
      ? {reference: {balance: b.anchor_balance_minor, at: b.anchored_at, ...(b.last_offset_minor ? {difference: b.last_offset_minor} : {})}} : {}),
  }
}

type Extracted = Record<string, unknown>
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)

/** Propuesta de un correo a partir de lo que extrajo el lector (formato de la API o del prompt). */
function proposalOf(email: ApiBankEmail, txs: Map<string, ApiTransaction>): Mail['proposal'] {
  const linked = (email.transaction_ids ?? []).map(id => txs.get(id)).find(Boolean)
  if (linked) {
    const {date} = localDay(linked.occurred_at)
    return {
      kind: linked.kind === 'income' ? 'income' : 'expense', amount: linked.amount_minor, date, concept: linked.concept,
      ...(linked.financial_account ? {bank: linked.financial_account.name} : {}),
      ...(linked.category ? {categoryId: linked.category.id} : {}),
    }
  }
  const first = (Array.isArray(email.extracted_movements) ? email.extracted_movements[0] : undefined) as Extracted | undefined
  const minor = num(first?.amount_minor)
  const euros = num(first?.importe)
  const kindText = String(first?.kind ?? first?.tipo ?? 'expense')
  const when = String(first?.occurred_at ?? first?.fecha ?? email.received_at ?? email.created_at)
  return {
    kind: kindText === 'income' || kindText === 'ingreso' ? 'income' : 'expense',
    amount: Number.isFinite(minor) ? Math.abs(Math.round(minor)) : Number.isFinite(euros) ? Math.abs(Math.round(euros * 100)) : 0,
    date: /^\d{4}-\d{2}-\d{2}$/.test(when) ? when : localDay(when).date,
    concept: String(first?.concept ?? first?.descripcion ?? email.subject ?? 'Movimiento del banco'),
  }
}

export function toMail(email: ApiBankEmail, txs: Map<string, ApiTransaction>): Mail {
  const status: Mail['status'] = email.status === 'discarded' ? 'dismissed'
    : email.status === 'processed' ? 'automatic'
    : 'pending'
  return {
    id: email.id,
    subject: email.subject ?? 'Aviso del banco',
    sender: email.sender ?? '',
    at: email.received_at ?? email.created_at,
    reason: email.error_reason ?? (status === 'pending' ? 'Necesita tu revisión' : 'Registrado automáticamente'),
    body: email.body ?? '',
    proposal: proposalOf(email, txs),
    status,
    movementIds: email.transaction_ids ?? [],
    ...(email.processed_at ? {processedAt: email.processed_at} : {}),
  }
}

const changeSet = (values: Record<string, unknown> | undefined): ChangeSet | undefined => {
  if (!values) return undefined
  const pick = (key: string) => (typeof values[key] === 'string' ? values[key] as string : undefined)
  const set: Partial<ChangeSet> = {}
  if ('concept' in values) set.concept = pick('concept') ?? ''
  if ('category_id' in values) set.categoryId = pick('category_id')
  if ('wallet_id' in values) set.walletId = pick('wallet_id')
  if ('subscription_id' in values) set.subscriptionId = pick('subscription_id')
  return set as ChangeSet
}

export function toRevisions(items: ApiReviewHistoryItem[]): Revision[] {
  return items.map(item => {
    const effect = item.transaction_id ? item.effects?.[item.transaction_id] : Object.values(item.effects ?? {})[0]
    return {
      id: item.id,
      at: item.created_at,
      ...(item.transaction_id ? {movementId: item.transaction_id} : {}),
      ...(effect?.before ? {before: changeSet(effect.before)} : {}),
      ...(effect?.after ? {after: changeSet(effect.after)} : {}),
      reason: item.reason ?? 'Revisión automática',
      reversible: !item.reverted,
      ...(item.reverted ? {undone: true} : {}),
    }
  })
}

export function toConnection(c: ApiConnection): Connection {
  return {
    id: c.id,
    app: c.client_name ?? 'Asistente',
    destination: c.redirect_host ?? c.application,
    write: c.write,
    since: c.created_at ?? new Date(0).toISOString(),
    ...(c.last_used_at ? {lastActive: c.last_used_at} : {}),
  }
}

export function toSettings(s: ApiSettings | null, theme?: string | null, previous?: Settings): Settings {
  const base = previous ?? newSettings()
  const period: Settings['period'] = s?.period_start === 'payroll' ? 'salary'
    : typeof s?.period_start === 'number' ? s.period_start
    : /^\d+$/.test(String(s?.period_start ?? '')) ? Number(s!.period_start) : base.period
  return {
    ...base,
    theme: theme === 'dark' || theme === 'light' || theme === 'system' ? theme : base.theme,
    period,
    small: s?.small_purchase_threshold_minor ?? base.small,
    ...(s?.weekly_hours ? {hours: s.weekly_hours} : {}),
  }
}

/** Monta el libro completo. `previous` conserva lo que solo vive en este dispositivo (filtros guardados…). */
export function toBook(snapshot: ApiSnapshot, previous?: Book): Book {
  const walletMap = new Map(snapshot.wallets.map(w => [w.id, w]))
  const txMap = new Map(snapshot.transactions.map(t => [t.id, t]))
  const posted = snapshot.transactions.filter(t => t.status !== 'voided')
  const sortedWallets = [...snapshot.wallets].sort((a, b) => a.sort_order - b.sort_order)

  // El color va por posición entre las carteras activas, como en el front anterior.
  const activeIds = sortedWallets.filter(w => w.is_active).map(w => w.id)
  const position = (w: ApiWallet, i: number) => (w.is_active ? activeIds.indexOf(w.id) : i)

  const compensations: Compensation[] = []
  const dismissedDuplicates = new Set<string>()
  const dismissedPairs = new Set<string>()
  for (const tx of posted) {
    if (tx.kind === 'expense') {
      for (const c of tx.compensations ?? []) {
        compensations.push({id: `${c.transaction_id}|${tx.id}`, incomeId: c.transaction_id, expenseId: tx.id, amount: c.amount_minor})
      }
    }
    for (const other of tx.dismissed_duplicate_ids ?? []) dismissedDuplicates.add(pairKey(tx.id, other))
    for (const other of tx.dismissed_compensation_ids ?? []) dismissedPairs.add(pairKey(tx.id, other))
  }

  return {
    wallets: sortedWallets.map((w, i) => toWallet(w, position(w, i))),
    categories: snapshot.categories.map(c => toCategory(c, snapshot.categoryWallets[c.id] ?? (c.code ? snapshot.categoryWallets[c.code] : undefined))),
    movements: posted.flatMap(tx => toMovements(tx, walletMap)),
    compensations,
    banks: snapshot.banks.filter(b => b.is_active !== false).map(toBank),
    subscriptions: snapshot.subscriptions.map(s => toSubscription(s, snapshot.categories)),
    mail: snapshot.emails.map(e => toMail(e, txMap)),
    connections: (snapshot.connections ?? []).map(toConnection),
    revisions: [...toQuestions(snapshot.questions ?? {items: [], errors: []}), ...toRevisions(snapshot.reviews)],
    dismissedPairs: [...dismissedPairs],
    dismissedDuplicates: [...dismissedDuplicates],
    dismissedServices: previous?.dismissedServices ?? [],
    ignoredPrices: previous?.ignoredPrices ?? [],
    settings: toSettings(snapshot.settings, snapshot.theme, previous?.settings),
  }
}
