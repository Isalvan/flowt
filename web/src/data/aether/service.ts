/**
 * Puerto de datos sobre aether-backend: sesión Sanctum por cookie y API REST de Flowt.
 *
 * Fase 1: lectura completa. Las operaciones que cambian dinero todavía no están conectadas
 * y se rechazan con un aviso claro; solo se guardan los ajustes y las preferencias. Así el
 * navegador nunca calcula ni sube saldos: los cálculos siguen siendo los del servidor.
 */
import type {Account, Book, Settings} from '../../domain/model'
import {api, ApiError, getAllPages, onUnauthorized} from './client'
import {toBook, toConnection, type ApiConnection, type ApiReviewHistoryItem, type ApiSnapshot} from './book'
import type {ApiApplication, ApiBank, ApiBankEmail, ApiCategory, ApiSettings, ApiSubscription, ApiTransaction, ApiUser, ApiWallet} from './types'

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

export const toAccount = (u: ApiUser): Account => ({id: u.id, name: u.name, email: u.email, mode: u.has_password ? 'password' : 'google'})

/** Flowt tiene que estar disponible para la cuenta y activado; si solo está disponible, se activa una vez. */
async function ensureFlowtActive(): Promise<void> {
  const {data} = await api.get<{data: (ApiApplication & {activated?: boolean})[]}>('/api/v1/applications')
  const flowt = data.find(app => app.key === 'flowt')
  if (!flowt) throw new AetherError('Esta cuenta no tiene acceso a Flowt.', 403)
  if (flowt.activated) return
  try { await api.post('/api/v1/applications/flowt/activation') }
  catch (e) {
    if (e instanceof ApiError && (e.status === 403 || e.status === 409)) throw new AetherError('Esta cuenta no tiene acceso a Flowt.', 403)
    throw e
  }
}

let user: ApiUser | undefined

export async function currentAccount(): Promise<Account | undefined> {
  try {
    const {user: me} = await api.get<{user: ApiUser}>('/api/v1/auth/me')
    await wrap(ensureFlowtActive())
    user = me
    return toAccount(me)
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 419)) return undefined
    if (e instanceof ApiError) throw new AetherError(e.userMessage, e.status)
    throw e
  }
}

export async function passwordSignIn(email: string, password: string): Promise<Account> {
  await wrap(api.post('/api/v1/auth/login', {email: email.trim(), password}))
  const account = await currentAccount()
  if (!account) throw new AetherError('No se ha podido abrir la sesión.', 401)
  return account
}

/** Google en la web: el backend redirige a Google y vuelve a esta misma dirección con la sesión abierta. */
export function googleRedirectUrl(intent: 'login' | 'reauth'): string {
  const base = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')
  const back = location.origin + location.pathname
  return `${base}/api/v1/auth/google/redirect?intent=${intent}&return=${encodeURIComponent(back)}`
}

export async function googleTokenSignIn(idToken: string, intent: 'login' | 'reauth'): Promise<Account> {
  await wrap(api.post('/api/v1/auth/google/id-token', {id_token: idToken, intent}))
  const account = await currentAccount()
  if (!account) throw new AetherError('No se ha podido abrir la sesión.', 401)
  return account
}

export async function signOut(): Promise<void> {
  try { await api.post('/api/v1/auth/logout') }
  catch (e) { if (!(e instanceof ApiError) || (e.status !== 401 && e.status !== 419)) throw e }
  user = undefined
}

/** Ajustes que solo existen en este dispositivo (la API no los guarda). */
type DeviceOnly = Pick<Settings, 'reference' | 'horizon' | 'readReports' | 'savedFilters' | 'recentNames' | 'notifications'> & Pick<Book, 'dismissedServices' | 'ignoredPrices'>
const deviceKey = (id: string) => 'flowt.aether.device.' + id
function readDevice(id: string): Partial<DeviceOnly> {
  try { return JSON.parse(localStorage.getItem(deviceKey(id)) ?? '{}') as Partial<DeviceOnly> }
  catch { return {} }
}
function writeDevice(id: string, b: Book) {
  const {reference, horizon, readReports, savedFilters, recentNames, notifications} = b.settings
  const value: DeviceOnly = {reference, horizon, readReports, savedFilters, recentNames, notifications, dismissedServices: b.dismissedServices, ignoredPrices: b.ignoredPrices}
  localStorage.setItem(deviceKey(id), JSON.stringify(value))
}

/** Movimientos recientes al abrir; el historial completo se pide aparte. */
const RECENT_MONTHS = 13
const isoDay = (d: Date) => d.toISOString().slice(0, 10)

async function snapshot(all: boolean): Promise<ApiSnapshot> {
  const from = new Date(); from.setMonth(from.getMonth() - RECENT_MONTHS); from.setDate(1)
  const optional = <T>(task: Promise<T>, fallback: T) => task.catch(e => {
    if (e instanceof ApiError && (e.status === 401 || e.status === 419)) throw e
    return fallback
  })
  const [wallets, categories, transactions, banks, subscriptions, pending, processed, reviews, configuration, settings, me, connections] = await Promise.all([
    api.get<{data: ApiWallet[]}>(`${F}/wallets`, {include_inactive: 1}).then(r => r.data),
    api.get<{data: ApiCategory[]}>(`${F}/categories`).then(r => r.data),
    getAllPages<ApiTransaction>(`${F}/transactions`, all ? {per_page: 500} : {from: isoDay(from), per_page: 500}, 200),
    api.get<{data: ApiBank[]}>(`${F}/banks`).then(r => r.data),
    api.get<{data: ApiSubscription[]}>(`${F}/subscriptions`).then(r => r.data),
    optional(api.get<{data: ApiBankEmail[]}>(`${F}/mail/emails`, {status: 'needs_review', per_page: 50, include: 'body'}).then(r => r.data), []),
    optional(api.get<{data: ApiBankEmail[]}>(`${F}/mail/emails`, {status: 'processed', per_page: 50}).then(r => r.data), []),
    optional(api.get<{data: {items: ApiReviewHistoryItem[]}}>(`${F}/reviews/history`, {limit: 50}).then(r => r.data.items), []),
    optional(api.get<{data: {configuration: {category_wallets: Record<string, string>}}}>(`${F}/reviews/configuration`).then(r => r.data.configuration.category_wallets ?? {}), {}),
    optional(api.get<{data: ApiSettings}>(`${F}/settings`).then(r => r.data), null),
    optional(api.get<{user: ApiUser}>('/api/v1/auth/me').then(r => r.user), user ?? null),
    optional(api.get<{data: ApiConnection[]}>('/api/v1/account/mcp-connections', {application: 'flowt'}).then(r => r.data), []),
  ])
  if (me) user = me
  return {
    wallets, categories, transactions, banks, subscriptions,
    emails: [...pending, ...processed], reviews, categoryWallets: configuration,
    settings, theme: me?.preferences?.theme ?? null, connections,
  }
}

export interface Loaded {id: string; version: number; book: Book}
let version = 0
let current: Loaded | undefined

export async function loadBook(a: Account, all = false): Promise<Loaded> {
  const data = await wrap(snapshot(all))
  const local = readDevice(a.id)
  const previous = current?.id === a.id ? current.book : undefined
  const book = toBook(data, previous)
  Object.assign(book.settings, Object.fromEntries(Object.entries(local).filter(([k]) => k in book.settings)))
  if (local.dismissedServices) book.dismissedServices = local.dismissedServices
  if (local.ignoredPrices) book.ignoredPrices = local.ignoredPrices
  current = {id: a.id, version: ++version, book}
  return current
}

const PENDING = 'Esta acción todavía no está conectada con el servidor. Hazla desde la app actual o desde el asistente.'

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Aplica `op` sobre una copia y solo acepta cambios de ajustes y preferencias.
 * Cualquier otro cambio (movimientos, carteras…) se rechaza sin tocar el servidor.
 */
export async function updateBook(a: Account, expected: number, op: (b: Book) => void): Promise<Loaded> {
  if (!current || current.id !== a.id) current = await loadBook(a)
  if (current.version !== expected) throw new AetherError('Los datos han cambiado. Revisa los cambios e inténtalo de nuevo.', 409)
  const draft = structuredClone(current.book)
  op(draft)
  const {settings: before, ...restBefore} = current.book
  const {settings: after, ...restAfter} = draft
  const {dismissedServices: _ds1, ignoredPrices: _ip1, ...dataBefore} = restBefore
  const {dismissedServices: _ds2, ignoredPrices: _ip2, ...dataAfter} = restAfter
  if (!sameJson(dataBefore, dataAfter)) throw new AetherError(PENDING, 501)

  const server: Record<string, unknown> = {}
  if (after.period !== before.period) server.period_start = after.period === 'salary' ? 'payroll' : after.period
  if (after.small !== before.small) server.small_purchase_threshold_minor = after.small
  if (after.hours !== before.hours) server.weekly_hours = after.hours ?? null
  if (Object.keys(server).length) await wrap(api.put(`${F}/settings`, server))
  if (after.theme !== before.theme) await wrap(api.put('/api/v1/account/preferences', {theme: after.theme}))

  writeDevice(a.id, draft)
  current = {id: a.id, version: ++version, book: draft}
  return current
}

/** Sin websockets en esta fase: se refresca al volver a la pestaña (store.ts) y cada minuto. */
export function watchBook(refresh: () => void): () => void {
  const timer = setInterval(() => { if (!document.hidden) refresh() }, 60_000)
  const stop = onUnauthorized(() => refresh())
  return () => { clearInterval(timer); stop() }
}

export async function listConnections() {
  const {data} = await wrap(api.get<{data: ApiConnection[]}>('/api/v1/account/mcp-connections', {application: 'flowt'}))
  return data.map(toConnection)
}

export async function revokeConnection(id: string): Promise<void> {
  await wrap(api.delete(`/api/v1/account/mcp-connections/${encodeURIComponent(id)}`))
}
