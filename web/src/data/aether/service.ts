/**
 * Puerto de datos sobre aether-backend: sesión Sanctum por cookie y API REST de Flowt.
 *
 * Lee todo el libro del servidor y traduce cada cambio de las pantallas a su llamada (`writes.ts`).
 * El navegador nunca calcula ni sube saldos: después de cada cambio se vuelven a leer.
 */
import type {Account, Book, Settings, Ticket} from '../../domain/model'
import {api, ApiError, apiUpload, getAllPages} from './client'
import {connectRealtime, onResourceChanged} from './realtime'
import {getApiSession, loginWithPassword, logoutApi, startGoogleLogin} from './session'
import {toBook, toConnection, type ApiConnection, type ApiReviewHistoryItem, type ApiReviewQuestions, type ApiSnapshot} from './book'
import {previousDismissals, previousPeople} from './previous'
import {looksOf, planWrites, runSteps, UnsupportedWrite, type Looks, type Remote, type WriteContext} from './writes'
import type {ApiBank, ApiBankEmail, ApiCategory, ApiSettings, ApiSubscription, ApiTransaction, ApiUser, ApiWallet} from './types'

export const aetherEnabled = import.meta.env.VITE_DATA_SOURCE === 'api'

const F = '/api/v1/flowt'

export class AetherError extends Error {
  status: number
  constructor(message: string, status = 0) { super(message); this.status = status }
}

const wrap = async <T>(task: Promise<T>): Promise<T> => {
  try { return await task }
  catch (e) {
    if (e instanceof ApiError) throw new AetherError(e.userMessage, e.status)
    throw e
  }
}

export const toAccount = (u: ApiUser): Account => ({id: u.id, name: u.name, email: u.email, mode: u.has_password ? 'password' : 'google', ...(u.google_linked ? {google: true} : {})})

/** La cuenta abierta según `session.ts`, o el motivo por el que no se ha podido entrar. */
function signedAccount(): Account {
  const {status, user, error} = getApiSession()
  if (status === 'signed-in' && user) return toAccount(user)
  if (status === 'no-access') throw new AetherError('Esta cuenta no tiene acceso a Flowt.', 403)
  throw new AetherError(error ?? 'No se ha podido abrir la sesión.', 401)
}

export async function passwordSignIn(email: string, password: string): Promise<Account> {
  await wrap(loginWithPassword(email, password))
  return signedAccount()
}

/** En la web la página se va a Google y no vuelve de aquí; en la app la sesión se abre en el sitio. */
export async function googleSignIn(): Promise<Account> {
  await startGoogleLogin()
  if (!window.FlowtNative) return new Promise<Account>(() => {})
  return signedAccount()
}

export const signOut = () => wrap(logoutApi())

/** Ajustes que solo existen en este dispositivo (la API no los guarda). */
type DeviceOnly = Pick<Settings, 'reference' | 'horizon' | 'readReports' | 'savedFilters' | 'recentNames' | 'notifications'> & Pick<Book, 'dismissedServices' | 'ignoredPrices'> & {custom?: Looks}
const deviceKey = (id: string) => 'flowt.aether.device.' + id
function readDevice(id: string): Partial<DeviceOnly> {
  try { return JSON.parse(localStorage.getItem(deviceKey(id)) ?? '{}') as Partial<DeviceOnly> }
  catch { return {} }
}
function writeDevice(id: string, b: Book) {
  const {reference, horizon, readReports, savedFilters, recentNames, notifications} = b.settings
  const value: DeviceOnly = {reference, horizon, readReports, savedFilters, recentNames, notifications, dismissedServices: b.dismissedServices, ignoredPrices: b.ignoredPrices, custom: readDevice(id).custom}
  localStorage.setItem(deviceKey(id), JSON.stringify(value))
}
function writeLooks(id: string, before: Book, after: Book, created: Map<string, string>) {
  const device = readDevice(id)
  const custom = looksOf(before, after, device.custom ?? {wallets: {}, categories: {}}, created)
  localStorage.setItem(deviceKey(id), JSON.stringify({...device, custom}))
}

/** Movimientos recientes al abrir; el historial completo se pide aparte. */
const RECENT_MONTHS = 13
const isoDay = (d: Date) => d.toISOString().slice(0, 10)

type Part = 'wallets' | 'categories' | 'transactions' | 'banks' | 'subscriptions' | 'pending' | 'processed' | 'reviews' | 'configuration' | 'settings' | 'me' | 'connections' | 'questions'
/** Lo último leído de cada parte, para releer solo lo que cambia: el servidor corta a 120 peticiones por minuto. */
let cache: {id: string; all: boolean; parts: Partial<Record<Part, unknown>>; read: Partial<Record<Part, number>>} | undefined
let dirty = new Set<Part>()
let everything = false

/** Qué partes toca cada recurso que anuncia el servidor (o que acabamos de escribir). */
const AFFECTS: Record<string, Part[]> = {
  transactions: ['transactions', 'wallets', 'banks', 'reviews', 'questions'],
  wallets: ['wallets', 'configuration'],
  categories: ['categories', 'configuration'],
  banks: ['banks'],
  subscriptions: ['subscriptions'],
  bank_emails: ['pending', 'processed', 'transactions', 'wallets', 'banks'],
  settings: ['settings', 'me'],
  connections: ['connections'],
}

/** Marca qué releer en la próxima carga; lo que no se reconoce obliga a releerlo todo. */
export function invalidate(resource: string) {
  const parts = AFFECTS[resource]
  if (!parts) everything = true
  else for (const part of parts) dirty.add(part)
}

async function snapshot(id: string, all: boolean, ticket: number): Promise<ApiSnapshot> {
  const from = new Date(); from.setMonth(from.getMonth() - RECENT_MONTHS); from.setDate(1)
  const optional = <T>(task: Promise<T>, fallback: T) => task.catch(e => {
    if (e instanceof ApiError && (e.status === 401 || e.status === 419)) throw e
    return fallback
  })
  const loaders = {
    wallets: () => api.get<{data: ApiWallet[]}>(`${F}/wallets`, {include_inactive: 1}).then(r => r.data),
    categories: () => api.get<{data: ApiCategory[]}>(`${F}/categories`).then(r => r.data),
    transactions: () => getAllPages<ApiTransaction>(`${F}/transactions`, all ? {per_page: 500} : {from: isoDay(from), per_page: 500}, 200),
    banks: () => api.get<{data: ApiBank[]}>(`${F}/banks`).then(r => r.data),
    subscriptions: () => api.get<{data: ApiSubscription[]}>(`${F}/subscriptions`).then(r => r.data),
    pending: () => optional(api.get<{data: ApiBankEmail[]}>(`${F}/mail/emails`, {status: 'needs_review', per_page: 50, include: 'body'}).then(r => r.data), []),
    processed: () => optional(api.get<{data: ApiBankEmail[]}>(`${F}/mail/emails`, {status: 'processed', per_page: 50}).then(r => r.data), []),
    reviews: () => optional(api.get<{data: {items: ApiReviewHistoryItem[]}}>(`${F}/reviews/history`, {limit: 50}).then(r => r.data.items), []),
    configuration: () => optional(api.get<{data: {configuration: {category_wallets: Record<string, string>}}}>(`${F}/reviews/configuration`).then(r => r.data.configuration.category_wallets ?? {}), {}),
    settings: () => optional(api.get<{data: ApiSettings}>(`${F}/settings`).then(r => r.data), null),
    me: () => optional(api.get<{user: ApiUser}>('/api/v1/auth/me').then(r => r.user), getApiSession().user),
    connections: () => optional(api.get<{data: ApiConnection[]}>('/api/v1/account/mcp-connections', {application: 'flowt'}).then(r => r.data), []),
    questions: () => optional(api.get<{data: ApiReviewQuestions}>(`${F}/reviews/questions`).then(r => r.data), {items: [], errors: []}),
  }
  const known = cache?.id === id ? cache : undefined
  // Sin nada marcado (entrar, volver a la ventana, sondeo) se relee todo; al pedir el historial, los movimientos.
  const wider = known && all && !known.all
  if (known && known.all !== all) dirty.add('transactions')
  const partial = known && !everything && (dirty.size > 0 || wider)
  const wanted = partial ? [...dirty] : Object.keys(loaders) as Part[]
  dirty = new Set(); everything = false
  let values: unknown[]
  try { values = await Promise.all(wanted.map(part => loaders[part]())) }
  catch (e) { for (const part of wanted) dirty.add(part); throw e }
  const next = known ?? (cache = {id, all, parts: {}, read: {}})
  next.all = all
  // Una lectura que empezó antes no pisa lo que ya trajo otra posterior.
  wanted.forEach((part, i) => {
    if ((next.read[part] ?? 0) > ticket) return
    next.read[part] = ticket
    next.parts[part] = values[i]
  })
  const v = next.parts as {[K in Part]: Awaited<ReturnType<typeof loaders[K]>>}
  return {
    wallets: v.wallets, categories: v.categories, transactions: v.transactions, banks: v.banks, subscriptions: v.subscriptions,
    emails: [...v.pending, ...v.processed], reviews: v.reviews, questions: v.questions, categoryWallets: v.configuration,
    settings: v.settings, theme: v.me?.preferences?.theme ?? null, connections: v.connections,
  }
}

export interface Loaded {id: string; version: number; book: Book}
let version = 0
/** Una lectura que empezó antes que otra ya aplicada trae datos viejos: se descarta. */
let started = 0
let applied = 0
let current: Loaded | undefined
let context: WriteContext = {categoryCodes: new Map(), subscriptionCategories: new Map(), receipts: new Set()}
let complete = false

export async function loadBook(a: Account, all = false): Promise<Loaded> {
  const ticket = ++started
  const data = await wrap(snapshot(a.id, all, ticket))
  if (ticket < applied && current?.id === a.id) return current
  applied = ticket
  complete = all
  context = {
    categoryCodes: new Map(data.categories.map(c => [c.id, c.code])),
    subscriptionCategories: new Map(data.subscriptions.map(s => [s.id, s.category])),
    receipts: new Set(data.transactions.filter(t => t.receipt).map(t => t.id)),
  }
  const local = readDevice(a.id)
  const previous = current?.id === a.id ? current.book : undefined
  const book = toBook(data, previous)
  Object.assign(book.settings, Object.fromEntries(Object.entries(local).filter(([k]) => k in book.settings)))
  const old = previousDismissals(a.id)
  book.dismissedServices = local.dismissedServices ?? old.services
  book.ignoredPrices = local.ignoredPrices ?? old.prices
  if (!local.recentNames?.length) book.settings.recentNames = previousPeople(a.id)
  for (const w of book.wallets) Object.assign(w, local.custom?.wallets[w.id] ?? {})
  for (const c of book.categories) Object.assign(c, local.custom?.categories[c.id] ?? {})
  current = {id: a.id, version: ++version, book}
  return current
}

const UNSUPPORTED = 'Esta operación todavía no se puede hacer desde aquí. Hazla desde la app actual o desde el asistente.'

/**
 * Aplica `op` sobre una copia para validar con las reglas de la pantalla y traduce el cambio a la API
 * (`writes.ts`); con `remote`, la operación tiene su propia llamada y el diff de datos no se envía.
 * Después se vuelve a leer todo: los saldos siempre son los del servidor.
 */
export async function updateBook(a: Account, expected: number, op: (b: Book) => void, remote?: Remote): Promise<Loaded> {
  if (!current || current.id !== a.id) current = await loadBook(a, complete)
  if (current.version !== expected) throw new AetherError('Los datos han cambiado. Revisa los cambios e inténtalo de nuevo.', 409)
  const before = current.book
  const draft = structuredClone(before)
  op(draft)

  const server: Record<string, unknown> = {}
  if (draft.settings.period !== before.settings.period) server.period_start = draft.settings.period === 'salary' ? 'payroll' : draft.settings.period
  if (draft.settings.small !== before.settings.small) server.small_purchase_threshold_minor = draft.settings.small
  if (draft.settings.hours !== before.settings.hours) server.weekly_hours = draft.settings.hours ?? null

  let steps: Awaited<ReturnType<typeof planWrites>> = []
  const created = new Map<string, string>()
  if (!remote) {
    try { steps = planWrites(before, draft, context, created) }
    catch (e) { if (e instanceof UnsupportedWrite) throw new AetherError(UNSUPPORTED, 501); throw e }
  }
  writeDevice(a.id, draft)
  let saved = false
  try {
    if (Object.keys(server).length) await wrap(api.put(`${F}/settings`, server))
    if (draft.settings.theme !== before.settings.theme) await wrap(api.put('/api/v1/account/preferences', {theme: draft.settings.theme}))
    if (remote) await wrap(remote())
    else await wrap(runSteps(steps))
    // Solo se relee lo que este cambio puede haber movido.
    const touched = (key: 'subscriptions' | 'categories' | 'mail' | 'connections') => JSON.stringify(before[key]) !== JSON.stringify(draft[key])
    for (const resource of ['transactions', 'wallets', ...(touched('subscriptions') ? ['subscriptions'] : []), ...(touched('categories') ? ['categories'] : []),
      ...(touched('mail') ? ['bank_emails'] : []), ...(touched('connections') ? ['connections'] : []), ...(Object.keys(server).length ? ['settings'] : [])]) invalidate(resource)
    saved = true
  } finally {
    // Aunque falle a medias, lo que sí se guardó tiene que verse.
    writeLooks(a.id, before, draft, created)
    if (remote || steps.length) {
      lastWrite = Date.now()
      try { current = await loadBook(a, complete) }
      catch (e) {
        // Lo guardado, guardado está: si falla solo la relectura no se avisa de error, o se repetiría el cambio.
        everything = true
        if (!saved || (e instanceof ApiError && (e.status === 401 || e.status === 419))) throw e
        current = {id: a.id, version: ++version, book: draft}
      }
    }
  }
  if (!remote && !steps.length) {
    applied = ++started
    current = {id: a.id, version: ++version, book: draft}
  }
  return current
}

const REFRESH_DELAY = 600
/** El servidor avisa también de lo que acabamos de guardar y ya releer: esos avisos se juntan y esperan. */
const ECHO_WINDOW = 10_000, ECHO_DELAY = 15_000
let lastWrite = 0

/** Avisos al momento por websocket (Reverb). Sin él, se relee al volver a la ventana y cada minuto. */
export function watchBook(a: Account, refresh: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false, close = () => {}
  const stop = onResourceChanged(event => {
    invalidate(event.resource)
    // Un solo cambio puede avisar de varias cosas a la vez (movimiento, cartera, banco).
    clearTimeout(timer)
    timer = setTimeout(refresh, Date.now() - lastWrite < ECHO_WINDOW ? ECHO_DELAY : REFRESH_DELAY)
  })
  void connectRealtime(a.id).then(end => { if (closed) end(); else close = end })
  const poll = import.meta.env.VITE_REVERB_APP_KEY ? undefined : setInterval(() => { if (!document.hidden) refresh() }, 60_000)
  return () => { closed = true; clearTimeout(timer); clearInterval(poll); stop(); close() }
}

export async function listConnections() {
  const {data} = await wrap(api.get<{data: ApiConnection[]}>('/api/v1/account/mcp-connections', {application: 'flowt'}))
  return data.map(toConnection)
}

/** La dirección que se pega en el asistente la da el servidor. */
export async function connectorUrl(): Promise<string> {
  const page = await wrap(api.get<{mcp_urls?: Record<string, string>}>('/api/v1/account/mcp-connections', {application: 'flowt'}))
  return page.mcp_urls?.flowt ?? ''
}

export async function revokeConnection(id: string): Promise<void> {
  await wrap(api.delete(`/api/v1/account/mcp-connections/${encodeURIComponent(id)}`))
}

interface ApiScan {
  merchant: string; date: string; total_minor: number; currency: string
  category: {id: string; label: string} | null
  lines: {description: string; amount_minor: number}[]
}

/** Lee un ticket con el lector del servidor (Gemini). */
export async function scanReceipt(file: File): Promise<Ticket> {
  const form = new FormData()
  form.append('image', await fitImage(file), 'ticket.jpg')
  const {data} = await wrap(apiUpload<{data: ApiScan}>(`${F}/receipts/scan`, form))
  return {
    merchant: data.merchant, date: data.date, total: data.total_minor, currency: data.currency,
    ...(data.category ? {categoryId: data.category.id} : {}),
    lines: data.lines.map(l => ({description: l.description, amount: l.amount_minor, people: []})),
    people: [],
  }
}

/** El servidor acepta hasta 2 MB: las fotos grandes se reducen a JPEG de 1600 px como máximo. */
async function fitImage(file: File): Promise<Blob> {
  if (file.size <= 1_900_000 && /^image\/(jpeg|png|webp)$/.test(file.type)) return file
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new AetherError('No se puede leer esta imagen.'))), 'image/jpeg', 0.85))
}
