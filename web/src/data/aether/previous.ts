/**
 * Lo que el Flowt anterior (`../src`) daba por hecho o guardaba en este navegador, para que al cambiar
 * de front no se pierda: aspecto de las carteras, filtros guardados, avisos descartados y personas de
 * los tickets. La web y la app Android se sirven desde el mismo origen que antes, así que sigue ahí.
 * Aquí solo se lee: las claves antiguas no se tocan, para poder volver al front anterior.
 */
import {norm} from '../../domain/common'
import type {ReportFilters, Settings} from '../../domain/model'
import {WALLET_ACCENTS} from '../../../../src/utils/walletAccent'
import type {ApiWallet} from './types'

/** El anterior no guardaba color ni icono: el color salía de la posición y el icono del nombre. */
export function previousLook(w: ApiWallet, position: number): {color: string; icon: string} {
  const name = norm(w.name)
  const icon = w.wallet_type === 'subscriptions' || name.includes('suscrip') ? 'CreditCard'
    : w.wallet_type === 'cash' || name.includes('efectivo') || name.includes('metalico') ? 'Wallet'
    : name.includes('personal') ? 'User'
    : name.includes('intocable') ? 'Lock'
    : name.includes('ahorro') || w.goal_amount_minor ? 'PiggyBank'
    : 'WalletCards'
  return {color: WALLET_ACCENTS[position % WALLET_ACCENTS.length].hex, icon}
}

function stored(key: string): unknown[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? value : []
  } catch { return [] }
}
const strings = (key: string) => stored(key).filter((v): v is string => typeof v === 'string')

interface Preset {id?: unknown; name?: unknown; filters?: Record<string, unknown>}
const text = (v: unknown) => (typeof v === 'string' ? v : '')

/** Filtros de «Exportar datos» (`flowt_export_presets_<usuario>`). */
export function previousFilters(user: string): Settings['savedFilters'] {
  return (stored('flowt_export_presets_' + user) as Preset[]).flatMap(p => {
    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string' || !p.filters) return []
    const f = p.filters
    const kind: ReportFilters['kind'] = f.type === 'ingreso' ? 'income' : f.type === 'gasto' ? 'expense' : ''
    const walletId = f.huchaId === 'all' ? '' : text(f.huchaId)
    return [{id: 'anterior-' + p.id, name: p.name, filters: {from: text(f.startDate), to: text(f.endDate), kind, walletId, search: text(f.searchTerm)}}]
  })
}

/** Sugerencias de suscripción y subidas de precio ya descartadas. */
export function previousDismissals(user: string): {services: string[]; prices: string[]} {
  const all = strings('flowt:recurring-dismissed:' + user)
  return {
    services: all.filter(v => v.startsWith('new:')).map(v => norm(v.slice(4))),
    prices: all.filter(v => v.startsWith('price:')).map(v => v.split(':')[2]).filter(Boolean),
  }
}

export const previousPeople = (user: string) => strings('flowt:ticket-people:' + user)
