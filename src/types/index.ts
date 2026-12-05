import type { Timestamp } from 'firebase/firestore';

export interface TicketPersona {
  nombre: string;
  importe: number;
  yo?: boolean;
}

export interface MovementTicket {
  comercio: string;
  lineas: { d: string; i: number; p?: number[] }[];
  personas?: TicketPersona[];
  escaneado_at?: Timestamp;
}

export interface TicketScanResult {
  comercio: string;
  fecha: string | null;
  total: number;
  moneda: string;
  categoria_sugerida: string;
  lineas: { descripcion: string; cantidad: number; importe: number }[];
  cuadra: boolean;
  diferencia: number;
}

/** Kind of item the movement is for the Spanish income tax return (catalog in tracker-backend/prompts/renta.json). */
export type RentaTipo = 'intereses' | 'dividendos' | 'venta_inversion' | 'compra_inversion' | 'pension' | 'donativo' | 'sindicato' | 'colegio' | 'alquiler' | 'otro';

export interface Movimiento {
  id: string;
  tipo: 'gasto' | 'ingreso';
  concepto: string;
  original_concept?: string;
  original_concept_source?: 'initial_extraction' | 'bank_email';
  email_id?: string;
  id_correo_origen?: string;
  moneda?: string;
  suscripcion_id?: string;
  review_version?: number;
  review_protected_fields?: string[];
  field_provenance?: Record<string, { source: 'manual' | 'automatic'; review_id?: string; reverted_review_id?: string }>;
  /** Categoría elegida por el usuario; una propuesta nunca la sobrescribe. */
  categoria?: string;
  categoria_sugerida?: string;
  categoria_confianza?: 'alta' | 'media' | 'baja';
  /** The user's own Renta mark: a type, or «no» to drop a suggestion. Always wins over renta_sugerida. */
  renta?: RentaTipo | 'no';
  /** Gemini's Renta suggestion. */
  renta_sugerida?: RentaTipo;
  /** Gemini has already looked at this movement for the Renta. */
  renta_revisada?: boolean;
  compensaciones_descartadas?: string[];
  duplicados_descartados?: string[];
  reparto_aplicado?: {
    saldos: Record<string, number>;
    deudas: Record<string, { importe: number; con: string }>;
    extras?: Record<string, string>;
  } | null;
  importe: number;
  ticket?: MovementTicket;
  fecha_operacion: any; // Firestore Timestamp, Date, or string representation
  hucha_id?: string;
  id_propietario?: string;
  es_metalico?: boolean;
  es_interno?: boolean;
  /** Identifica las dos (o más) patas de una misma transferencia interna. */
  transfer_id?: string;
  // Compensación entre movimientos (Legacy 1:N)
  compensa_movimiento_id?: string | null; 
  compensado_por?: string[] | null;       
  
  // Compensación M:N (Nativo con cantidades)
  compensaciones_destinos?: { gasto_id: string; importe: number }[] | null; // solo en ingresos
  compensado_por_detalles?: { ingreso_id: string; importe: number }[] | null; // solo en gastos
  
  importe_neto?: number | null;           // solo en gastos compensados: importe efectivo restante
  banco?: string;                         // Ej. 'Unicaja', 'Revolut', 'BBVA'
  cuenta_origen?: string;
  created_at?: any;
  updated_at?: any;
}

export interface Hucha {
  id: string;
  nombre: string;
  saldo_acumulado: number;
  objetivo: number | null;
  tipo_aportacion: 'flat' | 'porcentaje' | 'resto';
  valor_aportacion?: number;
  orden: number;
  es_principal?: boolean;
  es_suscripciones?: boolean;
  es_metalico?: boolean;
  es_interno?: boolean;
  activa?: boolean;
  tope_objetivo?: boolean;
  extra_importe?: number | null;
  extra_meses?: number[] | null;
  extra_ultimo?: string | null;
  subsanar_con?: string | null;
  subsanar_hasta?: number;
  deuda_pendiente?: number;
  deuda_cuota?: number | null;
  deuda_con?: string | null;
  id_propietario?: string;
  created_at?: any;
  updated_at?: any;
}

export interface Suscripcion {
  id: string;
  nombre: string;
  importe: number;
  frecuencia: 'mensual' | 'trimestral' | 'semestral' | 'anual';
  /** Fecha que ancla el ciclo de cobro (YYYY-MM-DD). */
  fecha_inicio?: string;
  dia_pago: number;
  categoria: string;
  color: string;
  activa: boolean;
  cancelando?: boolean;
  /** Fecha efectiva de baja (YYYY-MM-DD). */
  cancel_at?: string | null;
  hucha_id?: string | null;
  // Si la suscripción es compartida con otras personas, "mi_parte" es la cuota
  // real del usuario en € (el resto lo reembolsan los demás vía bizum, etc.).
  // Si null/undefined, la suscripción es íntegra del usuario.
  mi_parte?: number | null;
  id_propietario?: string;
  created_at?: any; // Firestore Timestamp or null for old records
  updated_at?: any;
}

export interface PendingEmail {
  id: string;
  email_id: string;
  cuerpo: string;
  fecha_envio: string;
  motivo: string;
  procesado: boolean;
  banco?: string;
  id_propietario?: string;
  created_at?: any;
}

export interface CorreoHistorico {
  id: string; // email_id
  id_propietario: string;
  cuerpo: string;
  fecha_envio: string;
  movimientos_generados: string[]; // array of movement IDs
  banco?: string;
  created_at?: any;
}

export type ResourceStatus = 'loading' | 'ready' | 'error';

export type LoadableResource = 'wallets' | 'categories' | 'recent' | 'summary' | 'chart' | 'subscriptions' | 'mail';

export type ResourceLoadStates = Record<LoadableResource, ResourceStatus>;
