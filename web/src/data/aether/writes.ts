/**
 * Escrituras sobre aether-backend.
 *
 * Las pantallas siguen describiendo cada cambio como una operación sobre el libro (`commit(op)`).
 * Aquí se compara el libro antes y después de aplicarla en una copia y cada diferencia se traduce
 * a su llamada REST. Lo que el servidor calcula por su cuenta (saldos, deudas, repartos de nómina,
 * reservas de suscripciones) no se envía nunca: se vuelve a leer después.
 *
 * Las operaciones que mueven dinero entre carteras con reglas propias (traspasos, préstamos,
 * retirar una cartera, cubrir el mínimo, devolver una deuda, convertir o reasignar un movimiento)
 * no se deducen del diff: la pantalla pasa su llamada explícita (`Remote`).
 */
import type {Bank, Book, Category, Movement, Subscription, Wallet} from '../../domain/model'
import {api, getAllPages} from './client'
import {apiTransactionId} from './book'
import type {ApiSubscriptionFrequency} from './types'

const F = '/api/v1/flowt'

/** Llamada explícita para una operación que el diff no puede deducir. */
export type Remote = () => Promise<unknown>

/** Lo que solo vive en este dispositivo: aspecto de carteras y categorías (la API no lo guarda). */
export interface Looks {wallets: Record<string, {color: string; icon: string}>; categories: Record<string, {color: string; icon: string}>}

export class UnsupportedWrite extends Error {}

const byId = <T extends {id: string}>(list: T[]) => new Map(list.map(x => [x.id, x]))
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Instante ISO de una fecha civil (y hora, si se conoce) en la zona del navegador. */
export function occurredAt(date: string, time?: string): string {
  const d = new Date(`${date}T${time ?? '12:00'}`)
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString()
}

export function walletBody(w: Wallet, ids: (id?: string) => string | undefined) {
  return {
    name: w.name.trim(),
    wallet_type: w.kind === 'cash' ? 'cash' : w.kind === 'subscriptions' ? 'subscriptions' : w.kind === 'internal' ? 'internal' : w.main ? 'primary' : 'standard',
    allocation_type: w.remainder ? 'remainder' : w.rule.type === 'fixed' ? 'fixed' : w.rule.type === 'percent' ? 'percentage' : 'none',
    fixed_allocation_minor: !w.remainder && w.rule.type === 'fixed' ? w.rule.value : null,
    allocation_basis_points: !w.remainder && w.rule.type === 'percent' ? w.rule.value : null,
    goal_amount_minor: w.goal && w.goal > 0 ? w.goal : null,
    cap_at_goal: !!w.cap,
    extra_allocation_minor: w.extra?.amount ?? null,
    extra_allocation_months: w.extra?.months?.length ? [...new Set(w.extra.months)].sort((a, b) => a - b) : null,
    top_up_source_wallet_id: ids(w.minimum?.lenderId) ?? null,
    top_up_target_minor: w.minimum?.amount ?? null,
  }
}

const frequencies: Record<Subscription['interval'], ApiSubscriptionFrequency> = {1: 'monthly', 3: 'quarterly', 6: 'semiannual', 12: 'annual'}
/** Categoría de gasto de Flowt → catálogo propio de suscripciones de la API. */
const subscriptionCategoryFor = (code: string | undefined, previous?: string) => {
  if (code === 'salud') return 'fitness'
  if (code === 'tecnologia') return 'software'
  if (code === 'ocio') return previous && ['streaming', 'musica', 'gaming', 'noticias'].includes(previous) ? previous : 'streaming'
  return previous && code === undefined ? previous : 'otros'
}

/** Lo que la pantalla necesita de la API para traducir: códigos de categoría y categoría original de cada suscripción. */
export interface WriteContext {
  categoryCodes: Map<string, string | null>
  subscriptionCategories: Map<string, string>
  receipts: Set<string>
}

export function subscriptionBody(s: Subscription, ctx: WriteContext, ids: (id?: string) => string | undefined) {
  const own = s.own !== undefined && s.own > 0 && s.own < s.amount ? s.own : null
  return {
    name: s.name.trim(),
    total_amount_minor: s.amount,
    user_amount_minor: own,
    frequency: frequencies[s.interval],
    start_date: s.start,
    payment_day: Math.min(31, Math.max(1, Number(s.start.slice(8, 10)) || 1)),
    category: subscriptionCategoryFor(ctx.categoryCodes.get(s.categoryId) ?? undefined, ctx.subscriptionCategories.get(s.id)),
    is_active: s.active,
    wallet_id: ids(s.walletId) ?? null,
    cancel_effective_date: s.cancelOn ?? null,
  }
}

const receiptBody = (m: Movement) => {
  const t = m.ticket!
  const people = t.people.length ? t.people : []
  return {
    merchant: t.merchant,
    scanned: true,
    lines: t.lines.map(l => ({description: l.description, amount_minor: l.amount, ...(people.length && l.people.length ? {people: l.people.map(p => people.indexOf(p)).filter(i => i >= 0)} : {})})),
    ...(people.length ? {people: people.map((p, i) => ({name: p, is_me: i === 0}))} : {}),
  }
}

type Step = {label: string; run: () => Promise<void>}

/**
 * Traduce los cambios de `before` a `after` en llamadas a la API, en un orden que respeta las
 * dependencias (bancos y carteras antes que los movimientos que los usan).
 */
export function planWrites(before: Book, after: Book, ctx: WriteContext, created = new Map<string, string>()): Step[] {
  const steps: Step[] = []
  /** Ids locales recién creados → ids del servidor (se rellenan al ejecutar). */
  const ids = (id?: string) => (id ? created.get(id) ?? id : undefined)
  const add = (label: string, run: () => Promise<void>) => steps.push({label, run})

  // --- Bancos ---
  const banksBefore = byId(before.banks), banksAfter = byId(after.banks)
  const bankId = (name?: string) => {
    if (!name) return undefined
    const bank = after.banks.find(b => b.name.toLowerCase() === name.toLowerCase())
    return bank ? ids(bank.id) : undefined
  }
  for (const bank of after.banks) {
    const old = banksBefore.get(bank.id)
    if (!old) {
      add('banco', async () => {
        const {data} = await api.post<{data: {id: string}}>(`${F}/banks`, {name: bank.name.trim()})
        created.set(bank.id, data.id)
        if (bank.reference) await anchor(data.id, bank)
      })
    } else {
      if (old.name !== bank.name) add('banco', async () => { await api.patch(`${F}/banks/${bank.id}`, {name: bank.name.trim()}) })
      if (bank.reference && !same(old.reference, bank.reference)) add('saldo del banco', () => anchor(bank.id, bank))
    }
  }
  for (const bank of before.banks) if (!banksAfter.has(bank.id)) add('quitar banco', async () => { await api.delete(`${F}/banks/${bank.id}`) })

  // --- Carteras ---
  const walletsBefore = byId(before.wallets)
  const newCash = new Set<string>()
  /** Carteras de efectivo que crea el propio servidor al retirar efectivo. */
  const serverCash = new Set<string>()
  const demoted: Step[] = [], others: Step[] = []
  for (const w of after.wallets) {
    const old = walletsBefore.get(w.id)
    if (!old) {
      if (w.kind === 'cash') newCash.add(w.id)
      others.push({label: 'cartera', run: async () => {
        if (serverCash.has(w.id)) return
        const existing = w.kind === 'cash' ? await cashWallet() : undefined
        if (existing) { created.set(w.id, existing); return }
        const {data} = await api.post<{data: {id: string}}>(`${F}/wallets`, walletBody(w, ids))
        created.set(w.id, data.id)
      }})
      continue
    }
    if (old.active && !w.active) throw new UnsupportedWrite('Retirar una cartera necesita su propia llamada.')
    const a = walletBody(old, ids), b = walletBody(w, ids)
    const patch = Object.fromEntries(Object.entries(b).filter(([k, v]) => !same(a[k as keyof typeof a], v)))
    if (!old.active && w.active) patch.is_active = true
    if (Object.keys(patch).length) {
      const step = {label: 'cartera', run: async () => { await api.patch(`${F}/wallets/${w.id}`, patch) }}
      // Primero se quita «principal» o «remanente» a la que lo pierde y luego se da a la nueva.
      ;(old.main && !w.main || old.remainder && !w.remainder ? demoted : others).push(step)
    }
  }
  steps.push(...demoted, ...others)
  const order = (list: Wallet[]) => list.filter(w => w.active).sort((x, y) => x.priority - y.priority).map(w => w.id)
  if (!same(order(before.wallets), order(after.wallets)) && after.wallets.every(w => walletsBefore.has(w.id))) {
    add('orden de carteras', async () => { await api.put(`${F}/wallets/order`, {wallet_ids: order(after.wallets)}) })
  }

  // --- Categorías ---
  const categoriesBefore = byId(before.categories), categoriesAfter = byId(after.categories)
  for (const c of after.categories) {
    const old = categoriesBefore.get(c.id)
    if (!old) {
      add('categoría', async () => {
        const {data} = await api.post<{data: {id: string}}>(`${F}/categories`, {label: c.name.trim(), kind: c.kind})
        created.set(c.id, data.id)
        if (c.walletId) await categoryWallet(data.id, ids(c.walletId))
      })
      continue
    }
    if (old.name !== c.name) add('categoría', async () => { await api.patch(`${F}/categories/${c.id}`, {label: c.name.trim()}) })
    if (old.walletId !== c.walletId) add('categoría y cartera', () => categoryWallet(c.id, ids(c.walletId)))
  }
  for (const c of before.categories) if (!categoriesAfter.has(c.id)) add('borrar categoría', async () => { await api.delete(`${F}/categories/${c.id}`) })

  // --- Suscripciones ---
  const subsBefore = byId(before.subscriptions), subsAfter = byId(after.subscriptions)
  for (const s of after.subscriptions) {
    const old = subsBefore.get(s.id)
    if (!old) {
      add('suscripción', async () => {
        const {data} = await api.post<{data: {id: string}}>(`${F}/subscriptions`, subscriptionBody(s, ctx, ids))
        created.set(s.id, data.id)
      })
      continue
    }
    const a = subscriptionBody(old, ctx, ids), b = subscriptionBody(s, ctx, ids)
    const patch = Object.fromEntries(Object.entries(b).filter(([k, v]) => !same(a[k as keyof typeof a], v)))
    if (Object.keys(patch).length) add('suscripción', async () => { await api.patch(`${F}/subscriptions/${s.id}`, patch) })
  }
  for (const s of before.subscriptions) if (!subsAfter.has(s.id)) add('borrar suscripción', async () => { await api.delete(`${F}/subscriptions/${s.id}`) })

  // --- Correos ---
  const handled = new Set<string>()
  const mailBefore = byId(before.mail)
  const movementsAfter = byId(after.movements)
  for (const mail of after.mail) {
    const old = mailBefore.get(mail.id)
    if (!old || old.status !== 'pending' || mail.status === 'pending') continue
    if (mail.status === 'dismissed') { add('descartar correo', async () => { await api.post(`${F}/mail/emails/${mail.id}/discard`) }); continue }
    const movements = mail.movementIds.map(id => movementsAfter.get(id)).filter((m): m is Movement => !!m)
    movements.forEach(m => handled.add(m.id))
    add('aprobar correo', async () => {
      await api.post(`${F}/mail/emails/${mail.id}/approve`, {movements: movements.map(m => ({
        kind: m.kind, concept: m.concept.trim().slice(0, 100) || 'Movimiento', amount_minor: m.amount, currency: 'EUR',
        occurred_at: occurredAt(m.date, m.time), ...(m.walletId ? {wallet_id: ids(m.walletId)} : {}),
      }))})
    })
  }

  // --- Revisiones ---
  const revisionsBefore = byId(before.revisions)
  for (const r of after.revisions) {
    const old = revisionsBefore.get(r.id)
    if (!old) continue
    if (!old.undone && r.undone) {
      if (r.movementId) handled.add(r.movementId)
      add('deshacer revisión', async () => { await api.post(`${F}/reviews/${r.id}/revert`) })
    }
    if (r.answer && r.answer !== old.answer) add('responder', async () => { await api.post(`${F}/reviews/questions/answer`, {question_id: r.id, answer: r.answer}) })
  }

  // --- Movimientos nuevos ---
  const movementsBefore = byId(before.movements)
  const fresh = after.movements.filter(m => !movementsBefore.has(m.id) && !handled.has(m.id))
  const paired = new Set<string>()
  for (const m of fresh) {
    if (paired.has(m.id)) continue
    if (m.pairId && m.internal) {
      const other = fresh.find(x => x.id === m.pairId)
      if (!other) throw new UnsupportedWrite('Operación interna incompleta.')
      paired.add(other.id)
      const out = m.kind === 'expense' ? m : other, into = m.kind === 'expense' ? other : m
      if (m.internal === 'withdrawal' && bankId(out.bank)) {
        // FLOWT-BANCOS-3: con banco es una transferencia a efectivo, para que baje su saldo estimado.
        if (into.walletId) newCash.delete(into.walletId)
        add('retirada de efectivo', async () => {
          const cash = await cashWallet() ?? (await api.post<{data: {id: string}}>(`${F}/wallets`, {name: 'Efectivo', wallet_type: 'cash', allocation_type: 'none'})).data.id
          await api.post(`${F}/transactions`, {kind: 'transfer', concept: out.concept, amount_minor: out.amount, occurred_at: occurredAt(out.date, out.time),
            from_wallet_id: ids(out.walletId), to_wallet_id: cash, financial_account_id: bankId(out.bank)})
        })
        continue
      }
      if (m.internal === 'withdrawal') {
        // El servidor crea o reutiliza la cartera de efectivo en la misma operación.
        if (into.walletId && newCash.has(into.walletId)) serverCash.add(into.walletId)
        add('retirada de efectivo', async () => {
          await api.post(`${F}/wallets/${ids(out.walletId)}/cash-withdrawal`, {amount_minor: out.amount, concept: out.concept, occurred_at: occurredAt(out.date, out.time)})
        })
        continue
      }
      add('traspaso', async () => {
        await api.post(`${F}/transactions`, {
          kind: 'transfer', concept: out.concept, amount_minor: out.amount, occurred_at: occurredAt(out.date, out.time),
          from_wallet_id: ids(out.walletId), to_wallet_id: ids(into.walletId),
          ...(bankId(out.bank) ? {financial_account_id: bankId(out.bank)} : {}),
        })
      })
      continue
    }
    if (m.internal === 'adjustment') {
      add('ajuste', async () => { await api.post(`${F}/wallets/${ids(m.walletId)}/reconcile`, {delta_minor: m.kind === 'income' ? m.amount : -m.amount}) })
      continue
    }
    if (m.internal) throw new UnsupportedWrite('Este tipo de operación interna necesita su propia llamada.')
    const explicit = m.distribution?.allocations.filter(a => a.reason === 'explicit' && a.amount > 0)
    add(m.kind === 'income' ? 'ingreso' : 'gasto', async () => {
      const {data} = await api.post<{data: {id: string}}>(`${F}/transactions`, {
        kind: m.kind, concept: m.concept.trim() || 'Movimiento', amount_minor: m.amount, occurred_at: occurredAt(m.date, m.time),
        // Sin cartera, el servidor aplica el reparto de la nómina (ingreso) o la cartera por defecto (gasto).
        ...(explicit?.length ? {entries: explicit.map(a => ({wallet_id: ids(a.walletId), amount_minor: a.amount}))}
          : m.walletId ? {wallet_id: ids(m.walletId)} : {}),
        ...(m.categoryId && m.confirmed !== false ? {category_id: ids(m.categoryId)} : {}),
        ...(m.method === 'bank' && bankId(m.bank) ? {financial_account_id: bankId(m.bank)} : {}),
        ...(m.subscriptionId ? {subscription_id: ids(m.subscriptionId)} : {}),
        ...(m.note ? {notes: m.note} : {}),
      })
      created.set(m.id, data.id)
      if (m.ticket) await api.put(`${F}/transactions/${data.id}/receipt`, receiptBody(m))
    })
  }

  // --- Movimientos borrados: se anulan (una vez por transacción, aunque tenga dos patas) ---
  const voided = new Set<string>()
  for (const m of before.movements) {
    if (movementsAfter.has(m.id)) continue
    const id = apiTransactionId(m.id)
    if (voided.has(id)) continue
    voided.add(id)
    add('anular', async () => { await api.post(`${F}/transactions/${id}/void`) })
  }

  // --- Movimientos editados ---
  for (const m of after.movements) {
    const old = movementsBefore.get(m.id)
    if (!old || handled.has(m.id)) continue
    const id = apiTransactionId(m.id)
    if (old.kind !== m.kind || old.amount !== m.amount) throw new UnsupportedWrite('Convertir un movimiento necesita su propia llamada.')
    if (old.walletId !== m.walletId && !m.internal) throw new UnsupportedWrite('Cambiar la cartera de un movimiento necesita su propia llamada.')
    const own = !m.internal
    const edit: Record<string, unknown> = {}
    const patch: Record<string, unknown> = {}
    if (old.concept !== m.concept) (own ? edit : patch)[own ? 'name' : 'concept'] = m.concept.trim()
    const confirmedNow = m.categoryId && (old.categoryId !== m.categoryId || (!old.confirmed && m.confirmed))
    if (confirmedNow) edit.category_id = ids(m.categoryId)
    if (old.categoryId && !m.categoryId) patch.category_id = null
    if ((old.note ?? '') !== (m.note ?? '')) patch.notes = m.note || null
    if (old.bank !== m.bank) patch.financial_account_id = bankId(m.bank) ?? null
    if (old.subscriptionId !== m.subscriptionId) patch.subscription_id = ids(m.subscriptionId) ?? null
    if (old.date !== m.date || old.time !== m.time) patch.occurred_at = occurredAt(m.date, m.time)
    if (Object.keys(edit).length) {
      if (own) add('editar movimiento', async () => { await api.post(`${F}/transactions/${id}/edit`, edit) })
      else Object.assign(patch, edit.category_id ? {category_id: edit.category_id} : {})
    }
    if (Object.keys(patch).length) add('editar movimiento', async () => { await api.patch(`${F}/transactions/${id}`, patch) })
    if (!same(old.ticket, m.ticket)) {
      add('ticket', async () => {
        if (m.ticket) await api.put(`${F}/transactions/${id}/receipt`, receiptBody(m))
        else if (ctx.receipts.has(id)) await api.delete(`${F}/transactions/${id}/receipt`)
      })
    }
  }

  // --- Compensaciones ---
  const key = (c: {incomeId: string; expenseId: string}) => `${c.incomeId}|${c.expenseId}`
  const compBefore = new Map(before.compensations.map(c => [key(c), c]))
  const compAfter = new Map(after.compensations.map(c => [key(c), c]))
  for (const [k, c] of compBefore) {
    const now = compAfter.get(k)
    if (!now || now.amount !== c.amount) add('deshacer compensación', async () => { await api.delete(`${F}/transactions/${apiTransactionId(c.expenseId)}/compensations/${apiTransactionId(c.incomeId)}`) })
  }
  const grouped = new Map<string, {transaction_id: string; amount_minor: number}[]>()
  for (const [k, c] of compAfter) {
    const old = compBefore.get(k)
    if (old && old.amount === c.amount) continue
    const list = grouped.get(c.expenseId) ?? []
    list.push({transaction_id: c.incomeId, amount_minor: c.amount})
    grouped.set(c.expenseId, list)
  }
  for (const [expense, allocations] of grouped) {
    add('compensar', async () => {
      await api.post(`${F}/transactions/${apiTransactionId(ids(expense)!)}/compensations`, {
        allocations: allocations.map(a => ({transaction_id: apiTransactionId(ids(a.transaction_id)!), amount_minor: a.amount_minor})),
      })
    })
  }

  // --- Avisos descartados ---
  const incomeOf = (a: string, b: string) => (movementsAfter.get(a)?.kind === 'income' ? [a, b] : [b, a])
  for (const pair of after.dismissedPairs) {
    if (before.dismissedPairs.includes(pair)) continue
    const [income, expense] = incomeOf(...(pair.split('|') as [string, string]))
    add('descartar propuesta', async () => { await api.post(`${F}/transactions/${apiTransactionId(income)}/compensation-proposals/${apiTransactionId(expense)}/dismiss`) })
  }
  for (const pair of after.dismissedDuplicates) {
    if (before.dismissedDuplicates.includes(pair)) continue
    const [a, b] = pair.split('|')
    add('descartar duplicado', async () => { await api.post(`${F}/transactions/${apiTransactionId(a)}/duplicates/${apiTransactionId(b)}/dismiss`) })
  }

  // --- Conexiones de asistentes ---
  const connectionsAfter = byId(after.connections)
  for (const c of before.connections) {
    if (!connectionsAfter.has(c.id)) add('revocar acceso', async () => { await api.delete(`/api/v1/account/mcp-connections/${encodeURIComponent(c.id)}`) })
  }

  return steps
}

async function anchor(id: string, bank: Bank) {
  await api.put(`${F}/banks/${id}/anchor`, {balance_minor: bank.reference!.balance, offset_minor: bank.reference!.difference ?? null})
}

async function categoryWallet(categoryId: string, walletId: string | undefined) {
  await api.put(`${F}/reviews/category-wallets/${categoryId}`, {wallet_id: walletId ?? null})
}

export async function withoutBankIds(): Promise<string[]> {
  const [items, {data: wallets}] = await Promise.all([
    getAllPages<{id: string; kind: string; entries: {wallet_id: string}[]}>(`${F}/transactions`, {financial_account_id: 'none', per_page: 500}, 200),
    api.get<{data: {id: string; wallet_type: string}[]}>(`${F}/wallets`, {include_inactive: 1}),
  ])
  const cash = new Set(wallets.filter(w => w.wallet_type === 'cash' || w.wallet_type === 'internal').map(w => w.id))
  return items.filter(t => (t.kind === 'income' || t.kind === 'expense') && !t.entries.every(e => cash.has(e.wallet_id))).map(t => t.id)
}

async function cashWallet(): Promise<string | undefined> {
  const {data} = await api.get<{data: {id: string; wallet_type: string; is_active: boolean}[]}>(`${F}/wallets`)
  return data.find(w => w.wallet_type === 'cash' && w.is_active)?.id
}

/**
 * Aspecto local (color e icono): solo se guarda el que la persona cambia; el resto sigue saliendo de la
 * posición y el nombre. `created` traduce el id provisional de lo recién creado al del servidor.
 */
export function looksOf(before: Book, after: Book, previous: Looks, created: Map<string, string> = new Map()): Looks {
  const pick = (old: (Wallet | Category)[], list: (Wallet | Category)[], saved: Looks['wallets']) => {
    const known = new Map(old.map(x => [x.id, x]))
    const result = {...saved}
    for (const x of list) {
      const was = known.get(x.id)
      if (!was || was.color !== x.color || was.icon !== x.icon) result[created.get(x.id) ?? x.id] = {color: x.color, icon: x.icon}
    }
    return result
  }
  return {wallets: pick(before.wallets, after.wallets, previous.wallets), categories: pick(before.categories, after.categories, previous.categories)}
}

// --- Operaciones con llamada propia ---

export const remote = {
  transfer: (from: string, to: string, amount: number, concept = 'Traspaso entre carteras'): Remote => () =>
    api.post(`${F}/transactions`, {kind: 'transfer', concept, amount_minor: amount, occurred_at: new Date().toISOString(), from_wallet_id: from, to_wallet_id: to}),
  lend: (lender: string, borrower: string, amount: number, months: number): Remote => () =>
    api.post(`${F}/wallets/${borrower}/loan`, {lender_wallet_id: lender, amount_minor: amount, months}),
  topUp: (wallet: string): Remote => () => api.post(`${F}/wallets/${wallet}/top-up`),
  settleDebt: (wallet: string): Remote => () => api.post(`${F}/wallets/${wallet}/debt/settle`),
  retire: (wallet: string, manual?: {walletId: string; amount: number}[], assumeDebt?: string): Remote => () =>
    api.post(`${F}/wallets/${wallet}/close`, assumeDebt ? {mode: 'debt', debt_assignee_wallet_id: assumeDebt}
      : manual ? {mode: 'manual', allocations: manual.map(a => ({wallet_id: a.walletId, amount_minor: a.amount}))}
      : {mode: 'auto'}),
  /** Gasto a otra cartera: el servidor devuelve el dinero con las mismas reglas que la revisión. */
  reassign: (movement: string, wallet: string): Remote => () => api.post(`${F}/transactions/${apiTransactionId(movement)}/edit`, {wallet_id: wallet}),
  /** Convierte gasto ↔ ingreso reescribiendo la transacción completa. */
  convert: (m: Movement, wallet?: string, rules?: {walletId: string; amount: number}[]): Remote => async () => {
    const id = apiTransactionId(m.id)
    const {data: tx} = await api.get<{data: {concept: string; amount_minor: number; occurred_at: string; financial_account: {id: string} | null; notes: string | null}}>(`${F}/transactions/${id}`)
    const toIncome = m.kind === 'expense'
    await api.post(`${F}/transactions/${id}/correct`, {
      concept: tx.concept, amount_minor: tx.amount_minor, occurred_at: tx.occurred_at,
      financial_account_id: tx.financial_account?.id ?? null, subscription_id: null, notes: tx.notes,
      kind: toIncome ? 'income' : 'expense', category_id: null,
      ...(toIncome ? (rules?.length ? {entries: rules.filter(r => r.amount > 0).map(r => ({wallet_id: r.walletId, amount_minor: r.amount}))} : {}) : {wallet_id: wallet}),
    })
  },
  /** Todo el historial sin banco, no solo lo cargado; el efectivo y lo interno nunca llevan banco. */
  assignAllWithoutBank: (bank: string): Remote => async () => {
    for (const id of await withoutBankIds()) await api.patch(`${F}/transactions/${id}`, {financial_account_id: bank})
  },
  assignBank: (bank: string, movements: string[]): Remote => async () => {
    for (const id of new Set(movements.map(apiTransactionId))) await api.patch(`${F}/transactions/${id}`, {financial_account_id: bank})
  },
}

export async function runSteps(steps: Step[]) {
  for (const step of steps) await step.run()
}
