/**
 * Content-Security-Policy for aether-backend.
 *
 * Flowt's CSP only lets the browser talk to Firebase and the Workers. In API mode the
 * backend may live on another origin (the VPS), so its HTTPS origin and, with Reverb,
 * its websocket origin have to be in `connect-src` or every request is blocked.
 *
 * The origins come from the build variables, so nothing is hard-coded:
 * - `VITE_API_BASE_URL` → its origin (https://api.example.com).
 * - `VITE_REVERB_HOST` (+ `VITE_REVERB_SCHEME`, `VITE_REVERB_PORT`) → ws(s)://host[:port].
 * - `VITE_SENTRY_DSN` → where the published app reports its errors.
 * - `AETHER_CSP_CONNECT_SRC` → extra origins, separated by spaces, for anything else.
 * With none of them set (same origin through a proxy, or Firestore mode) the CSP is unchanged.
 */
const originOf = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch { return null; }
};

export function backendConnectSources(env = {}) {
  const sources = [];
  const api = env.VITE_API_BASE_URL?.trim();
  if (api) {
    const origin = originOf(api);
    if (!origin) throw new Error('VITE_API_BASE_URL debe ser una URL http(s) completa.');
    sources.push(origin);
  }
  const host = env.VITE_REVERB_HOST?.trim();
  if (host && host !== 'localhost') {
    if (!/^[\w.-]+$/.test(host)) throw new Error('VITE_REVERB_HOST debe ser un nombre de host, sin esquema ni ruta.');
    const secure = (env.VITE_REVERB_SCHEME?.trim() || 'https') === 'https';
    const port = env.VITE_REVERB_PORT?.trim();
    const defaultPort = secure ? '443' : '80';
    sources.push(`${secure ? 'wss' : 'ws'}://${host}${port && port !== defaultPort ? `:${port}` : ''}`);
  }
  const sentry = env.VITE_SENTRY_DSN?.trim();
  if (sentry) sources.push(`https://${new URL(sentry).host}`);
  for (const extra of (env.AETHER_CSP_CONNECT_SRC ?? '').split(/\s+/).filter(Boolean)) {
    if (!/^(https|wss):\/\/[\w.-]+(:\d+)?$/.test(extra)) throw new Error(`AETHER_CSP_CONNECT_SRC: origen no válido (${extra}).`);
    sources.push(extra);
  }
  return [...new Set(sources)];
}

/** Adds the sources to `connect-src` of a CSP string (only the ones not already there). */
export function withConnectSources(csp, sources) {
  if (!sources.length) return csp;
  return csp.replace(/(^|;\s*)connect-src([^;]*)/, (match, lead, list) => {
    const present = new Set(list.trim().split(/\s+/));
    const added = sources.filter(source => !present.has(source));
    return added.length ? `${lead}connect-src${list.replace(/\s*$/, '')} ${added.join(' ')}` : match;
  });
}

/** Same change on firebase.json (the CSP header Hosting sends). Returns the new JSON text. */
export function firebaseJsonWithBackend(text, sources) {
  if (!sources.length) return text;
  const config = JSON.parse(text);
  for (const rule of config.hosting?.headers ?? []) {
    for (const header of rule.headers ?? []) {
      if (header.key === 'Content-Security-Policy') header.value = withConnectSources(header.value, sources);
    }
  }
  return `${JSON.stringify(config, null, 2)}\n`;
}
