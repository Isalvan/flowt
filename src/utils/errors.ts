import { dedupeIntegration, type ErrorEvent, globalHandlersIntegration, init, linkedErrorsIntegration } from '@sentry/browser'
import { isNativeApp } from '../native/platform'

/** Solo avisa la app publicada: ni local, ni pruebas, ni sandbox. */
const HOST = 'flowt.aetherhub.es'
/** El cupo es de todas las apps: un fallo en bucle no puede gastarlo. */
const MAX_PER_PAGE = 10
const MASK = '[filtrado]'
/** Fallos de red o de una versión recién sustituida: no son errores de programación. */
const NOISE = /failed to fetch|networkerror|load failed|importing a module script|resizeobserver|abort/i
const ENGINE_ERROR = /^(Type|Reference|Range|URI|Internal)Error$/
let silenced = false

/** Los mensajes escritos por las apps pueden llevar datos: solo se conservan los del navegador y React. */
function safeText(type = '', text = '') {
  if (text.startsWith('Minified React error')) return text.split(';')[0]
  if (!ENGINE_ERROR.test(type)) return MASK
  return text
    .replace(/[^\s@]+@[^\s@]+/g, MASK)
    .replace(/"[^"]*"|«[^»]*»/g, MASK)
    .replace(/(\((?:reading|setting) )?'([^']*)'/g, (whole, access, word) => (access && /^[\w$]+$/.test(word) ? whole : MASK))
    .replace(/\b\d+(?:[.,]\d+)*/g, '#')
}

/** La pantalla, sin parámetros ni identificadores. */
function safeUrl({ origin, pathname, hash }: Location) {
  const screen = /^#\/?[a-z-]+(?=\/|$)/.exec(hash)?.[0] ?? ''
  return origin + pathname.replace(/\/[^/]*\d[^/]*/g, '/:id') + screen
}

/** Se monta un aviso nuevo con lo justo para encontrar el fallo, en vez de quitar cosas del que prepara Sentry. */
function clean(event: ErrorEvent): ErrorEvent {
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    release: event.release,
    environment: event.environment,
    exception: {
      values: event.exception?.values?.map(({ type, value, mechanism, stacktrace }) => ({
        type,
        value: safeText(type, value),
        mechanism: mechanism && { type: mechanism.type, handled: mechanism.handled },
        stacktrace: stacktrace && {
          frames: stacktrace.frames?.map((frame) => ({
            filename: frame.filename?.split(/[?#]/)[0],
            function: frame.function,
            lineno: frame.lineno,
            colno: frame.colno,
            in_app: frame.in_app,
          })),
        },
      })),
    },
    request: { url: safeUrl(location), headers: { 'User-Agent': navigator.userAgent } },
    sdk: { name: event.sdk?.name, version: event.sdk?.version, settings: { infer_ip: 'never' } },
  }
}

/** Avisa a Sentry de los fallos de la web. Sin clave no hace nada. */
export function startErrors(dsn: string | undefined, release?: string, host = isNativeApp() ? HOST : location.hostname) {
  if (!dsn || host !== HOST) return
  let sent = 0
  init({
    dsn,
    release,
    environment: 'production',
    // Ni sesiones, ni migas, ni datos de la página: solo los errores.
    defaultIntegrations: false,
    integrations: [globalHandlersIntegration(), linkedErrorsIntegration(), dedupeIntegration()],
    sendClientReports: false,
    dataCollection: { userInfo: false },
    beforeSend(event) {
      const errors = event.exception?.values
      if (silenced || !errors?.length || errors.some(({ value }) => value && NOISE.test(value))) return null
      return ++sent > MAX_PER_PAGE ? null : clean(event)
    },
  })
}

/** La demo no avisa de nada. */
export function silenceErrors(silent: boolean) {
  silenced = silent
}
