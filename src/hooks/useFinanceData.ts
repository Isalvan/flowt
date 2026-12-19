import { useEffect, useState, useRef } from 'react';
import { signOut, type User } from 'firebase/auth';
import {
  collection,
  query,
  where,
  onSnapshot,
  orderBy,
  limit,
  doc,
  serverTimestamp,
  getDocs,
  setDoc,
  deleteField,
  type Transaction,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { type Movimiento, type Hucha, type Suscripcion, type PendingEmail, type CorreoHistorico } from '../types';
import { usePrivacy } from '../context/PrivacyContext';
import { parseMovimientoDate } from '../utils/periodStats';
import { usePreferences } from '../context/PreferencesContext';
import { extraMonth, splitIncome, applySplit, recordedSplit, roundMoney, type IncomeSplit } from '../utils/incomeSplit';
import { isAllowedUser } from '../shared/allowedUsers';

import { sortDemoMovements } from '../utils/demoData';
import { useFeedback } from './finance/useFeedback';
import { useFinanceStats } from './finance/useFinanceStats';
import { useMovementWindow } from './finance/useMovementWindow';
import { useOlderMovements } from './finance/useOlderMovements';
import { useSubscriptionActions } from './finance/useSubscriptionActions';
import { useWalletActions } from './finance/useWalletActions';
import { useMovementActions } from './finance/useMovementActions';
import { useMovementReviewActions } from './finance/useMovementReviewActions';
import { usePendingEmailActions } from './finance/usePendingEmailActions';
import type { UserStats } from './finance/movementHelpers';
import { loadStoredDemoData } from '../utils/demoStorage';

export { parseMovimientoDate } from '../utils/periodStats';
export { SUBSCRIPTION_COLORS, FRECUENCIA_OPTIONS, CATEGORIA_OPTIONS, calcMensual } from './finance/subscriptionOptions';

export const useFinanceData = (forceDemo = false) => {
  const { inicioPeriodo } = usePreferences();
  const { isLocked } = usePrivacy();
  const [user, setUser] = useState<User | null>(null);
  // A Google account outside the allowlist signed in: it is signed out again and the login says why.
  const [accessDenied, setAccessDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isFirebaseConfigured, setIsFirebaseConfigured] = useState(true);
  
  // Real-time states
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [chartMovements, setChartMovements] = useState<Movimiento[]>([]);
  const [huchas, setHuchas] = useState<Hucha[]>([]);
  const [suscripciones, setSuscripciones] = useState<Suscripcion[]>([]);
  const [pendingEmails, setPendingEmails] = useState<PendingEmail[]>([]);
  const [historicoCorreos, setHistoricoCorreos] = useState<CorreoHistorico[]>([]);
  const [userStats, setUserStats] = useState<UserStats | null>(null);

  const windowStart = useMovementWindow(inicioPeriodo);
  const [chartMovementsLoading, setChartMovementsLoading] = useState(true);
  const [huchasLoading, setHuchasLoading] = useState(true);
  const uid = user?.uid;

  const { toast, setToast, confirmModal, setConfirmModal, showToast } = useFeedback();
  const {
    olderMovements, olderMovementsLoading, olderMovementsLoaded, olderMovementsError, loadOlderMovements,
  } = useOlderMovements({ uid, isFirebaseConfigured, isLocked, forceDemo, windowStart, showToast });

  const loadDemoData = () => {
    setIsFirebaseConfigured(false);
    const data = loadStoredDemoData();
    setMovimientos(data.movimientos);
    setChartMovements(data.movimientos);
    setHuchas(data.huchas);
    setSuscripciones(data.suscripciones);
    setUserStats(data.stats);
    setPendingEmails(data.pending);
    setChartMovementsLoading(false);
    setHuchasLoading(false);
    setLoading(false);
  };

  // Check if Firebase is available (or forceDemo overrides it)
  useEffect(() => {
    if (forceDemo || !import.meta.env.VITE_FIREBASE_API_KEY) {
      // Demo storage is an external source loaded when this subscription mode changes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsFirebaseConfigured(false);
      if (isLocked) {
        setMovimientos([]);
        setChartMovements([]);
        setHuchas([]);
        setSuscripciones([]);
        setPendingEmails([]);
        setHistoricoCorreos([]);
        setUserStats(null);
        setLoading(false);
      } else {
        loadDemoData();
      }
      return;
    }

    // Leaving the demo: back to Firebase, without the demo's movements on screen.
    setIsFirebaseConfigured(true);
    setMovimientos([]);
    setChartMovements([]);
    setHuchas([]);
    setSuscripciones([]);
    setPendingEmails([]);
    setUserStats(null);

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (currentUser && !isAllowedUser(currentUser)) {
        setAccessDenied(true);
        setUser(null);
        setLoading(false);
        void signOut(auth);
        return;
      }
      if (currentUser) setAccessDenied(false);
      setUser(currentUser);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [forceDemo, isLocked]);

  // Firebase Real-time subscriptions
  useEffect(() => {
    if (forceDemo || !import.meta.env.VITE_FIREBASE_API_KEY || !isFirebaseConfigured) return;

    // This flag follows the lifecycle of the Firestore listener below.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChartMovementsLoading(true);
    setHuchasLoading(true);
    if (!user || isLocked) {
      // Clear data states when locked or signed out to prevent network & memory exposure
      setMovimientos([]);
      setChartMovements([]);
      setHuchas([]);
      setSuscripciones([]);
      setPendingEmails([]);
      setHistoricoCorreos([]);
      setUserStats(null);
      return;
    }

    // Load recent movements (last 10 for dashboard)
    const qMov = query(
      collection(db, 'movimientos'),
      where('id_propietario', '==', user.uid),
      orderBy('fecha_operacion', 'desc'),
      limit(10)
    );

    const unsubMov = onSnapshot(qMov, (snapshot) => {
      const docs = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Movimiento));
      const sorted = [...docs].sort((a, b) => {
        const dA = parseMovimientoDate(a.fecha_operacion)?.getTime() || 0;
        const dB = parseMovimientoDate(b.fecha_operacion)?.getTime() || 0;
        return dB - dA;
      });
      setMovimientos(sorted);
    });

    // Load the complete date-bounded dashboard window
    const qChart = query(
      collection(db, 'movimientos'),
      where('id_propietario', '==', user.uid),
      where('fecha_operacion', '>=', windowStart),
      orderBy('fecha_operacion', 'desc')
    );

    const unsubChart = onSnapshot(qChart, (snapshot) => {
      const docs = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Movimiento));
      const sorted = [...docs].sort((a, b) => {
        const dA = parseMovimientoDate(a.fecha_operacion)?.getTime() || 0;
        const dB = parseMovimientoDate(b.fecha_operacion)?.getTime() || 0;
        return dB - dA;
      });
      setChartMovements(sorted);
      setChartMovementsLoading(false);
    }, (error) => {
      // Without this a failed listener would leave the dashboard loading for ever.
      console.error('Error loading dashboard movements:', error);
      setChartMovementsLoading(false);
      showToast('No se pudieron cargar los movimientos.');
    });

    // Load huchas ordered
    const qHuchas = query(
      collection(db, 'huchas'),
      where('id_propietario', '==', user.uid),
      orderBy('orden', 'asc')
    );

    const unsubHuchas = onSnapshot(qHuchas, (snapshot) => {
      const docs = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Hucha));
      setHuchas(docs);
      setHuchasLoading(false);
    }, (error) => {
      console.error('Error loading huchas:', error);
      setHuchasLoading(false);
    });

    // Load stats
    const unsubStats = onSnapshot(doc(db, 'stats', user.uid), async (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        setUserStats({
          total_ingresos: data.total_ingresos ?? 0,
          total_gastos: data.total_gastos ?? 0,
        });
      } else {
        // One-time stats builder fallback for old users
        const allMovSnapshot = await getDocs(
          query(collection(db, 'movimientos'), where('id_propietario', '==', user.uid))
        );
        let total_ingresos = 0;
        let total_gastos = 0;
        
        for (const d of allMovSnapshot.docs) {
          const m = d.data() as Movimiento;
          if (m.es_interno || m.transfer_id) continue;
          const importe = m.importe ?? 0;
          if (m.tipo === 'ingreso') total_ingresos += importe;
          else total_gastos += importe;
        }

        await setDoc(doc(db, 'stats', user.uid), {
          total_ingresos,
          total_gastos,
          updated_at: serverTimestamp(),
        });
      }
    });

    // Load subscriptions
    const qSuscripciones = query(
      collection(db, 'suscripciones'),
      where('id_propietario', '==', user.uid),
      orderBy('created_at', 'asc')
    );

    const unsubSuscripciones = onSnapshot(qSuscripciones, (snapshot) => {
      const docs = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Suscripcion));
      setSuscripciones(docs);
    });

    // Load pending review emails
    const qPending = query(
      collection(db, 'correos_pendientes'),
      where('id_propietario', '==', user.uid),
      where('procesado', '==', false)
    );

    const unsubPending = onSnapshot(qPending, (snapshot) => {
      const docs = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as unknown as PendingEmail));
      setPendingEmails(docs);
    });

    // Load historico correos
    const qHistorico = query(
      collection(db, 'correos_historico'),
      where('id_propietario', '==', user.uid),
      orderBy('created_at', 'desc'),
      limit(50) // Adjust limit as needed
    );

    const unsubHistorico = onSnapshot(qHistorico, (snapshot) => {
      const docs = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as CorreoHistorico));
      setHistoricoCorreos(docs);
    });

    return () => {
      unsubMov();
      unsubChart();
      unsubHuchas();
      unsubStats();
      unsubSuscripciones();
      unsubPending();
      unsubHistorico();
    };
  }, [user, isFirebaseConfigured, isLocked, forceDemo, windowStart, showToast]);

  const hasRepairedStats = useRef(false);

  // Autorepair stats mathematical mismatches (Global rebuild)
  useEffect(() => {
    if (loading || !user || !isFirebaseConfigured || !userStats || hasRepairedStats.current) return;

    const checkAndRepairStats = async () => {
      try {
        hasRepairedStats.current = true;
        const allMovSnapshot = await getDocs(
          query(collection(db, 'movimientos'), where('id_propietario', '==', user.uid))
        );

        let grossGastos = 0;
        let grossIngresos = 0;

        allMovSnapshot.docs.forEach(d => {
          const m = d.data() as Movimiento;
          if (m.es_interno || m.transfer_id) return;
          if (m.tipo === 'gasto') {
            grossGastos += m.importe;
          } else if (m.tipo === 'ingreso') {
            grossIngresos += m.importe;
          }
        });

        if (Math.abs(userStats.total_ingresos - grossIngresos) > 0.05 || Math.abs(userStats.total_gastos - grossGastos) > 0.05) {
          console.log('Stats mismatch detected, updating locally...', { grossIngresos, grossGastos, userStats });
          setUserStats(prev => prev ? { ...prev, total_ingresos: grossIngresos, total_gastos: grossGastos } : null);
        }
      } catch (error) {
        console.error('Error in auto-repair:', error);
      }
    };

    checkAndRepairStats();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user, isFirebaseConfigured, userStats]);

  // Save Demo helper
  const saveDemoState = (
    newMovs: Movimiento[], 
    newHuchas: Hucha[], 
    newSubs: Suscripcion[], 
    newStats: UserStats,
    newPending?: PendingEmail[]
  ) => {
    const sorted = sortDemoMovements(newMovs);
    setMovimientos(sorted);
    setChartMovements(sorted);
    setHuchas(newHuchas);
    setSuscripciones(newSubs);
    setUserStats(newStats);
    
    const currentPending = newPending !== undefined ? newPending : pendingEmails;
    setPendingEmails(currentPending);
    localStorage.setItem('flowt-demo-pending', JSON.stringify(currentPending));
    
    localStorage.setItem('flowt-demo-movimientos', JSON.stringify(sorted));
    localStorage.setItem('flowt-demo-huchas', JSON.stringify(newHuchas));
    localStorage.setItem('flowt-demo-suscripciones', JSON.stringify(newSubs));
    localStorage.setItem('flowt-demo-stats', JSON.stringify(newStats));
  };

  // Read rules and balances before planning any transaction writes.
  const readHuchas = async (transaction: Transaction, extraIds: string[] = []): Promise<Hucha[]> => {
    const current: Hucha[] = [];
    for (const id of new Set([...huchas.map(h => h.id), ...extraIds])) {
      const snap = await transaction.get(doc(db, 'huchas', id));
      if (snap.exists()) {
        if (snap.data().id_propietario !== user?.uid) throw new Error('Hucha no válida');
        current.push({ ...snap.data(), id } as Hucha);
      }
    }
    return current;
  };

  const writeSplit = (transaction: Transaction, current: Hucha[], split: IncomeSplit) => {
    for (const h of applySplit(current, split)) {
      if (!split.saldos[h.id] && !split.deudas[h.id] && !split.extras?.[h.id]) continue;
      transaction.update(doc(db, 'huchas', h.id), {
        saldo_acumulado: h.saldo_acumulado,
        ...(split.extras?.[h.id] && (!split.reverseExtras || current.find(wallet => wallet.id === h.id)?.extra_ultimo === split.extras[h.id])
          ? { extra_ultimo: h.extra_ultimo || deleteField() } : {}),
        ...(split.deudas[h.id] ? { deuda_pendiente: h.deuda_pendiente, deuda_con: h.deuda_con || deleteField() } : {}),
        updated_at: serverTimestamp(),
      });
    }
  };

  // ----------------------------------------------------
  // Operations & Actions (Symmetrical Firebase & Demo)
  // ----------------------------------------------------

  const {
    handleCreateOrUpdateHucha,
    handleDeleteHucha,
    handleRestoreHucha,
    handleTransfer,
    handlePrestamo,
    handleSubsanarHucha,
    handleRevertirDeuda,
  } = useWalletActions({
    user, isFirebaseConfigured, forceDemo, huchas, movimientos, suscripciones, userStats,
    saveDemoState, readHuchas, writeSplit, showToast, setConfirmModal,
  });

  const {
    handleUpdateMovimientoConcepto,
    handleUpdateMovimientoCategoria,
    handleUpdateMovimientoRenta,
    dismissDuplicate,
    handleDismissCompensation,
    handleLinkMovimiento,
    handleUnlinkMovimiento,
  } = useMovementReviewActions({
    user, isFirebaseConfigured, huchas, movimientos, suscripciones, userStats, saveDemoState, showToast,
  });

  const {
    handleConvertMovimiento,
    handleChangeMovimientoHucha,
    countMovimientosWithoutBank,
    assignMovimientosWithoutBank,
    handleAttachTicket,
    handleCreateManualMovimiento,
    handleReconcileBankBalance,
    handleDeleteMovimiento,
  } = useMovementActions({
    user, isFirebaseConfigured, isLocked, huchas, movimientos, suscripciones, userStats,
    saveDemoState, readHuchas, writeSplit, showToast,
  });

  const {
    handleCreateOrUpdateSuscripcion,
    handleDeleteSuscripcion,
    handleToggleSuscripcion,
    handleCancelSuscripcion,
    handleUndoCancelSuscripcion,
  } = useSubscriptionActions({
    user, isFirebaseConfigured, huchas, suscripciones, movimientos, userStats, saveDemoState, showToast, setConfirmModal,
  });

  const {
    handleApprovePendingEmail,
    handleDiscardPendingEmail,
  } = usePendingEmailActions({
    user, isFirebaseConfigured, huchas, movimientos, suscripciones, pendingEmails, userStats,
    saveDemoState, readHuchas, writeSplit, showToast,
  });

  // ----------------------------------------------------
  // Interactive Demo Simulator Method
  // ----------------------------------------------------
  const injectDemoMovement = (tipo: 'ingreso' | 'gasto', concepto: string, importe: number, selectedHuchaId?: string) => {
    if (isFirebaseConfigured) return; // Only allowed in Demo Mode

    const id = 'm-' + Math.random().toString(36).substr(2, 9);
    const addedMov: Movimiento = {
      id,
      tipo,
      concepto,
      importe,
      fecha_operacion: new Date(),
      hucha_id: tipo === 'gasto' ? (selectedHuchaId || huchas.find(h => h.es_principal && h.activa !== false)?.id || huchas.find(h => h.activa !== false)?.id) : undefined
    };

    const split = tipo === 'ingreso' ? splitIncome(importe, huchas, { extraMonth: extraMonth(addedMov) }) : null;
    if (split) addedMov.reparto_aplicado = recordedSplit(split);
    const nextHuchas = split ? applySplit(huchas, split) : huchas.map(h => h.id === addedMov.hucha_id
      ? { ...h, saldo_acumulado: roundMoney(Math.max(0, h.saldo_acumulado - importe)) } : h);
    const nextMovs = [addedMov, ...movimientos];

    const nextStats = { ...(userStats || { total_ingresos: 0, total_gastos: 0 }) };
    if (tipo === 'ingreso') {
      nextStats.total_ingresos += importe;
    } else {
      nextStats.total_gastos += importe;
    }

    saveDemoState(nextMovs, nextHuchas, suscripciones, nextStats);
    showToast(`Movimiento inyectado: ${concepto} (${tipo === 'ingreso' ? '+' : '-'}${importe} €)`, 'success');
  };

  const {
    totalIngresos, mediaIngresos, totalGastos, balance, totalMensualSuscripciones, huchaMonthlyBudgets, principalHucha, chartData,
  } = useFinanceStats({ chartMovements, huchas, suscripciones, userStats, inicioPeriodo });

  return {
    user,
    accessDenied,
    loading,
    isFirebaseConfigured,
    movimientos,
    chartMovements,
    chartMovementsLoading,
    huchasLoading,
    olderMovements,
    olderMovementsLoading,
    olderMovementsLoaded,
    olderMovementsError,
    loadOlderMovements,
    huchas,
    suscripciones,
    pendingEmails,
    historicoCorreos,
    userStats,
    totalIngresos,
    mediaIngresos,
    totalGastos,
    balance,
    totalMensualSuscripciones,
    huchaMonthlyBudgets,
    principalHucha,
    chartData,
    toast,
    setToast,
    confirmModal,
    setConfirmModal,
    showToast,
    handleCreateOrUpdateHucha,
    handleDeleteHucha,
    handleRestoreHucha,
    handleTransfer,
    handlePrestamo,
    handleUpdateMovimientoConcepto,
    handleUpdateMovimientoCategoria,
    handleUpdateMovimientoRenta,
    handleDismissCompensation,
    dismissDuplicate,
    handleConvertMovimiento,
    handleLinkMovimiento,
    handleUnlinkMovimiento,
    handleCreateOrUpdateSuscripcion,
    handleDeleteSuscripcion,
    handleToggleSuscripcion,
    handleCancelSuscripcion,
    handleUndoCancelSuscripcion,
    handleChangeMovimientoHucha,
    handleApprovePendingEmail,
    handleDiscardPendingEmail,
    handleCreateManualMovimiento,
    handleAttachTicket,
    countMovimientosWithoutBank,
    assignMovimientosWithoutBank,
    handleDeleteMovimiento,
    handleReconcileBankBalance,
    handleSubsanarHucha,
    handleRevertirDeuda,
    injectDemoMovement,
  };
};

function onAuthStateChanged(auth: any, callback: (user: User | null) => void) {
  // Symmetrical dummy auth listener
  return auth.onAuthStateChanged ? auth.onAuthStateChanged(callback) : () => {};
}
