import { auth } from '../firebase';
import type { TicketScanResult } from '../types';
import { MOVEMENT_CATEGORIES, validCategory } from './movementSuggestions';
import { isApiBackend } from '../api/backend';
import { API_BASE_URL, ApiError, ensureCsrfCookie, readXsrfCookie, notifyForbidden } from '../api/client';

export const hasTicketApi = () => isApiBackend || !!import.meta.env.VITE_REVIEW_API_URL;

interface ApiReceiptScan {
  merchant: string;
  date: string | null;
  total_minor: number;
  currency: string;
  category: { id: string; code?: string | null; label: string } | null;
  lines: { description: string; quantity: number; amount_minor: number }[];
  difference_minor: number;
  balanced: boolean;
}

const base64ToBlob = (image: string, mime: string): Blob => {
  const bytes = atob(image.replace(/^data:[^,]*,/, ''));
  const buffer = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) buffer[i] = bytes.charCodeAt(i);
  return new Blob([buffer], { type: mime });
};

/** aether-backend reads the photo (multipart `image`) with the account's own Gemini key. */
async function scanTicketWithApi(image: string, mime: 'image/jpeg', signal?: AbortSignal): Promise<TicketScanResult> {
  const blob = base64ToBlob(image, mime);
  if (blob.size > 2 * 1024 * 1024) throw new Error(errorMessages[413]);
  await ensureCsrfCookie();
  const form = new FormData();
  form.append('image', blob, 'ticket.jpg');
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1/flowt/receipts/scan`, {
      method: 'POST', credentials: 'include', body: form, signal,
      headers: { Accept: 'application/json', 'X-XSRF-TOKEN': readXsrfCookie() ?? '' },
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('No se pudo contactar con el servicio. Comprueba tu conexión y reinténtalo.');
  }
  const body = await response.json().catch(() => null) as { data?: ApiReceiptScan; message?: string } | null;
  if (!response.ok) {
    if (response.status === 403) notifyForbidden('/api/v1/flowt/receipts/scan');
    if (response.status === 422 && typeof body?.message === 'string') throw new ApiError(422, body.message);
    throw new Error(errorMessages[response.status] || 'No se ha podido leer el ticket. Inténtalo de nuevo.');
  }
  const scan = body?.data;
  if (!scan) throw new Error(errorMessages[422]);
  // The API suggests one of the account's categories by id; screens use Flowt's catalog codes.
  const expense = MOVEMENT_CATEGORIES.filter(c => c.tipo === 'gasto');
  const suggested = expense.find(c => c.id === scan.category?.code)?.id
    ?? expense.find(c => c.label === scan.category?.label)?.id ?? 'otros_gastos';
  const result: TicketScanResult = {
    comercio: scan.merchant,
    fecha: scan.date,
    total: scan.total_minor / 100,
    moneda: scan.currency,
    categoria_sugerida: suggested,
    lineas: scan.lines.map(l => ({ descripcion: l.description, cantidad: l.quantity, importe: l.amount_minor / 100 })),
    cuadra: scan.balanced,
    diferencia: scan.difference_minor / 100,
  };
  if (!validResult(result)) throw new Error(errorMessages[422]);
  return result;
}

const errorMessages: Record<number, string> = {
  401: 'Inicia sesión de nuevo para leer el ticket.',
  413: 'La foto ocupa demasiado. Prueba a recortar el ticket y vuelve a intentarlo.',
  422: 'No he podido leer el ticket. Prueba con más luz y el ticket entero.',
  429: 'Has leído muchos tickets. Espera un minuto y vuelve a intentarlo.',
  503: 'La lectura de tickets no está disponible ahora. Puedes escribirlo a mano.',
};

function validResult(value: unknown): value is TicketScanResult {
  if (!value || typeof value !== 'object') return false;
  const v = value as TicketScanResult;
  return typeof v.comercio === 'string' && v.comercio.length <= 120 &&
    (v.fecha === null || (typeof v.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.fecha))) &&
    typeof v.total === 'number' && Number.isFinite(v.total) && v.total > 0 && v.total <= 10000 &&
    typeof v.moneda === 'string' && /^[A-Z]{3}$/.test(v.moneda) &&
    typeof v.categoria_sugerida === 'string' && validCategory(v.categoria_sugerida, 'gasto') &&
    typeof v.cuadra === 'boolean' && Number.isFinite(v.diferencia) &&
    Array.isArray(v.lineas) && v.lineas.length <= 150 && v.lineas.every(l => l &&
      typeof l.descripcion === 'string' && l.descripcion.length <= 120 &&
      typeof l.importe === 'number' && Number.isFinite(l.importe) &&
      typeof l.cantidad === 'number' && Number.isFinite(l.cantidad));
}

export async function scanTicket(image: string, mime: 'image/jpeg', signal?: AbortSignal): Promise<TicketScanResult> {
  if (isApiBackend) return scanTicketWithApi(image, mime, signal);
  const user = auth.currentUser;
  if (!user) throw new Error('Inicia sesión para leer el ticket.');
  const owner = user.uid;
  const token = await user.getIdToken();
  if (auth.currentUser?.uid !== owner) throw new Error('La sesión ha cambiado.');
  const body = JSON.stringify({ image, mime });
  if (new Blob([body]).size > 2 * 1024 * 1024) throw new Error(errorMessages[413]);
  const base = String(import.meta.env.VITE_REVIEW_API_URL).replace(/\/$/, '');
  let response: Response;
  try {
    response = await fetch(`${base}/api/tickets/scan`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body, signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('No se pudo contactar con el servicio. Comprueba tu conexión y reinténtalo.');
  }
  const result: unknown = await response.json().catch(() => null);
  if (auth.currentUser?.uid !== owner) throw new Error('La sesión ha cambiado.');
  if (!response.ok) {
    const message = response.status === 422 && result && typeof result === 'object' && 'message' in result && typeof result.message === 'string' ? result.message : errorMessages[response.status];
    throw new Error(message || 'No se ha podido leer el ticket. Inténtalo de nuevo.');
  }
  if (!validResult(result)) throw new Error(errorMessages[422]);
  return result;
}
