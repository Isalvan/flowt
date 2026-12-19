import type { User } from 'firebase/auth';
import {
  arrayUnion,
  deleteField,
  doc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../firebase';
import type { Hucha, Movimiento, RentaTipo, Suscripcion } from '../../types';
import {
  compensationUpdates,
  unlinkCompensationUpdates,
  validCategory as validCatalogCategory,
} from '../../utils/movementSuggestions';
import { isRentaTipo } from '../../utils/renta';
import { tryEditReviewedMovement } from '../../utils/reviewApi';
import { sanitizeConcepto } from '../../utils/sanitize';
import { linkedMovementIds, type SaveDemoStateFn, type UserStats } from './movementHelpers';

interface MovementReviewActionsContext {
  user: User | null;
  isFirebaseConfigured: boolean;
  huchas: Hucha[];
  movimientos: Movimiento[];
  suscripciones: Suscripcion[];
  userStats: UserStats | null;
  saveDemoState: SaveDemoStateFn;
  showToast: (message: string, type?: 'error' | 'success') => void;
}

/**
 * Movement annotations and reconciliation links: concept, category, Renta
 * mark, duplicate dismissal, and compensation linking/unlinking. Works the
 * same in Firebase and in the demo.
 */
export const useMovementReviewActions = ({
  user, isFirebaseConfigured, huchas, movimientos, suscripciones, userStats, saveDemoState, showToast,
}: MovementReviewActionsContext) => {
  const handleUpdateMovimientoConcepto = async (movId: string, newConcepto: string) => {
    const cleanConcepto = sanitizeConcepto(newConcepto, 200);
    if (!cleanConcepto) return;

    if (!isFirebaseConfigured) {
      const updated = movimientos.map(m => m.id === movId ? { ...m, concepto: cleanConcepto, review_protected_fields: Array.from(new Set([...(m.review_protected_fields ?? []), 'concepto'])) } : m);
      saveDemoState(updated, huchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
      showToast('Concepto actualizado', 'success');
      return;
    }

    try {
      if (await tryEditReviewedMovement(movId, { name: cleanConcepto })) {
        showToast('Concepto actualizado', 'success');
        return;
      }
      const movRef = doc(db, 'movimientos', movId);
      await runTransaction(db, async (transaction) => {
        transaction.update(movRef, { concepto: cleanConcepto, review_protected_fields: arrayUnion('concepto'), updated_at: serverTimestamp() });
      });
      showToast('Concepto actualizado', 'success');
    } catch (error) {
      console.error('Error al actualizar concepto:', error);
      showToast('Error al actualizar el nombre');
    }
  };

  const handleUpdateMovimientoCategoria = async (movId: string, categoria: string) => {
    try {
      if (!isFirebaseConfigured) {
        const movimiento = movimientos.find(m => m.id === movId);
        const custom = JSON.parse(localStorage.getItem('flowt-demo-categories') ?? '[]');
        if (!movimiento || !validCatalogCategory(categoria, movimiento.tipo, custom)) throw new Error('Categoría no válida');
        saveDemoState(movimientos.map(m => m.id === movId ? { ...m, categoria, review_protected_fields: Array.from(new Set([...(m.review_protected_fields ?? []), 'categoria'])) } : m), huchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
      } else {
        if (!user) throw new Error('Inicia sesión para guardar');
        if (await tryEditReviewedMovement(movId, { category: categoria })) {
          showToast('Categoría confirmada', 'success');
          return;
        }
        await runTransaction(db, async transaction => {
          const ref = doc(db, 'movimientos', movId);
          const snap = await transaction.get(ref);
          if (!snap.exists() || snap.data().id_propietario !== user.uid) throw new Error('Movimiento no válido');
          if (!validCatalogCategory(categoria, snap.data().tipo)) {
            if (!/^custom_[a-f0-9]{64}$/.test(categoria)) throw new Error('Categoría no válida');
            const category = await transaction.get(doc(db, 'categorias', user.uid, 'items', categoria));
            if (!category.exists() || ![snap.data().tipo, 'ambos'].includes(category.data().tipo)) throw new Error('Categoría no válida');
          }
          transaction.update(ref, { categoria, review_protected_fields: arrayUnion('categoria'), updated_at: serverTimestamp() });
        });
      }
      showToast('Categoría confirmada', 'success');
    } catch (error) {
      showToast('No se ha podido guardar la categoría', 'error');
      throw error;
    }
  };

  /** The user's Renta mark: a type, «no» to drop a suggestion, or null to go back to the suggestion. */
  const handleUpdateMovimientoRenta = async (movId: string, renta: RentaTipo | 'no' | null) => {
    try {
      if (renta !== null && renta !== 'no' && !isRentaTipo(renta)) throw new Error('Tipo de Renta no válido');
      if (!isFirebaseConfigured) {
        saveDemoState(movimientos.map(m => {
          if (m.id !== movId) return m;
          const next = { ...m };
          if (renta === null) delete next.renta; else next.renta = renta;
          return next;
        }), huchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
      } else {
        if (!user) throw new Error('Inicia sesión para guardar');
        await runTransaction(db, async transaction => {
          const ref = doc(db, 'movimientos', movId);
          const snap = await transaction.get(ref);
          if (!snap.exists() || snap.data().id_propietario !== user.uid) throw new Error('Movimiento no válido');
          transaction.update(ref, { renta: renta === null ? deleteField() : renta, updated_at: serverTimestamp() });
        });
      }
      showToast(renta === 'no' ? 'Quitado de la Renta' : renta === null ? 'Marca de la Renta quitada' : 'Marcado para la Renta', 'success');
    } catch (error) {
      showToast('No se ha podido guardar la marca de la Renta', 'error');
      throw error;
    }
  };

  const dismissDuplicate = async (aId: string, bId: string) => {
    if (aId === bId) throw new Error('Selecciona dos movimientos distintos');
    if (!isFirebaseConfigured) {
      if (![aId, bId].every(id => movimientos.some(m => m.id === id))) throw new Error('El movimiento no está disponible');
      const updated = movimientos.map(m => m.id === aId || m.id === bId ? {
        ...m, duplicados_descartados: Array.from(new Set([...(m.duplicados_descartados ?? []), m.id === aId ? bId : aId])),
      } : m);
      saveDemoState(updated, huchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
      return;
    }
    if (!user) throw new Error('Inicia sesión para guardar');
    await runTransaction(db, async transaction => {
      const aRef = doc(db, 'movimientos', aId), bRef = doc(db, 'movimientos', bId);
      const a = await transaction.get(aRef), b = await transaction.get(bRef);
      if (!a.exists() || !b.exists() || a.data().id_propietario !== user.uid || b.data().id_propietario !== user.uid) throw new Error('El movimiento no está disponible');
      transaction.update(aRef, { duplicados_descartados: arrayUnion(bId), updated_at: serverTimestamp() });
      transaction.update(bRef, { duplicados_descartados: arrayUnion(aId), updated_at: serverTimestamp() });
    });
  };

  const handleDismissCompensation = async (ingresoId: string, gastoId: string) => {
    if (!isFirebaseConfigured) {
      const updated = movimientos.map(m => m.id === ingresoId ? { ...m, compensaciones_descartadas: Array.from(new Set([...(m.compensaciones_descartadas || []), gastoId])) } : m);
      saveDemoState(updated, huchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
      return;
    }
    if (!user) throw new Error('Inicia sesión para guardar');
    await runTransaction(db, async transaction => {
      const ref = doc(db, 'movimientos', ingresoId);
      const snap = await transaction.get(ref);
      if (!snap.exists() || snap.data().id_propietario !== user.uid) throw new Error('El ingreso no está disponible');
      const descartadas = snap.data().compensaciones_descartadas || [];
      if (descartadas.length >= 200 && !descartadas.includes(gastoId)) throw new Error('Se ha alcanzado el límite de propuestas descartadas para este ingreso');
      transaction.update(ref, { compensaciones_descartadas: Array.from(new Set([...descartadas, gastoId])), updated_at: serverTimestamp() });
    });
  };

  const handleLinkMovimiento = async (baseMov: Movimiento, allocations: { mov: Movimiento; importe: number }[]) => {
    try {
      if (!isFirebaseConfigured) {
        const base = movimientos.find(m => m.id === baseMov.id);
        if (!base) throw new Error('El movimiento no está disponible');
        const currentAllocations = allocations.map(a => {
          const mov = movimientos.find(m => m.id === a.mov.id);
          if (!mov) throw new Error('Un movimiento no está disponible');
          return { mov, importe: a.importe };
        });
        const updates = compensationUpdates(base, currentAllocations);
        saveDemoState(movimientos.map(m => updates.has(m.id) ? { ...m, ...updates.get(m.id) } : m), huchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
      } else {
        if (!user) throw new Error('Inicia sesión para guardar');
        await runTransaction(db, async transaction => {
          const refs = [doc(db, 'movimientos', baseMov.id), ...allocations.map(a => doc(db, 'movimientos', a.mov.id))];
          const snaps = await Promise.all(refs.map(ref => transaction.get(ref)));
          const current = snaps.map(snap => {
            if (!snap.exists() || snap.data().id_propietario !== user.uid) throw new Error('Un movimiento no está disponible');
            return { ...snap.data(), id: snap.id } as Movimiento;
          });
          const updates = compensationUpdates(current[0], allocations.map((a, i) => ({ mov: current[i + 1], importe: a.importe })));
          for (const [id, update] of updates) transaction.update(doc(db, 'movimientos', id), { ...update, updated_at: serverTimestamp() });
        });
      }
      showToast('Compensación registrada correctamente', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Error al vincular', 'error');
      throw error;
    }
  };

  const handleUnlinkMovimiento = async (base: Movimiento, target?: Movimiento) => {
    const relatedIds = (m: Movimiento) => target ? [target.id] : linkedMovementIds(m);
    try {
      if (!isFirebaseConfigured) {
        const current = movimientos.find(m => m.id === base.id);
        if (!current) throw new Error('El movimiento no está disponible');
        const ids = relatedIds(current);
        const updates = unlinkCompensationUpdates(current, movimientos.filter(m => ids.includes(m.id)));
        saveDemoState(movimientos.map(m => updates.has(m.id) ? { ...m, ...updates.get(m.id) } : m), huchas, suscripciones, userStats || { total_ingresos: 0, total_gastos: 0 });
      } else {
        if (!user) throw new Error('Inicia sesión para guardar');
        await runTransaction(db, async transaction => {
          const ref = doc(db, 'movimientos', base.id);
          const snap = await transaction.get(ref);
          if (!snap.exists() || snap.data().id_propietario !== user.uid) throw new Error('El movimiento no está disponible');
          const current = { ...snap.data(), id: snap.id } as Movimiento;
          const relatedSnaps = await Promise.all(relatedIds(current).map(id => transaction.get(doc(db, 'movimientos', id))));
          const related = relatedSnaps.filter(s => s.exists()).map(s => {
            if (s.data().id_propietario !== user.uid) throw new Error('Un movimiento no está disponible');
            return { ...s.data(), id: s.id } as Movimiento;
          });
          const updates = unlinkCompensationUpdates(current, related);
          for (const [id, update] of updates) {
            const fields = Object.fromEntries(Object.entries(update).map(([key, value]) => [key, value === undefined ? deleteField() : value]));
            transaction.update(doc(db, 'movimientos', id), { ...fields, updated_at: serverTimestamp() });
          }
        });
      }
      showToast('Compensación deshecha', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Error al desvincular', 'error');
    }
  };

  return {
    handleUpdateMovimientoConcepto,
    handleUpdateMovimientoCategoria,
    handleUpdateMovimientoRenta,
    dismissDuplicate,
    handleDismissCompensation,
    handleLinkMovimiento,
    handleUnlinkMovimiento,
  };
};
