import { useCallback } from 'react';
import type { User } from 'firebase/auth';
import {
  Timestamp,
  arrayUnion,
  collection,
  deleteField,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  type Transaction,
} from 'firebase/firestore';
import { db } from '../../firebase';
import type { Hucha, Movimiento, Suscripcion } from '../../types';
import {
  applySplit,
  cappedWalletCredit,
  explicitIncomeSplit,
  extraMonth,
  isIncomeSplitError,
  recordedSplit,
  reverseIncome,
  roundMoney,
  splitIncome,
  type IncomeSplit,
} from '../../utils/incomeSplit';
import { unlinkCompensationUpdates } from '../../utils/movementSuggestions';
import { crearRetiradaEfectivo, cuentaEnEstadisticas } from '../../utils/movements';
import { tryEditReviewedMovement } from '../../utils/reviewApi';
import {
  linkedMovementIds,
  needsBank,
  refundHuchaId,
  type SaveDemoStateFn,
  type UserStats,
} from './movementHelpers';

// Convert row type for split converters
export type ConvertRow = {
  huchaId: string;
  tipoAportacion: 'flat' | 'porcentaje' | 'resto';
  value: number;
};

interface MovementActionsContext {
  user: User | null;
  isFirebaseConfigured: boolean;
  isLocked: boolean;
  huchas: Hucha[];
  movimientos: Movimiento[];
  suscripciones: Suscripcion[];
  userStats: UserStats | null;
  saveDemoState: SaveDemoStateFn;
  /** Reads the user's wallets inside a transaction, before any write. */
  readHuchas: (transaction: Transaction, extraIds?: string[]) => Promise<Hucha[]>;
  writeSplit: (transaction: Transaction, current: Hucha[], split: IncomeSplit) => void;
  showToast: (message: string, type?: 'error' | 'success') => void;
}

/**
 * Movement balance mutations: create manual movements and cash withdrawals,
 * convert between income/expense, reassign wallets, attach tickets, bulk
 * bank assignment, balance reconciliation, and delete. Works the same in
 * Firebase and in the demo.
 */
export const useMovementActions = ({
  user, isFirebaseConfigured, isLocked, huchas, movimientos, suscripciones, userStats,
  saveDemoState, readHuchas, writeSplit, showToast,
}: MovementActionsContext) => {
  const handleConvertMovimiento = async (mov: Movimiento, rows?: ConvertRow[], targetHuchaId?: string) => {
    const amount = roundMoney(mov.importe);
    // Hand the expense back before measuring the room left under goals.
    const conversion = (current: Movimiento, wallets: Hucha[]) => {
      if (current.tipo === 'gasto') {
        const refundId = refundHuchaId(current.hucha_id, wallets);
        const refunded = applySplit(wallets, { saldos: refundId ? { [refundId]: amount } : {}, deudas: {} });
        const split = rows?.length ? explicitIncomeSplit(amount, wallets, rows) : splitIncome(amount, refunded, { extraMonth: extraMonth(current) });
        return { split: { ...split, saldos: { ...split.saldos, ...(refundId ? { [refundId]: roundMoney((split.saldos[refundId] || 0) + amount) } : {}) } }, recorded: recordedSplit(split) };
      }
      if (!wallets.some(h => h.id === targetHuchaId && h.activa !== false)) throw new Error('Hucha no válida');
      const split = reverseIncome(current, wallets);
      return { split: { ...split, saldos: { ...split.saldos, [targetHuchaId!]: roundMoney((split.saldos[targetHuchaId!] || 0) - amount) } }, recorded: null };
    };

    if (mov.tipo === 'ingreso' && !targetHuchaId) return;
    if (!isFirebaseConfigured) {
      const current = movimientos.find(m => m.id === mov.id);
      if (!current || current.tipo !== mov.tipo || current.importe !== mov.importe) throw new Error('Movimiento no válido para convertir');
      const plan = conversion(current, huchas);
      const updatedHuchas = applySplit(huchas, plan.split);
      const updatedStats = { ...(userStats || { total_ingresos: 0, total_gastos: 0 }) };
      if (cuentaEnEstadisticas(current)) {
        if (current.tipo === 'gasto') {
          updatedStats.total_ingresos += amount;
          updatedStats.total_gastos = Math.max(0, updatedStats.total_gastos - amount);
        } else {
          updatedStats.total_ingresos = Math.max(0, updatedStats.total_ingresos - amount);
          updatedStats.total_gastos += amount;
        }
      }
      const updatedMovs = movimientos.map(m => m.id === mov.id ? {
        ...m, tipo: mov.tipo === 'gasto' ? 'ingreso' as const : 'gasto' as const,
        hucha_id: mov.tipo === 'gasto' ? undefined : targetHuchaId,
        reparto_aplicado: plan.recorded,
        categoria: undefined, categoria_sugerida: undefined, categoria_confianza: undefined,
      } : m);
      saveDemoState(updatedMovs, updatedHuchas, suscripciones, updatedStats);
      showToast(mov.tipo === 'gasto' ? 'Movimiento convertido a ingreso' : 'Movimiento convertido a gasto', 'success');
      return;
    }

    try {
      await runTransaction(db, async (transaction) => {
        const movRef = doc(db, 'movimientos', mov.id);
        const snapshot = await transaction.get(movRef);
        const data = snapshot.data();
        if (!data || data.id_propietario !== user?.uid || data.tipo !== mov.tipo || Number(data.importe) !== mov.importe) throw new Error('Movimiento no válido para convertir');
        const current = { ...data, id: mov.id } as Movimiento;
        const wallets = await readHuchas(transaction, [
          ...(rows?.map(r => r.huchaId) || []), ...(current.hucha_id ? [current.hucha_id] : []),
          ...(targetHuchaId ? [targetHuchaId] : []),
          ...Object.keys(current.reparto_aplicado?.saldos || {}), ...Object.keys(current.reparto_aplicado?.deudas || {}), ...Object.keys(current.reparto_aplicado?.extras || {}),
        ]);
        const plan = conversion(current, wallets);
        writeSplit(transaction, wallets, plan.split);
        transaction.update(movRef, {
          tipo: mov.tipo === 'gasto' ? 'ingreso' : 'gasto',
          hucha_id: mov.tipo === 'gasto' ? deleteField() : targetHuchaId,
          reparto_aplicado: plan.recorded || deleteField(),
          categoria: deleteField(), categoria_sugerida: deleteField(), categoria_confianza: deleteField(),
          review_protected_fields: arrayUnion('hucha_id', 'categoria'),
        });
      });
      showToast(mov.tipo === 'gasto' ? 'Movimiento convertido a ingreso' : 'Movimiento convertido a gasto', 'success');
    } catch (error) {
      if (isIncomeSplitError(error)) throw error;
      console.error('Error convirtiendo movimiento:', error);
      showToast('Error al convertir el movimiento');
    }
  };

  const handleChangeMovimientoHucha = async (mov: Movimiento, newHuchaId: string) => {
    if (!newHuchaId || mov.hucha_id === newHuchaId) return;
    const oldHuchaId = mov.hucha_id;

    // La hucha antigua recibe +importe (revertir el gasto). Pasar por el tope.
    const { adjusted: changeDeltas, overflow: changeOverflow } =
      cappedWalletCredit(oldHuchaId, mov.importe, huchas);

    if (!isFirebaseConfigured) {
      const updatedHuchas = huchas.map(h => {
        let bal = h.saldo_acumulado;
        if (h.id === newHuchaId) {
          bal = bal - mov.importe;
        }
        const delta = changeDeltas[h.id] || 0;
        return { ...h, saldo_acumulado: Number((bal + delta).toFixed(2)) };
      });

      const updatedMovs = movimientos.map(m => m.id === mov.id ? { ...m, hucha_id: newHuchaId, review_protected_fields: Array.from(new Set([...(m.review_protected_fields ?? []), 'hucha_id'])) } : m);
      saveDemoState(updatedMovs, updatedHuchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
      if (changeOverflow > 0.01) {
        showToast(`${changeOverflow.toFixed(2)} € sin asignar: todas las huchas están llenas`);
      }
      showToast('Gasto reasignado', 'success');
      return;
    }

    try {
      if (await tryEditReviewedMovement(mov.id, { hucha_id: newHuchaId })) {
        showToast('Gasto reasignado', 'success');
        return;
      }
      await runTransaction(db, async (transaction) => {
        const movRef = doc(db, 'movimientos', mov.id);
        const movementSnapshot = await transaction.get(movRef);
        const current = movementSnapshot.data();
        if (!current || current.id_propietario !== user?.uid || current.tipo !== 'gasto' || current.es_interno || current.es_metalico) throw new Error('Movimiento no válido para reasignar');
        if (current.hucha_id === newHuchaId) return;
        const ids = Array.from(new Set([...huchas.map(h => h.id), newHuchaId, current.hucha_id].filter(Boolean))) as string[];
        const currentHuchas: Hucha[] = [];
        for (const id of ids) {
          const snapshot = await transaction.get(doc(db, 'huchas', id));
          if (snapshot.exists()) {
            if (snapshot.data().id_propietario !== user?.uid) throw new Error('Hucha no válida');
            currentHuchas.push({ ...snapshot.data(), id } as Hucha);
          }
        }
        const target = currentHuchas.find(h => h.id === newHuchaId);
        if (!target || target.activa === false || target.es_metalico || target.es_interno) throw new Error('Elige una hucha activa');
        if (!current.hucha_id || !currentHuchas.some(h => h.id === current.hucha_id)) throw new Error('La hucha original ya no está disponible');
        const { adjusted } = cappedWalletCredit(current.hucha_id, Number(current.importe), currentHuchas);
        adjusted[newHuchaId] = (adjusted[newHuchaId] ?? 0) - Number(current.importe);
        if (Math.abs(Object.values(adjusted).reduce((total, amount) => total + amount, 0)) > 0.005) throw new Error('No hay capacidad para reasignar sin perder saldo');
        for (const hucha of currentHuchas) {
          const delta = adjusted[hucha.id] ?? 0;
          if (delta) transaction.update(doc(db, 'huchas', hucha.id), {
            saldo_acumulado: Number((Number(hucha.saldo_acumulado || 0) + delta).toFixed(2)),
            updated_at: serverTimestamp(),
          });
        }

        transaction.update(movRef, {
          hucha_id: newHuchaId,
          review_protected_fields: arrayUnion('hucha_id'),
          updated_at: serverTimestamp(),
        });
      });
      if (changeOverflow > 0.01) {
        showToast(`${changeOverflow.toFixed(2)} € sin asignar: todas las huchas están llenas`);
      }
      showToast('Gasto reasignado', 'success');
    } catch (error) {
      console.error('Error cambiando hucha del movimiento:', error);
      showToast('Error al reasignar el gasto');
    }
  };

  const countMovimientosWithoutBank = useCallback(async (): Promise<number> => {
    if (isLocked) return 0;
    if (!isFirebaseConfigured) return movimientos.filter(needsBank).length;
    if (!user) return 0;
    const snapshot = await getDocs(query(collection(db, 'movimientos'), where('id_propietario', '==', user.uid)));
    return snapshot.docs.filter(item => needsBank(item.data() as Movimiento)).length;
  }, [isLocked, isFirebaseConfigured, movimientos, user]);

  const assignMovimientosWithoutBank = async (banco: string): Promise<void> => {
    if (isLocked || !banco.trim()) throw new Error('Banco no disponible');
    if (!isFirebaseConfigured) {
      const updated_at = new Date();
      saveDemoState(movimientos.map(mov => needsBank(mov) ? { ...mov, banco, updated_at } : mov), huchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
      return;
    }
    if (!user) throw new Error('Usuario no disponible');
    const snapshot = await getDocs(query(collection(db, 'movimientos'), where('id_propietario', '==', user.uid)));
    const pending = snapshot.docs.filter(item => needsBank(item.data() as Movimiento));
    for (let offset = 0; offset < pending.length; offset += 400) {
      const batch = writeBatch(db);
      pending.slice(offset, offset + 400).forEach(item => batch.update(item.ref, { banco, updated_at: serverTimestamp() }));
      await batch.commit();
    }
  };

  const handleAttachTicket = async (id: string, ticket: NonNullable<Movimiento['ticket']>) => {
    if (isLocked) throw new Error('Desbloquea Flowt para guardar el ticket.');
    const detail = { ...ticket, escaneado_at: Timestamp.now() };
    const assertTarget = (movement: Movimiento | undefined) => {
      if (!movement || movement.tipo !== 'gasto' || movement.es_interno || movement.transfer_id || movement.ticket) {
        throw new Error('El gasto ya tiene un ticket o no está disponible. Vuelve a revisarlo.');
      }
    };
    if (!isFirebaseConfigured) {
      assertTarget(movimientos.find(m => m.id === id));
      saveDemoState(movimientos.map(m => m.id === id ? { ...m, ticket: detail } : m), huchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
    } else {
      if (!user) throw new Error('Inicia sesión para guardar.');
      await runTransaction(db, async transaction => {
        const ref = doc(db, 'movimientos', id);
        const snapshot = await transaction.get(ref);
        const current = snapshot.exists() ? { id, ...snapshot.data() } as Movimiento : undefined;
        assertTarget(current);
        if (current?.id_propietario !== user.uid) throw new Error('El gasto no está disponible.');
        transaction.update(ref, { ticket: detail });
      });
    }
    showToast('Detalle del ticket añadido al gasto', 'success');
  };

  const handleCreateManualMovimiento = async (movData: {
    tipo: 'gasto' | 'ingreso';
    concepto: string;
    importe: number;
    fecha_operacion: string;
    hucha_id?: string;
    es_metalico?: boolean;
    es_interno?: boolean;
    es_retirada_efectivo?: boolean;
    hucha_origen_id?: string;
    banco?: string;
    categoria?: string;
    ticket?: Movimiento['ticket'];
  }) => {
    const amt = roundMoney(Number(movData.importe));
    const isIngreso = movData.tipo === 'ingreso';
    const isMetalico = !!movData.es_metalico;
    const isCashWithdrawal = !!movData.es_retirada_efectivo;
    const isInternal = !!movData.es_interno || isCashWithdrawal;
    const bankFields = !isMetalico && !isCashWithdrawal && movData.banco ? { banco: movData.banco } : {};
    const ticketFields = movData.ticket ? {
      ticket: { ...movData.ticket, escaneado_at: Timestamp.now() },
      ...(movData.categoria ? { categoria: movData.categoria } : {}),
    } : {};
    if (movData.ticket && isLocked) throw new Error('Desbloquea Flowt para guardar el ticket.');

    if (isCashWithdrawal && (!isIngreso || !movData.hucha_origen_id)) {
      showToast('Selecciona la cartera bancaria de origen para la retirada.');
      return;
    }

    if (!isFirebaseConfigured) {
      // 1. MODO DEMO
      let nextHuchas = [...huchas];
      let targetHuchaId = movData.hucha_id;

      // Provisionar hucha de Efectivo si es metálico y no existe
      if (isMetalico) {
        let cashHucha = nextHuchas.find(h => h.activa !== false && (h.es_metalico || h.nombre.toLowerCase().includes('metalico') || h.nombre.toLowerCase().includes('efectivo')));
        if (!cashHucha) {
          const cashId = 'h-efectivo-' + Math.random().toString(36).substr(2, 9);
          cashHucha = {
            id: cashId,
            nombre: 'Efectivo',
            saldo_acumulado: 0,
            objetivo: null,
            tipo_aportacion: 'flat',
            valor_aportacion: 0,
            orden: nextHuchas.length + 1,
            es_metalico: true,
            es_principal: false
          };
          nextHuchas.push(cashHucha);
        }
        targetHuchaId = cashHucha.id;
      }

      const id = 'm-manual-' + Math.random().toString(36).substr(2, 9);
      const newMov: Movimiento = {
        id,
        tipo: movData.tipo,
        concepto: movData.concepto,
        importe: amt,
        fecha_operacion: new Date(movData.fecha_operacion),
        hucha_id: targetHuchaId,
        es_metalico: isMetalico,
        es_interno: isInternal,
        ...bankFields,
        ...ticketFields,
      };

      if (isCashWithdrawal) {
        const [salida, entrada] = crearRetiradaEfectivo({
          gasto_id: `${id}-salida`,
          ingreso_id: `${id}-entrada`,
          transfer_id: `transfer-${id}`,
          concepto: movData.concepto.trim(),
          importe: amt,
          fecha_operacion: new Date(movData.fecha_operacion),
          hucha_origen_id: movData.hucha_origen_id!,
          hucha_efectivo_id: targetHuchaId!,
        });
        nextHuchas = nextHuchas.map(h => {
          if (h.id === movData.hucha_origen_id) return { ...h, saldo_acumulado: Number((h.saldo_acumulado - amt).toFixed(2)) };
          if (h.id === targetHuchaId) return { ...h, saldo_acumulado: Number((h.saldo_acumulado + amt).toFixed(2)) };
          return h;
        });
        saveDemoState([salida, entrada, ...movimientos], nextHuchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
        showToast('Retirada de efectivo registrada como transferencia interna', 'success');
        return;
      }

      if (!isIngreso) {
        // Gasto
        const hid = targetHuchaId || nextHuchas.find(h => h.es_principal && h.activa !== false)?.id || nextHuchas.find(h => h.activa !== false)?.id;
        nextHuchas = nextHuchas.map(h => h.id === hid ? { ...h, saldo_acumulado: Number((h.saldo_acumulado - amt).toFixed(2)) } : h);
      } else {
        // Ingreso
        if (targetHuchaId) {
          nextHuchas = nextHuchas.map(h => h.id === targetHuchaId ? { ...h, saldo_acumulado: Number((h.saldo_acumulado + amt).toFixed(2)) } : h);
        } else {
          const split = splitIncome(amt, nextHuchas, { extraMonth: extraMonth(newMov) });
          nextHuchas = applySplit(nextHuchas, split);
          newMov.reparto_aplicado = recordedSplit(split);
        }
      }

      const nextMovs = [newMov, ...movimientos];
      const nextStats = { ...(userStats || { total_ingresos: 0, total_gastos: 0 }) };
      if (cuentaEnEstadisticas(newMov)) {
        if (isIngreso) nextStats.total_ingresos += amt;
        else nextStats.total_gastos += amt;
      }

      saveDemoState(nextMovs, nextHuchas, suscripciones, nextStats);
      showToast('Movimiento registrado correctamente', 'success');
      return;
    }

    // 2. MODO FIREBASE
    if (!user) {
      if (movData.ticket) throw new Error('Inicia sesión para guardar.');
      return;
    }
    try {
      await runTransaction(db, async (transaction) => {
        let targetHuchaId = movData.hucha_id;
        let createdCashHuchaId: string | null = null;
        let createdCashHuchaData: Record<string, unknown> | null = null;
        const nextHuchasState = [...huchas];

        // Provisionar hucha de Efectivo si es metálico y no existe
        if (isMetalico) {
          const cashHucha = nextHuchasState.find(h => h.activa !== false && (h.es_metalico || h.nombre.toLowerCase().includes('metalico') || h.nombre.toLowerCase().includes('efectivo')));
          if (!cashHucha) {
            const newHuchaRef = doc(collection(db, 'huchas'));
            const cashData = {
              id_propietario: user.uid,
              nombre: 'Efectivo',
              tipo_aportacion: 'flat',
              valor_aportacion: 0,
              objetivo: null,
              saldo_acumulado: 0,
              orden: nextHuchasState.length + 1,
              es_metalico: true,
              es_principal: false,
              activa: true,
              created_at: serverTimestamp(),
              updated_at: serverTimestamp()
            };
            createdCashHuchaId = newHuchaRef.id;
            createdCashHuchaData = cashData;
            targetHuchaId = newHuchaRef.id;

            // Añadir al estado local temporal
            nextHuchasState.push({ id: newHuchaRef.id, ...cashData } as unknown as Hucha);
          } else {
            targetHuchaId = cashHucha.id;
          }
        }

        if (isCashWithdrawal) {
          if (targetHuchaId === movData.hucha_origen_id) throw new Error('La cartera de origen y Efectivo deben ser distintas');

          // Todas las lecturas se realizan antes de cualquier escritura: es un
          // requisito de las transacciones Firestore.
          const originRef = doc(db, 'huchas', movData.hucha_origen_id!);
          const cashRef = doc(db, 'huchas', targetHuchaId!);
          const originSnap = await transaction.get(originRef);
          const cashSnap = targetHuchaId === createdCashHuchaId ? null : await transaction.get(cashRef);
          if (!originSnap.exists()) throw new Error('La cartera de origen no existe');
          if (cashSnap && !cashSnap.exists()) throw new Error('La cartera de Efectivo no existe');
          const originBalance = originSnap.data().saldo_acumulado || 0;
          if (originBalance < amt) throw new Error('Saldo insuficiente en la cartera de origen');

          transaction.update(originRef, { saldo_acumulado: roundMoney(originBalance - amt), updated_at: serverTimestamp() });
          if (targetHuchaId === createdCashHuchaId) {
            transaction.set(cashRef, { ...createdCashHuchaData!, saldo_acumulado: amt, updated_at: serverTimestamp() });
          } else {
            transaction.update(cashRef, { saldo_acumulado: roundMoney((cashSnap!.data().saldo_acumulado || 0) + amt), updated_at: serverTimestamp() });
          }

          const movementBase = {
            id_propietario: user.uid,
            created_at: serverTimestamp(),
          };
          const [salida, entrada] = crearRetiradaEfectivo({
            gasto_id: doc(collection(db, 'movimientos')).id,
            ingreso_id: doc(collection(db, 'movimientos')).id,
            transfer_id: `transfer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            concepto: movData.concepto.trim(),
            importe: amt,
            fecha_operacion: new Date(movData.fecha_operacion),
            hucha_origen_id: movData.hucha_origen_id!,
            hucha_efectivo_id: targetHuchaId!,
          });
          transaction.set(doc(db, 'movimientos', salida.id), { ...movementBase, ...salida });
          transaction.set(doc(db, 'movimientos', entrada.id), { ...movementBase, ...entrada });
          return;
        }

        let incomeRecord: Movimiento['reparto_aplicado'];
        if (!isIngreso) {
          // Gasto
          const hid = targetHuchaId || nextHuchasState.find(h => h.es_principal && h.activa !== false)?.id || nextHuchasState.find(h => h.activa !== false)?.id;
          if (hid) {
            const huchaRef = doc(db, 'huchas', hid);
            if (hid === createdCashHuchaId) {
              transaction.set(huchaRef, { ...createdCashHuchaData!, saldo_acumulado: -amt, updated_at: serverTimestamp() });
            } else {
              const huchaSnap = await transaction.get(huchaRef);
              if (!huchaSnap.exists()) throw new Error('La cartera seleccionada no existe');
              const bal = huchaSnap.data().saldo_acumulado || 0;
              transaction.update(huchaRef, { saldo_acumulado: roundMoney(bal - amt), updated_at: serverTimestamp() });
            }
          }
        } else {
          // Ingreso
          if (targetHuchaId) {
            const huchaRef = doc(db, 'huchas', targetHuchaId);
            if (targetHuchaId === createdCashHuchaId) {
              transaction.set(huchaRef, { ...createdCashHuchaData!, saldo_acumulado: amt, updated_at: serverTimestamp() });
            } else {
              const huchaSnap = await transaction.get(huchaRef);
              if (!huchaSnap.exists()) throw new Error('La cartera seleccionada no existe');
              const bal = huchaSnap.data().saldo_acumulado || 0;
              transaction.update(huchaRef, { saldo_acumulado: roundMoney(bal + amt), updated_at: serverTimestamp() });
            }
          } else {
            const currentHuchas = await readHuchas(transaction);
            const split = splitIncome(amt, currentHuchas, { extraMonth: extraMonth(movData) });
            incomeRecord = recordedSplit(split);
            writeSplit(transaction, currentHuchas, split);
          }
        }

        // Crear documento del movimiento
        const movRef = doc(collection(db, 'movimientos'));
        transaction.set(movRef, {
          id_propietario: user.uid,
          tipo: movData.tipo,
          concepto: movData.concepto.trim(),
          importe: amt,
          fecha_operacion: new Date(movData.fecha_operacion),
          hucha_id: targetHuchaId || null,
          ...(incomeRecord ? { reparto_aplicado: incomeRecord } : {}),
          es_metalico: isMetalico,
          es_interno: isInternal,
          ...bankFields,
          ...ticketFields,
          created_at: serverTimestamp()
        });
      });

      showToast('Movimiento registrado correctamente', 'success');
    } catch (error) {
      if (isIncomeSplitError(error)) throw error;
      console.error('Error creating manual movement:', error);
      showToast('Error al registrar el movimiento.');
      if (movData.ticket) throw error;
    }
  };

  const handleReconcileBankBalance = async (huchaId: string, amount: number): Promise<void> => {
    const delta = roundMoney(amount);
    if (isLocked || !Number.isFinite(delta) || delta === 0) throw new Error('Ajuste no válido');
    const movement = {
      tipo: delta > 0 ? 'ingreso' as const : 'gasto' as const,
      concepto: 'Ajuste para cuadrar con el banco',
      importe: Math.abs(delta),
      hucha_id: huchaId,
      es_interno: true,
      fecha_operacion: new Date(),
    };
    if (!isFirebaseConfigured) {
      const wallet = huchas.find(h => h.id === huchaId && h.activa !== false && !h.es_metalico);
      if (!wallet) throw new Error('Cartera no disponible');
      const id = 'm-ajuste-' + Math.random().toString(36).slice(2, 11);
      const nextHuchas = huchas.map(h => h.id === huchaId ? { ...h, saldo_acumulado: roundMoney(h.saldo_acumulado + delta) } : h);
      saveDemoState([{ id, ...movement }, ...movimientos], nextHuchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
      return;
    }
    if (!user) throw new Error('Usuario no disponible');
    const movRef = doc(collection(db, 'movimientos'));
    await runTransaction(db, async transaction => {
      const walletRef = doc(db, 'huchas', huchaId);
      const snapshot = await transaction.get(walletRef);
      if (!snapshot.exists()) throw new Error('Cartera no disponible');
      const wallet = snapshot.data();
      if (wallet.id_propietario !== user.uid || wallet.activa === false || wallet.es_metalico) throw new Error('Cartera no disponible');
      transaction.update(walletRef, { saldo_acumulado: roundMoney((wallet.saldo_acumulado || 0) + delta), updated_at: serverTimestamp() });
      transaction.set(movRef, { ...movement, id_propietario: user.uid, created_at: serverTimestamp() });
    });
  };

  const handleDeleteMovimiento = async (mov: Movimiento) => {
    // Las patas de una transferencia interna forman una única operación:
    // eliminarlas por separado desajusta los saldos de las carteras.
    if (mov.transfer_id) {
      const vinculados = movimientos.filter(m => m.transfer_id === mov.transfer_id && m.id !== mov.id);
      if (vinculados.length === 0) {
        showToast('No se puede eliminar una transferencia sin su movimiento vinculado.');
        return;
      }

      const transferencia = [mov, ...vinculados];
      if (transferencia.some(m => !m.hucha_id)) {
        showToast('La transferencia no tiene carteras válidas para poder revertirse.');
        return;
      }
      const deltasPorHucha = transferencia.reduce<Record<string, number>>((deltas, m) => {
        const delta = m.tipo === 'gasto' ? m.importe : -m.importe;
        deltas[m.hucha_id!] = (deltas[m.hucha_id!] || 0) + delta;
        return deltas;
      }, {});

      if (!isFirebaseConfigured) {
        const nextHuchas = huchas.map(h => ({
          ...h,
          saldo_acumulado: Number((h.saldo_acumulado + (deltasPorHucha[h.id] || 0)).toFixed(2)),
        }));
        const ids = new Set(transferencia.map(m => m.id));
        saveDemoState(movimientos.filter(m => !ids.has(m.id)), nextHuchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
        showToast('Transferencia interna eliminada', 'success');
        return;
      }

      if (!user) return;
      try {
        await runTransaction(db, async (transaction) => {
          const huchaRefs = Object.keys(deltasPorHucha).map(id => doc(db, 'huchas', id));
          const huchaSnaps = await Promise.all(huchaRefs.map(ref => transaction.get(ref)));
          if (huchaSnaps.some(snap => !snap.exists())) throw new Error('Una cartera de la transferencia ya no existe');

          huchaSnaps.forEach(snap => {
            const balance = snap.data()!.saldo_acumulado || 0;
            transaction.update(snap.ref, { saldo_acumulado: roundMoney(balance + (deltasPorHucha[snap.id] || 0)), updated_at: serverTimestamp() });
          });
          transferencia.forEach(m => transaction.delete(doc(db, 'movimientos', m.id)));
        });
        showToast('Transferencia interna eliminada', 'success');
      } catch (error) {
        console.error('Error deleting internal transfer:', error);
        showToast('Error al eliminar la transferencia interna.');
      }
      return;
    }

    const amt = roundMoney(Number(mov.importe));
    const isIngreso = mov.tipo === 'ingreso';

    if (!isFirebaseConfigured) {
      // 1. MODO DEMO
      let nextHuchas = [...huchas];

      if (!isIngreso) {
        // Gasto: revertir sumando de vuelta
        const hid = refundHuchaId(mov.hucha_id, huchas);
        nextHuchas = nextHuchas.map(h => h.id === hid ? { ...h, saldo_acumulado: Number((h.saldo_acumulado + amt).toFixed(2)) } : h);
      } else {
        nextHuchas = applySplit(nextHuchas, reverseIncome(mov, nextHuchas));
      }

      const relatedIds = linkedMovementIds(mov);
      const unlinked = unlinkCompensationUpdates(mov, movimientos.filter(m => relatedIds.includes(m.id)));
      const nextMovs = movimientos.filter(m => m.id !== mov.id).map(m => unlinked.has(m.id) ? { ...m, ...unlinked.get(m.id) } : m);
      const nextStats = { ...(userStats || { total_ingresos: 0, total_gastos: 0 }) };
      if (cuentaEnEstadisticas(mov)) {
        if (isIngreso) nextStats.total_ingresos = Math.max(0, nextStats.total_ingresos - amt);
        else nextStats.total_gastos = Math.max(0, nextStats.total_gastos - amt);
      }

      saveDemoState(nextMovs, nextHuchas, suscripciones, nextStats);
      showToast('Movimiento eliminado', 'success');
      return;
    }

    // 2. MODO FIREBASE
    if (!user) return;
    try {
      await runTransaction(db, async (transaction) => {
        const movRef = doc(db, 'movimientos', mov.id);
        const snapshot = await transaction.get(movRef);
        if (!snapshot.exists() || snapshot.data().id_propietario !== user.uid) throw new Error('Movimiento no válido');
        const current = { ...snapshot.data(), id: mov.id } as Movimiento;
        if (current.tipo !== mov.tipo || current.importe !== mov.importe) throw new Error('Movimiento no válido');
        const related: Movimiento[] = [];
        for (const id of linkedMovementIds(current)) {
          const snap = await transaction.get(doc(db, 'movimientos', id));
          if (snap.exists()) {
            if (snap.data().id_propietario !== user.uid) throw new Error('Un movimiento no está disponible');
            related.push({ ...snap.data(), id } as Movimiento);
          }
        }
        const unlinked = unlinkCompensationUpdates(current, related);

        if (!isIngreso) {
          // Gasto: revertir sumando de vuelta
          const hid = refundHuchaId(mov.hucha_id, huchas);
          if (hid) {
            const huchaRef = doc(db, 'huchas', hid);
            const huchaSnap = await transaction.get(huchaRef);
            if (huchaSnap.exists()) {
              const bal = huchaSnap.data().saldo_acumulado || 0;
              transaction.update(huchaRef, { saldo_acumulado: roundMoney(bal + amt), updated_at: serverTimestamp() });
            }
          }
        } else {
          const currentHuchas = await readHuchas(transaction, [
            ...(current.hucha_id ? [current.hucha_id] : []),
            ...Object.keys(current.reparto_aplicado?.saldos || {}), ...Object.keys(current.reparto_aplicado?.deudas || {}), ...Object.keys(current.reparto_aplicado?.extras || {}),
          ]);
          writeSplit(transaction, currentHuchas, reverseIncome(current, currentHuchas));
        }

        for (const [id, update] of unlinked) {
          if (id === mov.id) continue;
          const fields = Object.fromEntries(Object.entries(update).map(([key, value]) => [key, value === undefined ? deleteField() : value]));
          transaction.update(doc(db, 'movimientos', id), { ...fields, updated_at: serverTimestamp() });
        }
        // Eliminar el documento del movimiento
        transaction.delete(movRef);
      });

      showToast('Movimiento eliminado', 'success');
    } catch (error) {
      if (isIncomeSplitError(error)) throw error;
      console.error('Error deleting movement:', error);
      showToast('Error al eliminar el movimiento.');
    }
  };

  return {
    handleConvertMovimiento,
    handleChangeMovimientoHucha,
    countMovimientosWithoutBank,
    assignMovimientosWithoutBank,
    handleAttachTicket,
    handleCreateManualMovimiento,
    handleReconcileBankBalance,
    handleDeleteMovimiento,
  };
};
