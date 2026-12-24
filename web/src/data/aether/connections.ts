/** Conexiones con asistentes (OAuth) en aether-backend. */
import {api, ApiError} from './client'

/** What an app asking to connect will get, as validated by the server. */
export interface ConnectionRequest { client_name: string; scopes: string[]; redirect_host: string; local: boolean }

export const WRITE_SCOPE = 'flowt:write';
/** `redirectTo` is set when the app that asked should be told about the failure. */
export class ConnectionError extends Error {
  redirectTo?: string;
  constructor(message: string, redirectTo?: string) {
    super(message);
    this.redirectTo = redirectTo;
  }
}

/** aether-backend: same messages and `redirect_to` as the Worker, under `/api/v1/account`. */
async function backend<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!(error instanceof ApiError)) throw new ConnectionError('No se pudo contactar con Flowt. Inténtalo de nuevo.');
    if (error.status === 0) throw new ConnectionError('No se pudo contactar con Flowt. Inténtalo de nuevo.');
    if (error.status === 401) throw new ConnectionError('Inicia sesión para continuar.');
    const body = (error.body && typeof error.body === 'object' ? error.body : {}) as { error_description?: unknown; redirect_to?: unknown };
    const description = typeof body.error_description === 'string' ? body.error_description
      : error.status === 400 || error.status >= 500 ? 'No se pudo completar la operación.' : error.userMessage;
    throw new ConnectionError(description, typeof body.redirect_to === 'string' ? body.redirect_to : undefined);
  }
}

const ACCOUNT = '/api/v1/account';

export const previewConnection = (params: Record<string, string>): Promise<ConnectionRequest> =>
  backend(async () => (await api.post<{ data: ConnectionRequest }>(`${ACCOUNT}/mcp-oauth/preview`, { params })).data)

/** Records the user's answer and returns the address that takes them back to the app. */
export const decideConnection = async (params: Record<string, string>, approve: boolean, write: boolean): Promise<string> =>
  backend(async () => (await api.post<{ data: { redirect_to: string } }>(`${ACCOUNT}/mcp-oauth/decision`, { params, approve, write })).data.redirect_to)

/** Only web and app addresses: never a script or local-file URL handed back by a server. */
export function safeReturnAddress(url: string): boolean {
  try {
    return !['javascript:', 'data:', 'vbscript:', 'file:', 'blob:', 'about:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}
