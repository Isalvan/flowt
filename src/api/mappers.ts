/**
 * Translates aether-backend resources into the shapes the screens already use
 * (`Movimiento`, `Hucha`, `Suscripcion`, in euros), and back. Keeping the screens on
 * their current types lets each one move to the API without being rewritten.
 */
import type { Hucha, Movimiento, MovementTicket, PendingEmail, CorreoHistorico, RentaTipo, Suscripcion } from '../types';
import type { ApiBankEmail, ApiCategory, ApiReceipt, ApiSubscription, ApiSubscriptionFrequency, ApiTransaction, ApiWallet, ApiWalletInput, ApiWalletType } from './types';
import { fromMinor, fromMinorOrNull, toMinor } from './money';
import { RENTA_IDS } from '../utils/renta';

/** A transfer is one transaction in the API and two legs on screen: these suffixes tell them apart. */
const OUT_LEG = ':out';
const IN_LEG = ':in';

/** The API id behind a movement shown on screen (a transfer leg carries a suffix). */
export const apiTransactionId = (movementId: string): string => movementId.replace(/:(out|in)$/, '');

export interface MappingContext {
  wallets: Map<string, ApiWallet>;
  /** Category id → catalog code (system) or id (custom). */
  categories: Map<string, ApiCategory>;
}

export const mappingContext = (wallets: ApiWallet[], categories: ApiCategory[]): MappingContext => ({
  wallets: new Map(wallets.map(w => [w.id, w])),
  categories: new Map(categories.map(c => [c.id, c])),
});

/** System categories keep the catalog code Flowt already uses (`alimentacion`…); custom ones use their UUID. */
export const categoryKey = (category: ApiCategory): string => category.code ?? category.id;

export const categoryIdForKey = (key: string | undefined | null, categories: ApiCategory[]): string | null | undefined => {
  if (key === undefined) return undefined;
  if (!key) return null;
  return categories.find(c => c.code === key || c.id === key)?.id;
};

/** La pantalla y `renta.json` usan identificadores en español; el backend (TaxKind), en inglés. */
const TAX_KINDS: Record<RentaTipo, string> = {
  intereses: 'interest', dividendos: 'dividends', venta_inversion: 'investment_sale', compra_inversion: 'investment_purchase',
  pension: 'pension', donativo: 'donation', sindicato: 'union_fee', colegio: 'professional_fee', alquiler: 'rent', otro: 'other',
};

const rentaTipoFromApi = (kind: string | null | undefined): RentaTipo | undefined =>
  RENTA_IDS.find(id => TAX_KINDS[id] === kind);

const rentaFromApi = (mark: string | null): Movimiento['renta'] => (mark === 'none' ? 'no' : rentaTipoFromApi(mark));

export const rentaToApi = (renta: RentaTipo | 'no' | null): string | null =>
  renta === null ? null : renta === 'no' ? 'none' : TAX_KINDS[renta];

/** One API transaction becomes one movement, or two legs for a transfer. */
/** Receipt in the API (cents, English names) → `Movimiento.ticket` as Firestore stored it. */
export function toTicket(receipt: ApiReceipt): MovementTicket {
  return {
    comercio: receipt.merchant,
    lineas: receipt.lines.map(line => ({ d: line.description, i: fromMinor(line.amount_minor), ...(line.people?.length ? { p: line.people } : {}) })),
    ...(receipt.people?.length ? {
      personas: receipt.people.map(person => ({ nombre: person.name, importe: fromMinor(person.amount_minor ?? 0), ...(person.is_me ? { yo: true } : {}) })),
    } : {}),
  };
}

export function toMovimientos(tx: ApiTransaction, ctx: MappingContext): Movimiento[] {
  const category = tx.category ? ctx.categories.get(tx.category.id) : undefined;
  const walletOf = (id: string | undefined) => (id ? ctx.wallets.get(id) : undefined);
  const date = new Date(tx.occurred_at);
  const renta = rentaFromApi(tx.tax?.user_mark ?? null);
  const suggested = rentaTipoFromApi(tx.tax?.suggested);
  const base: Omit<Movimiento, 'id' | 'tipo' | 'importe'> = {
    concepto: tx.concept,
    ...(tx.original_concept ? { original_concept: tx.original_concept } : {}),
    fecha_operacion: date,
    created_at: new Date(tx.created_at),
    updated_at: new Date(tx.updated_at),
    moneda: tx.currency,
    ...(tx.financial_account ? { banco: tx.financial_account.name } : {}),
    ...(tx.subscription ? { suscripcion_id: tx.subscription.id } : {}),
    ...(category ? { categoria: categoryKey(category) } : tx.category ? { categoria: tx.category.id } : {}),
    ...(renta ? { renta } : {}),
    ...(suggested ? { renta_sugerida: suggested } : {}),
    ...(tx.tax?.suggested || tx.tax?.user_mark ? { renta_revisada: true } : {}),
    ...(tx.dismissed_duplicate_ids?.length ? { duplicados_descartados: tx.dismissed_duplicate_ids } : {}),
    ...(tx.dismissed_compensation_ids?.length ? { compensaciones_descartadas: tx.dismissed_compensation_ids } : {}),
    ...(tx.receipt ? { ticket: toTicket(tx.receipt) } : {}),
  };

  if (tx.kind === 'transfer') {
    const out = tx.entries.find(e => e.amount_minor < 0);
    const into = tx.entries.find(e => e.amount_minor > 0);
    const amount = fromMinor(tx.amount_minor);
    const shared = { ...base, es_interno: true, transfer_id: tx.id };
    // The bank belongs to the leg that leaves it: cash coming in is not a second bank movement.
    const received = { ...shared };
    delete received.banco;
    return [
      { ...shared, id: tx.id + OUT_LEG, tipo: 'gasto', importe: amount, hucha_id: out?.wallet_id, es_metalico: walletOf(out?.wallet_id)?.wallet_type === 'cash' },
      { ...received, id: tx.id + IN_LEG, tipo: 'ingreso', importe: amount, hucha_id: into?.wallet_id, es_metalico: walletOf(into?.wallet_id)?.wallet_type === 'cash' },
    ];
  }

  const net = tx.entries.reduce((sum, e) => sum + e.amount_minor, 0);
  const tipo: Movimiento['tipo'] = tx.kind === 'income' || (tx.kind === 'adjustment' && net > 0) ? 'ingreso' : 'gasto';
  const single = tx.entries.length === 1 ? tx.entries[0] : undefined;
  const compensations = tx.compensations ?? [];
  const movement: Movimiento = {
    ...base,
    id: tx.id,
    tipo,
    importe: fromMinor(tx.amount_minor),
    ...(single ? { hucha_id: single.wallet_id } : {}),
    es_metalico: tx.entries.length > 0 && tx.entries.every(e => walletOf(e.wallet_id)?.wallet_type === 'cash'),
    ...(tx.kind === 'adjustment' || tx.is_internal ? { es_interno: true } : {}),
  };
  if (!tx.category && tx.suggested_category) {
    const suggestedCategory = ctx.categories.get(tx.suggested_category.id);
    movement.categoria_sugerida = suggestedCategory ? categoryKey(suggestedCategory) : tx.suggested_category.code ?? tx.suggested_category.id;
    movement.categoria_confianza = tx.suggested_category.confidence;
  }
  if (tipo === 'ingreso' && tx.kind === 'income' && tx.entries.length > 0) {
    movement.reparto_aplicado = {
      saldos: Object.fromEntries(tx.entries.map(e => [e.wallet_id, fromMinor(e.amount_minor)])),
      deudas: {},
    };
  }
  if (compensations.length > 0) {
    if (tipo === 'ingreso') {
      movement.compensaciones_destinos = compensations.map(c => ({ gasto_id: c.transaction_id, importe: fromMinor(c.amount_minor) }));
    } else {
      movement.compensado_por_detalles = compensations.map(c => ({ ingreso_id: c.transaction_id, importe: fromMinor(c.amount_minor) }));
      movement.importe_neto = fromMinor(tx.net_amount_minor);
    }
  }
  return [movement];
}

export const sortByDateDesc = (movements: Movimiento[]): Movimiento[] =>
  [...movements].sort((a, b) => (b.fecha_operacion as Date).getTime() - (a.fecha_operacion as Date).getTime());

const allocationToHucha: Record<ApiWallet['allocation_type'], Hucha['tipo_aportacion']> = {
  fixed: 'flat', percentage: 'porcentaje', remainder: 'resto', none: 'flat',
};

export function toHucha(wallet: ApiWallet): Hucha {
  return {
    id: wallet.id,
    nombre: wallet.name,
    saldo_acumulado: fromMinor(wallet.balance_minor),
    objetivo: fromMinorOrNull(wallet.goal_amount_minor),
    tipo_aportacion: allocationToHucha[wallet.allocation_type],
    valor_aportacion: wallet.allocation_type === 'fixed' ? fromMinor(wallet.fixed_allocation_minor)
      : wallet.allocation_type === 'percentage' ? (wallet.allocation_basis_points ?? 0) / 100 : 0,
    orden: wallet.sort_order,
    es_principal: wallet.wallet_type === 'primary',
    es_suscripciones: wallet.wallet_type === 'subscriptions',
    es_metalico: wallet.wallet_type === 'cash',
    es_interno: wallet.wallet_type === 'internal',
    activa: wallet.is_active,
    tope_objetivo: wallet.cap_at_goal,
    extra_importe: fromMinorOrNull(wallet.extra_allocation_minor),
    extra_meses: wallet.extra_allocation_months,
    subsanar_con: wallet.top_up_source_wallet_id,
    subsanar_hasta: fromMinor(wallet.top_up_target_minor),
    deuda_pendiente: wallet.debt ? fromMinor(wallet.debt.outstanding_minor) : 0,
    deuda_con: wallet.debt?.lender_wallet_id ?? null,
    deuda_cuota: fromMinorOrNull(wallet.debt_installment_minor),
    created_at: new Date(wallet.created_at),
    updated_at: new Date(wallet.updated_at),
  };
}

type HuchaForm = Omit<Hucha, 'id' | 'saldo_acumulado' | 'orden'>;

const walletTypeOf = (h: Partial<HuchaForm>, current?: ApiWallet): ApiWalletType => {
  if (h.es_principal) return 'primary';
  // The form only toggles «principal»: an existing wallet keeps its other type.
  if (current) return current.wallet_type === 'primary' ? 'standard' : current.wallet_type;
  if (h.es_suscripciones) return 'subscriptions';
  if (h.es_metalico) return 'cash';
  if (h.es_interno) return 'internal';
  return 'standard';
};

/** The wallet form, as the body of `POST /wallets` or `PATCH /wallets/{id}`. */
export function walletInput(h: HuchaForm, current?: ApiWallet): ApiWalletInput {
  const value = Number(h.valor_aportacion) || 0;
  const allocation = h.tipo_aportacion === 'porcentaje' ? 'percentage' : h.tipo_aportacion === 'resto' ? 'remainder' : 'fixed';
  return {
    name: h.nombre.trim(),
    wallet_type: walletTypeOf(h, current),
    allocation_type: allocation,
    fixed_allocation_minor: allocation === 'fixed' ? toMinor(value) : null,
    allocation_basis_points: allocation === 'percentage' ? Math.round(value * 100) : null,
    goal_amount_minor: h.objetivo === null || h.objetivo === undefined || Number(h.objetivo) <= 0 ? null : toMinor(Number(h.objetivo)),
    cap_at_goal: Boolean(h.tope_objetivo),
    ...(h.extra_importe !== undefined ? { extra_allocation_minor: h.extra_importe === null ? null : toMinor(Number(h.extra_importe)) } : {}),
    ...(h.extra_meses !== undefined ? { extra_allocation_months: h.extra_meses === null ? null : [...new Set(h.extra_meses)].sort((a, b) => a - b) } : {}),
    ...(h.subsanar_con !== undefined ? { top_up_source_wallet_id: h.subsanar_con || null } : {}),
    ...(h.subsanar_hasta !== undefined ? { top_up_target_minor: Number(h.subsanar_hasta) > 0 ? toMinor(Number(h.subsanar_hasta)) : null } : {}),
  };
}

const frequencyFromApi: Record<ApiSubscriptionFrequency, Suscripcion['frecuencia']> = {
  monthly: 'mensual', quarterly: 'trimestral', semiannual: 'semestral', annual: 'anual',
};
const frequencyToApi: Record<Suscripcion['frecuencia'], ApiSubscriptionFrequency> = {
  mensual: 'monthly', trimestral: 'quarterly', semestral: 'semiannual', anual: 'annual',
};

export function toSuscripcion(s: ApiSubscription): Suscripcion {
  return {
    id: s.id,
    nombre: s.name,
    importe: fromMinor(s.total_amount_minor),
    mi_parte: fromMinorOrNull(s.user_amount_minor),
    frecuencia: frequencyFromApi[s.frequency],
    fecha_inicio: s.start_date,
    dia_pago: s.payment_day,
    categoria: s.category,
    color: s.color,
    activa: s.is_active,
    cancelando: s.cancel_effective_date !== null && s.effectively_active,
    cancel_at: s.cancel_effective_date,
    hucha_id: s.wallet_id,
    created_at: new Date(s.created_at),
    updated_at: new Date(s.updated_at),
  };
}

export function subscriptionInput(s: Omit<Suscripcion, 'id' | 'created_at'>) {
  const total = toMinor(Number(s.importe));
  const mine = s.mi_parte === null || s.mi_parte === undefined || Number(s.mi_parte) <= 0 ? null : toMinor(Number(s.mi_parte));
  return {
    name: s.nombre.trim(),
    total_amount_minor: total,
    user_amount_minor: mine !== null && mine < total ? mine : null,
    frequency: frequencyToApi[s.frecuencia],
    ...(s.fecha_inicio ? { start_date: s.fecha_inicio } : {}),
    payment_day: Math.min(31, Math.max(1, Math.round(Number(s.dia_pago) || 1))),
    category: s.categoria,
    color: /^#[0-9a-f]{6}$/.test(s.color) ? s.color : '#8b5cf6',
    is_active: s.activa !== false,
    wallet_id: s.hucha_id || null,
  };
}

export function toPendingEmail(email: ApiBankEmail): PendingEmail {
  return {
    id: email.id,
    email_id: email.gmail_message_id,
    cuerpo: email.body ?? email.subject ?? '',
    fecha_envio: email.received_at ?? email.created_at,
    motivo: email.error_reason ?? 'Revisión manual',
    procesado: false,
    ...(email.sender ? { banco: email.sender } : {}),
    created_at: new Date(email.created_at),
  };
}

export function toCorreoHistorico(email: ApiBankEmail): CorreoHistorico {
  return {
    id: email.id,
    id_propietario: '',
    cuerpo: email.body ?? email.subject ?? '',
    fecha_envio: email.received_at ?? email.created_at,
    movimientos_generados: email.transaction_ids ?? [],
    ...(email.sender ? { banco: email.sender } : {}),
    created_at: new Date(email.created_at),
  };
}

/** Local datetime from a form (`YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`) as ISO 8601 with zone, as the API requires. */
export function toApiDateTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00` : value);
  if (Number.isNaN(date.getTime())) throw new Error('Fecha no válida');
  return date.toISOString();
}
