/**
 * El PIN de la cuenta en aether-backend. El servidor guarda y comprueba el PIN; aquí no se
 * cifra ni se guarda nada. Cambiarlo o quitarlo pide el actual, así que el último comprobado
 * se recuerda solo en memoria mientras Flowt está desbloqueado.
 */
import type {Security} from '../service'
import {api, ApiError} from './client'
import type {ApiSettings} from './types'

const PIN = '/api/v1/flowt/settings/pin'
/** Misma clave que la app anterior: quien ya usaba la huella no tiene que volver a activarla. */
const credentialKey = (id: string) => `flowt:biometric:${id}`

let verified: string | null = null
export const forgetPin = () => { verified = null }
export const knowsPin = () => verified !== null

const readCredential = (id: string) => {
  try { return localStorage.getItem(credentialKey(id)) ?? undefined }
  catch { return undefined }
}

const security = (id: string, hasPin: boolean, until = 0): Security => {
  const credential = hasPin ? readCredential(id) : undefined
  return {id, attempts: 0, until, server: true, ...(hasPin ? {digest: 'server'} : {}), ...(credential ? {credential} : {})}
}

export async function loadPin(id: string): Promise<Security> {
  const {data} = await api.get<{data: ApiSettings}>('/api/v1/flowt/settings')
  return security(id, data.has_pin, data.pin_locked_until ? Date.parse(data.pin_locked_until) || 0 : 0)
}

export function saveCredential(id: string, credential?: string): Security {
  if (credential) localStorage.setItem(credentialKey(id), credential)
  else localStorage.removeItem(credentialKey(id))
  return security(id, true)
}

/** 409: ya no hay PIN. 422: PIN incorrecto. 423: bloqueado unos minutos tras cinco fallos. Lo demás es un fallo de verdad. */
export async function verifyPin(id: string, pin: string): Promise<{ok: boolean; security: Security}> {
  try {
    await api.post(`${PIN}/verify`, {pin})
  } catch (e) {
    if (e instanceof ApiError && [409, 422, 423].includes(e.status)) return {ok: false, security: await loadPin(id)}
    throw e
  }
  verified = pin
  return {ok: true, security: security(id, true)}
}

export async function savePin(id: string, pin: string): Promise<Security> {
  await api.put(PIN, {pin, ...(verified ? {current_pin: verified} : {})})
  verified = pin
  return security(id, true)
}

/** `afterGoogle`: recién confirmada la cuenta con Google, el servidor deja quitarlo una vez sin saberlo. */
export async function removePin(id: string, afterGoogle = false): Promise<Security> {
  if (!afterGoogle && !verified) throw new Error('Confirma tu PIN antes de quitarlo.')
  await api.delete(PIN, afterGoogle ? undefined : {current_pin: verified})
  verified = null
  localStorage.removeItem(credentialKey(id))
  return security(id, false)
}
