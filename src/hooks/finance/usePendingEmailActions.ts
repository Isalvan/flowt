import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  type Transaction,
} from 'firebase/firestore';
import { db } from '../../firebase';
import type { Hucha, Movimiento, PendingEmail, Suscripcion } from '../../types';
import {
  applySplit,
  extraMonth,
  isIncomeSplitError,
  recordedSplit,
  roundMoney,
  splitIncome,
  type IncomeSplit,
} from '../../utils/incomeSplit';
import { sanitizeConcepto } from '../../utils/sanitize';
import type { SaveDemoStateFn, UserStats } from './movementHelpers';

interface PendingEmailActionsContext {
  user: User | null;
  isFirebaseConfigured: boolean;
  huchas: Hucha[];
  movimientos: Movimiento[];
  suscripciones: Suscripcion[];
  pendingEmails: PendingEmail[];
  userStats: UserStats | null;
  saveDemoState: SaveDemoStateFn;
  /** Reads the user's wallets inside a transaction, before any write. */
  readHuchas: (transaction: Transaction, extraIds?: string[]) => Promise<Hucha[]>;
  writeSplit: (transaction: Transaction, current: Hucha[], split: IncomeSplit) => void;
  showToast: (message: string, type?: 'error' | 'success') => void;
}

/**
 * Pending review emails: approve an email into a real movement (with income
 * split or direct wallet debit/credit and review handoff) or discard it.
 * Works the same in Firebase and in the demo.
 */
export const usePendingEmailActions = ({
  user, isFirebaseConfigured, huchas, movimientos, suscripciones, pendingEmails, userStats,
  saveDemoState, readHuchas, writeSplit, showToast,
}: PendingEmailActionsContext) => {
  const handleApprovePendingEmail = async (
    emailId: string,
    movData: { tipo: 'ingreso' | 'gasto', concepto: string, importe: number, fecha_operacion: string, hucha_id?: string }
  ) => {
    const amt = roundMoney(Number(movData.importe));
    const isIngreso = movData.tipo === 'ingreso';

    if (!isFirebaseConfigured) {
      // Demo Mode Approval
      const id = 'm-' + Math.random().toString(36).substr(2, 9);
      const newMov: Movimiento = {
        id,
        tipo: movData.tipo,
        concepto: movData.concepto,
        importe: amt,
        fecha_operacion: new Date(movData.fecha_operacion),
        hucha_id: movData.hucha_id
      };

      let nextHuchas = [...huchas];
      if (!isIngreso) {
        const hid = movData.hucha_id || huchas.find(h => h.es_principal && h.activa !== false)?.id || huchas.find(h => h.activa !== false)?.id;
        nextHuchas = huchas.map(h => h.id === hid ? { ...h, saldo_acumulado: Number((h.saldo_acumulado - amt).toFixed(2)) } : h);
      } else {
        const hid = movData.hucha_id;
        if (hid) {
          nextHuchas = huchas.map(h => h.id === hid ? { ...h, saldo_acumulado: Number((h.saldo_acumulado + amt).toFixed(2)) } : h);
        } else {
          const split = splitIncome(amt, huchas, { extraMonth: extraMonth(newMov) });
          nextHuchas = applySplit(huchas, split);
          newMov.reparto_aplicado = recordedSplit(split);
        }
      }

      const nextMovs = [newMov, ...movimientos];
      const nextStats = { ...(userStats || { total_ingresos: 0, total_gastos: 0 }) };
      if (isIngreso) nextStats.total_ingresos += amt;
      else nextStats.total_gastos += amt;

      const nextPending = pendingEmails.filter(p => p.id !== emailId);

      saveDemoState(nextMovs, nextHuchas, suscripciones, nextStats, nextPending);
      showToast('Movimiento aprobado y registrado', 'success');
      return;
    }

    // Firebase Mode Approval
    try {
      await runTransaction(db, async (transaction) => {
        const emailRef = doc(db, 'correos_pendientes', emailId);

        // 1. Idempotency Check: Fetch pending email doc inside transaction
        const emailSnap = await transaction.get(emailRef);
        if (!emailSnap.exists() || emailSnap.data()?.procesado === true) {
          throw new Error('EMAIL_ALREADY_PROCESSED');
        }

        const movRef = doc(collection(db, 'movimientos'));
        const statsRef = doc(db, 'stats', user!.uid);
        const statsSnap = await transaction.get(statsRef);

        // Get selected hucha (or principal)
        let targetHuchaId = movData.hucha_id;
        if (!isIngreso && !targetHuchaId) {
          targetHuchaId = huchas.find(h => h.es_principal && h.activa !== false)?.id || huchas.find(h => h.activa !== false)?.id;
        }

        let incomeRecord: Movimiento['reparto_aplicado'];

        if (!isIngreso) {
          // Expense
          if (targetHuchaId) {
            const huchaRef = doc(db, 'huchas', targetHuchaId);
            const huchaSnap = await transaction.get(huchaRef);
            if (huchaSnap.exists()) {
              const bal = huchaSnap.data().saldo_acumulado || 0;
              transaction.update(huchaRef, { saldo_acumulado: roundMoney(bal - amt), updated_at: serverTimestamp() });
            }
          }
        } else {
          // Income distribution
          if (targetHuchaId) {
            const huchaRef = doc(db, 'huchas', targetHuchaId);
            const huchaSnap = await transaction.get(huchaRef);
            if (huchaSnap.exists()) {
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

        // Create movement document
        transaction.set(movRef, {
          id_propietario: user!.uid,
          tipo: movData.tipo,
          concepto: sanitizeConcepto(movData.concepto, 200),
          importe: amt,
          fecha_operacion: new Date(movData.fecha_operacion),
          hucha_id: targetHuchaId || null,
          ...(incomeRecord ? { reparto_aplicado: incomeRecord } : {}),
          id_correo_origen: emailSnap.data().email_id,
          review_protected_fields: movData.hucha_id ? ['concepto', 'hucha_id'] : ['concepto'],
          created_at: serverTimestamp()
        });

        // Durable handoff is committed together with the approved movement.
        // The synchronizer publishes it only after validating initial processing.
        transaction.set(doc(db, 'review_handoffs', movRef.id), {
          id_propietario: user!.uid,
          movement_id: movRef.id,
          email_id: emailSnap.data().email_id,
          created_at: serverTimestamp(),
        });

        const currentStats = statsSnap.exists() ? statsSnap.data() : {};
        transaction.set(statsRef, {
          total_ingresos: Number(currentStats.total_ingresos || 0) + (isIngreso ? amt : 0),
          total_gastos: Number(currentStats.total_gastos || 0) + (isIngreso ? 0 : amt),
          updated_at: serverTimestamp(),
        }, { merge: true });

        // Delete pending email from manual queue
        transaction.delete(emailRef);
      });

      showToast('Movimiento aprobado y registrado', 'success');
    } catch (error: unknown) {
      if (isIncomeSplitError(error)) throw error;
      if ((error as { message?: string })?.message === 'EMAIL_ALREADY_PROCESSED') {
        showToast('Este correo ya fue procesado o descartado en otra sesión.');
        return;
      }
      console.error('Error approving pending email:', error);
      showToast('Error al registrar el movimiento.');
    }
  };

  const handleDiscardPendingEmail = async (emailId: string) => {
    if (!isFirebaseConfigured) {
      const nextPending = pendingEmails.filter(p => p.id !== emailId);
      saveDemoState(movimientos, huchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 }, nextPending);
      showToast('Correo descartado', 'success');
      return;
    }

    try {
      await runTransaction(db, async (transaction) => {
        const emailRef = doc(db, 'correos_pendientes', emailId);
        const emailSnap = await transaction.get(emailRef);
        if (!emailSnap.exists()) {
          throw new Error('EMAIL_ALREADY_PROCESSED');
        }
        transaction.delete(emailRef);
      });
      showToast('Correo descartado', 'success');
    } catch (error: unknown) {
      if ((error as { message?: string })?.message === 'EMAIL_ALREADY_PROCESSED') {
        showToast('Este correo ya fue procesado o descartado en otra sesión.');
        return;
      }
      console.error('Error discarding email:', error);
      showToast('Error al descartar el correo.');
    }
  };

  return {
    handleApprovePendingEmail,
    handleDiscardPendingEmail,
  };
};
