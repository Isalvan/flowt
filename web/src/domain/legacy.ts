/** El libro con la forma (en euros) que esperan los análisis del Flowt actual, para no calcularlos dos veces. */
import type {Hucha, Movimiento, Suscripcion} from '../../../src/types'
import type {Book, Movement} from './model'

const euros = (cents: number) => cents / 100
/** Sin hora conocida vale la medianoche local, que los análisis tratan como «solo fecha». */
const when = (m: Movement) => new Date(`${m.date}T${m.time || '00:00'}:00`)

export function legacyMovements(b: Book): Movimiento[] {
  return b.movements.map(m => {
    const mine = b.compensations.filter(c => (m.kind === 'income' ? c.incomeId : c.expenseId) === m.id)
    const compensated = mine.reduce((s, c) => s + c.amount, 0)
    return {
      id: m.id, tipo: m.kind === 'income' ? 'ingreso' : 'gasto', concepto: m.concept, importe: euros(m.amount),
      fecha_operacion: when(m), es_metalico: m.method === 'cash',
      ...(m.walletId ? {hucha_id: m.walletId} : {}),
      ...(m.bank ? {banco: m.bank} : {}),
      ...(m.categoryCode ?? m.categoryId ? {categoria: m.categoryCode ?? m.categoryId} : {}),
      ...(m.subscriptionId ? {suscripcion_id: m.subscriptionId} : {}),
      ...(m.internal ? {es_interno: true} : {}),
      ...(m.internal && m.pairId ? {transfer_id: m.pairId} : {}),
      ...(!mine.length ? {} : m.kind === 'income'
        ? {compensaciones_destinos: mine.map(c => ({gasto_id: c.expenseId, importe: euros(c.amount)}))}
        : {compensado_por_detalles: mine.map(c => ({ingreso_id: c.incomeId, importe: euros(c.amount)})), importe_neto: euros(m.amount - compensated)}),
    }
  })
}

export function legacyWallets(b: Book): Hucha[] {
  return b.wallets.map(w => ({
    id: w.id, nombre: w.name, saldo_acumulado: euros(w.balance), objetivo: w.goal === undefined ? null : euros(w.goal),
    tipo_aportacion: w.remainder ? 'resto' : w.rule.type === 'percent' ? 'porcentaje' : 'flat',
    valor_aportacion: w.remainder || w.rule.type === 'none' ? 0 : euros(w.rule.value), // 2500 puntos básicos = 25 %
    orden: w.priority, es_principal: !!w.main, es_suscripciones: w.kind === 'subscriptions',
    es_metalico: w.kind === 'cash', es_interno: w.kind === 'internal', activa: w.active, tope_objetivo: !!w.cap,
    extra_importe: w.extra ? euros(w.extra.amount) : null, extra_meses: w.extra?.months ?? null,
    deuda_pendiente: w.debt ? euros(w.debt.amount) : 0, deuda_con: w.debt?.lenderId ?? null,
    deuda_cuota: w.debt?.installment === undefined ? null : euros(w.debt.installment),
  }))
}

export function legacySubscriptions(b: Book): Suscripcion[] {
  return b.subscriptions.map(s => ({
    id: s.id, nombre: s.name, importe: euros(s.amount), ...(s.own === undefined ? {} : {mi_parte: euros(s.own)}),
    frecuencia: ({1: 'mensual', 3: 'trimestral', 6: 'semestral', 12: 'anual'} as const)[s.interval],
    fecha_inicio: s.start, dia_pago: Number(s.start.slice(8, 10)), categoria: s.categoryId, color: '',
    activa: s.active, ...(s.cancelOn ? {cancelando: true, cancel_at: s.cancelOn} : {}),
  }))
}
