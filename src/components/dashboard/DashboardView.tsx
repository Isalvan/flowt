import React, { useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, CalendarClock, Check, ChevronDown, Coins, Dices, FileText, Fingerprint, Landmark, LineChart, Lock, Percent, PieChart, Plus, ScanLine, TrendingUp, Waypoints } from "lucide-react";
import type { Hucha, LoadableResource, Movimiento, ResourceLoadStates, Suscripcion } from "../../types";
import { usePrivacy } from "../../context/PrivacyContext";
import { groupMovementsByMonth, parseMovimientoDate } from "../../utils/periodStats";
import { getNextSubscriptionChargeDate } from "../../utils/subscriptions";
import { cuentaEnEstadisticas, importeEnEstadisticas } from "../../utils/movements";
import { EmptyIllustration } from "../common/EmptyIllustration";
import { HuchaCard } from "./HuchaCard";
import { ActivityList } from "./ActivityList";
import { AnalyticsSection, CategoryBreakdown } from "./LazyCharts";
import { FinancialOverview } from "./FinancialOverview";
import { MonthlySummary } from "./MonthlySummary";
import { BanksCard } from "./BanksCard";
import { SmallPurchasesCard } from "./SmallPurchasesCard";
import { DominoCard } from "./DominoCard";
import { MoreActionsMenu } from "./MoreActionsMenu";
import { PredictiveChart } from "./LazyCharts";
import { MoneyFlowCard } from "./MoneyFlowCard";
import { PersonalInflationCard } from "./PersonalInflationCard";
import { RentaCard } from "./RentaCard";
import type { RentaSave } from "./RentaPicker";
import { ServiceIcon } from "./ServiceIcon";
import { MoreAnalysis } from "./MoreAnalysis";
import { PHONE_QUERY, useMediaQuery } from "../../hooks/useMediaQuery";
import { WrappedCard } from "../wrapped/WrappedCard";
import { walletAccent } from "../../utils/walletAccent";
import { usePreferences } from "../../context/PreferencesContext";
import { payrollDates, periodOf, previousPeriod } from "../../utils/periods";
import { forecastMonthEnd } from "../../utils/monthEndForecast";
import type { WrappedPeriod } from "../../utils/wrapped";

type TimePeriod = "este_mes" | "mes_pasado" | "este_anio" | "historico";
const PERIODS: { value: TimePeriod; label: string }[] = [
  { value: "este_mes", label: "Este mes" },
  { value: "mes_pasado", label: "Mes pasado" },
  { value: "este_anio", label: "Este año" },
  { value: "historico", label: "Histórico" },
];
const greetingFor = (date: Date) => {
  const hour = date.getHours();
  if (hour >= 6 && hour < 13) return "Buenos días";
  if (hour >= 13 && hour < 21) return "Buenas tardes";
  return "Buenas noches";
};
interface ChartDatum {
  name: string;
  ingresos: number;
  gastos: number;
}
interface DashboardViewProps {
  /** First name for the greeting; left out while data is locked. */
  userName?: string;
  /** Whether a privacy PIN exists yet; picks the wording of the locked state. */
  hasPin?: boolean;
  /** Opens the PIN prompt. With it, a locked dashboard shows one clear way in. */
  onUnlock?: () => void;
  movimientos: Movimiento[];
  chartMovements: Movimiento[];
  chartMovementsLoading?: boolean;
  olderMovements?: Movimiento[];
  olderMovementsLoading?: boolean;
  olderMovementsLoaded?: boolean;
  olderMovementsError?: boolean;
  loadOlderMovements?: () => Promise<void>;
  resourceStates?: ResourceLoadStates;
  onRetryResources?: (resources?: LoadableResource[]) => Promise<void>;
  huchas: Hucha[];
  suscripciones: Suscripcion[];
  balance: number;
  huchaMonthlyBudgets: Record<string, number>;
  chartData: ChartDatum[];
  onUpdateConcepto: (id: string, concepto: string) => void;
  onUpdateCategoria?: (id: string, categoria: string) => Promise<void>;
  onUpdateRenta?: RentaSave;
  onAcceptCompensation?: (base: Movimiento, allocations: { mov: Movimiento; importe: number }[]) => Promise<void>;
  onDismissCompensation?: (ingresoId: string, gastoId: string) => Promise<void>;
  onDismissDuplicate?: (aId: string, bId: string) => Promise<void>;
  onConvert: (m: Movimiento) => void;
  onLink: (m: Movimiento) => void;
  onUnlink: (m: Movimiento) => void;
  onChangeHucha: (m: Movimiento, id: string) => void;
  onDeleteMovimiento: (m: Movimiento) => void;
  onSubsanar?: (h: Hucha) => void;
  onRevertirDeuda?: (h: Hucha) => void;
  onReconcile?: (huchaId: string, amount: number) => Promise<void>;
  onOpenHuchaModal: (h: Hucha | null) => void;
  onDeleteHucha: (h: Hucha) => void;
  onOpenTransferModal: () => void;
  onOpenHistoryModal: () => void;
  onOpenManualMovimientoModal: () => void;
  onOpenTicket?: () => void;
  onOpenCalendar?: () => void;
  onOpenWrapped?: (period: WrappedPeriod) => void;
  onOpenWrappedSelector?: () => void;
  userId?: string | null;
}

export const DashboardView: React.FC<DashboardViewProps> = (props) => {
  const { isLocked, formatCurrency, biometricEnabled, openUnlockModal } = usePrivacy();
  const { inicioPeriodo, cifraDestacada } = usePreferences();
  // On a phone, Inicio keeps what you check daily on top and folds the analysis cards.
  const isPhone = useMediaQuery(PHONE_QUERY);
  // `movimientos` only holds the latest few; the pace needs the loaded 12-month window.
  const rentaMovements = useMemo(() => [...props.chartMovements, ...(props.olderMovements ?? [])],
    [props.chartMovements, props.olderMovements]);

  const forecast = useMemo(() => forecastMonthEnd(props.huchas, props.chartMovements, props.suscripciones),
    [props.huchas, props.chartMovements, props.suscripciones]);
  const periodConfig = useMemo(() => ({
    inicioPeriodo, nominas: payrollDates([...props.chartMovements, ...(props.olderMovements ?? [])]),
  }), [inicioPeriodo, props.chartMovements, props.olderMovements]);
  const periods = PERIODS.map(p => inicioPeriodo === 1 ? p : {
    ...p, label: p.value === "este_mes" ? "Este periodo" : p.value === "mes_pasado" ? "Periodo anterior" : p.label,
  });
  const [period, setPeriod] = useState<TimePeriod>("historico");
  const [periodOpen, setPeriodOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const walletsRef = useRef<HTMLDivElement>(null);
  const [activeWallet, setActiveWallet] = useState(0);
  // Scroll position at which each carousel item snaps to the start.
  const walletStops = (el: HTMLDivElement) => {
    const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    return (Array.from(el.children) as HTMLElement[]).map((c) => c.offsetLeft - el.offsetLeft - pad);
  };
  const onWalletsScroll = () => {
    const el = walletsRef.current;
    if (!el) return;
    const stops = walletStops(el);
    let best = 0;
    stops.forEach((x, i) => {
      if (Math.abs(x - el.scrollLeft) < Math.abs(stops[best] - el.scrollLeft)) best = i;
    });
    // At the far end the last wallet can't reach the start, so it counts as the one in view.
    if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) best = stops.length - 1;
    // The last item is the "Nueva cartera" tile, which has no dot.
    setActiveWallet(Math.min(best, Math.max(0, stops.length - 2)));
  };
  const scrollToWallet = (i: number) => {
    const el = walletsRef.current;
    if (el) el.scrollTo({ left: walletStops(el)[i] ?? 0, behavior: "smooth" });
  };
  const periodRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!periodOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!periodRef.current?.contains(event.target as Node))
        setPeriodOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPeriodOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [periodOpen]);
  const { loadOlderMovements } = props;
  const olderErrorRef = useRef(Boolean(props.olderMovementsError));
  useEffect(() => {
    olderErrorRef.current = Boolean(props.olderMovementsError);
  }, [props.olderMovementsError]);
  useEffect(() => {
    if (period === "historico" && !isLocked && !olderErrorRef.current) void loadOlderMovements?.();
  }, [period, isLocked, loadOlderMovements]);
  const chartError = !isLocked && props.resourceStates?.chart === "error";
  const historicalError = !isLocked && period === "historico" && Boolean(props.olderMovementsError);
  const periodError = chartError || historicalError;
  const periodLoading = !isLocked && !periodError && Boolean(props.chartMovementsLoading || (period === "historico" && (
    props.olderMovementsLoading || (loadOlderMovements && !props.olderMovementsLoaded)
  )));
  const periodStatus = periodError ? "error" : periodLoading ? "loading" : undefined;
  const periodErrorMessage = chartError
    ? "No se pudieron cargar los movimientos."
    : "No se pudieron cargar los movimientos históricos.";
  const onRetryPeriod = periodError ? () => {
    if (chartError) void props.onRetryResources?.(["chart"]);
    if (historicalError) void loadOlderMovements?.();
  } : undefined;
  const summaryStatus = !isLocked && props.resourceStates
    ? (props.resourceStates.summary === "ready" ? undefined : props.resourceStates.summary)
    : undefined;
  const onRetryBalance = summaryStatus === "error" && props.onRetryResources
    ? () => void props.onRetryResources?.(["summary"])
    : undefined;
  const walletsStatus = !isLocked && props.resourceStates
    ? (props.resourceStates.wallets === "ready" ? undefined : props.resourceStates.wallets)
    : undefined;
  const subscriptionsStatus = !isLocked && props.resourceStates
    ? (props.resourceStates.subscriptions === "ready" ? undefined : props.resourceStates.subscriptions)
    : undefined;
  const recentStatus = !isLocked && props.resourceStates
    ? (props.resourceStates.recent === "ready" ? undefined : props.resourceStates.recent)
    : undefined;
  const filtered = useMemo(() => {
    if (period === "historico")
      return [...props.chartMovements, ...(props.olderMovements ?? [])].filter(cuentaEnEstadisticas);
    const now = new Date();
    const current = periodOf(now, inicioPeriodo, periodConfig.nominas);
    const selected = period === "mes_pasado" ? previousPeriod(current, inicioPeriodo, periodConfig.nominas) : current;
    return props.chartMovements.filter((m) => {
      if (!cuentaEnEstadisticas(m)) return false;
      const d = parseMovimientoDate(m.fecha_operacion);
      if (!d) return false;
      if (period === "este_anio") return d.getFullYear() === now.getFullYear();
      return d >= selected.start && d < selected.end;
    });
  }, [props.chartMovements, props.olderMovements, period, inicioPeriodo, periodConfig]);
  const ingresos = filtered
    .filter((m) => m.tipo === "ingreso")
    .reduce((sum, m) => sum + importeEnEstadisticas(m), 0);
  const gastos = filtered
    .filter((m) => m.tipo === "gasto")
    .reduce((sum, m) => sum + importeEnEstadisticas(m), 0);
  const periodChartData = useMemo(() => groupMovementsByMonth(filtered, [], periodConfig), [filtered, periodConfig]);
  const trend = useMemo(
    () =>
      filtered
        .map((m) => ({
          time: parseMovimientoDate(m.fecha_operacion)?.getTime() ?? 0,
          value: (m.tipo === "ingreso" ? 1 : -1) * importeEnEstadisticas(m),
        }))
        .sort((a, b) => a.time - b.time)
        .reduce<number[]>(
          (running, point) => [
            ...running,
            (running[running.length - 1] ?? 0) + point.value,
          ],
          [],
        ),
    [filtered],
  );
  const upcoming = useMemo(
    () =>
      props.suscripciones
        .filter((s) => s.activa)
        .map((sub) => {
          const date = getNextSubscriptionChargeDate(sub);
          const daysLeft = Math.max(
            0,
            Math.ceil(
              (date.getTime() -
                new Date(new Date().setHours(0, 0, 0, 0)).getTime()) /
                86400000,
            ),
          );
          return { sub, date, daysLeft };
        })
        .sort((a, b) => a.daysLeft - b.daysLeft)
        .slice(0, 3),
    [props.suscripciones],
  );
  const periodLabel =
    periods.find((p) => p.value === period)?.label ?? "Histórico";
  const wallets = props.huchas.filter((h) => h.activa !== false);
  const featuredIndex = wallets.findIndex(h => h.id === cifraDestacada);
  const featuredWallet = wallets[featuredIndex];
  const walletsTotal = wallets.reduce(
    (sum, h) => sum + Math.max(0, h.saldo_acumulado),
    0,
  );
  // Cash is not in any bank, so it stays out of the comparison with the banks.
  const cashTotal = wallets.reduce(
    (sum, h) => sum + (h.es_metalico ? Math.max(0, h.saldo_acumulado) : 0),
    0,
  );
  const now = new Date();
  const today = now.toLocaleDateString("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const step = (i: number) => ({ "--i": i }) as React.CSSProperties;
  const column = "flex min-w-0 flex-col gap-4 [&>*:last-child]:flex-1";
  const dueLabel = (daysLeft: number) =>
    daysLeft === 0
      ? "Vence hoy"
      : daysLeft === 1
        ? "Vence mañana"
        : `Vence en ${daysLeft} días`;

  const greeting = (
    <div className="min-w-0">
      <h2 className="font-title text-[1.75rem] font-bold leading-tight text-ink sm:text-4xl">
        {greetingFor(now)}
        {props.userName ? `, ${props.userName}` : ""}
      </h2>
      <p className="mt-1 text-sm text-ink-soft first-letter:uppercase">
        {today}
      </p>
    </div>
  );

  // Locked: the data is not even loaded, so say so instead of showing empty lists.
  if (isLocked && props.onUnlock) {
    return (
      <div className="space-y-5 sm:space-y-7">
        <header className="rise" style={step(0)}>
          {greeting}
        </header>
        <section
          className="rise dashboard-surface grid place-items-center px-6 py-14 text-center sm:py-20"
          style={step(1)}
        >
          <span className="grid h-16 w-16 place-items-center rounded-full border-[3px] border-sun-500 text-ink">
            <Lock size={22} />
          </span>
          <h3 className="font-title mt-6 text-balance text-2xl font-bold text-ink sm:text-3xl">
            {props.hasPin ? "Tus datos están ocultos" : "Protege tus datos con un PIN"}
          </h3>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-soft">
            {props.hasPin
              ? biometricEnabled
                ? "Usa el desbloqueo de este dispositivo o tu PIN para ver tus saldos, carteras y movimientos."
                : "Introduce tu PIN para ver tus saldos, carteras y movimientos."
              : "Flowt mantiene tus saldos ocultos hasta que introduces un PIN de 4 dígitos. Créalo para empezar."}
          </p>
          <button
            type="button"
            onClick={props.onUnlock}
            className="dashboard-primary-button mt-7 !px-6 !py-3.5 !text-sm"
          >
            {props.hasPin && biometricEnabled ? <Fingerprint size={15} /> : <Lock size={15} />}
            {props.hasPin ? "Desbloquear" : "Crear PIN"}
          </button>
          {props.hasPin && biometricEnabled && (
            <button type="button" className="mt-3 rounded-lg px-2 py-1 text-xs font-bold text-brand-ink underline-offset-4 hover:underline" onClick={() => openUnlockModal(undefined, { pinOnly: true })}>Usar el PIN</button>
          )}
          <p className="mt-4 hidden text-xs text-ink-faint md:block">
            o pulsa{" "}
            <kbd className="rounded-md border border-line-strong bg-surface-2 px-1.5 py-0.5 font-sans text-[11px] font-bold text-ink-soft">
              P
            </kbd>
          </p>
        </section>
      </div>
    );
  }

  const upcomingCard = (
    <section className="dashboard-surface min-w-0 p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="dashboard-icon bg-brand-tint text-brand-ink">
            <CalendarClock size={18} />
          </span>
          <div className="min-w-0">
            <h3 className="dashboard-heading">Próximos cargos</h3>
            <p className="dashboard-subtitle">Movimientos programados</p>
          </div>
        </div>
        <button
          type="button"
          onClick={props.onOpenCalendar}
          className="shrink-0 rounded-lg py-1 text-xs font-bold text-brand-ink underline-offset-4 hover:underline"
        >
          Ver calendario
        </button>
      </div>
      {upcoming.length ? (
        <div className="divide-y divide-line">
          {upcoming.map(({ sub, date, daysLeft }) => (
            <div key={sub.id} className="flex items-center gap-3 py-3">
              <ServiceIcon name={sub.nombre} color={sub.color} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-bold text-ink">
                  {sub.nombre}
                </p>
                <p className="text-[11px] text-ink-soft">
                  <span
                    className={
                      daysLeft <= 3
                        ? "font-bold text-sun-600 dark:text-sun-300"
                        : ""
                    }
                  >
                    {dueLabel(daysLeft)}
                  </span>{" "}
                  ·{" "}
                  {date.toLocaleDateString("es-ES", {
                    day: "numeric",
                    month: "short",
                  })}
                </p>
              </div>
              <span className="text-[13px] font-extrabold tabular-nums text-ink">
                {isLocked
                  ? "•• €"
                  : formatCurrency(sub.mi_parte ?? sub.importe)}
              </span>
            </div>
          ))}
        </div>
      ) : subscriptionsStatus === "error" ? (
        <div role="alert" className="dashboard-empty">
          <p>No se pudieron cargar las suscripciones.</p>
          {props.onRetryResources && (
            <button
              type="button"
              onClick={() => void props.onRetryResources?.(["subscriptions"])}
              className="dashboard-secondary-button mt-2"
            >
              Reintentar
            </button>
          )}
        </div>
      ) : subscriptionsStatus === "loading" ? (
        <div role="status" className="dashboard-empty">
          <p>Cargando suscripciones…</p>
        </div>
      ) : (
        <div className="dashboard-empty">
          <p>No hay cargos próximos</p>
        </div>
      )}
      {upcoming.length > 0 && (
        <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
          Las fechas se calculan desde tus suscripciones activas.
        </p>
      )}
    </section>
  );

  const activityProps = {
    movimientos: props.movimientos,
    allMovimientos: props.chartMovements,
    huchas: props.huchas,
    huchaMonthlyBudgets: props.huchaMonthlyBudgets,
    onUpdateConcepto: props.onUpdateConcepto,
    onUpdateCategoria: props.onUpdateCategoria,
    onUpdateRenta: props.onUpdateRenta,
    onAcceptCompensation: props.onAcceptCompensation,
    onDismissCompensation: props.onDismissCompensation,
    onDismissDuplicate: props.onDismissDuplicate,
    onConvert: props.onConvert,
    onLink: props.onLink,
    onUnlink: props.onUnlink,
    onChangeHucha: props.onChangeHucha,
    onDeleteMovimiento: props.onDeleteMovimiento,
    loadStatus: recentStatus,
    onRetry: recentStatus === "error" && props.onRetryResources ? () => void props.onRetryResources?.(["recent"]) : undefined,
  };

  const rentaCard = (
    <RentaCard
      movimientos={rentaMovements}
      onUpdateRenta={props.onUpdateRenta}
      olderMovementsLoaded={props.olderMovementsLoaded}
      olderMovementsLoading={props.olderMovementsLoading}
      loadOlderMovements={props.loadOlderMovements}
    />
  );

  return (
    <div className="space-y-5 sm:space-y-7">
      <header
        className="rise flex flex-col gap-4 md:flex-row md:items-end md:justify-between"
        style={step(0)}
      >
        {greeting}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={props.onOpenManualMovimientoModal}
            aria-label="Añadir movimiento"
            className="dashboard-primary-button min-w-0 flex-1 md:order-last md:flex-none"
          >
            <Plus size={16} className="shrink-0" />
            {/* Short label on narrow phones so the whole row fits on one line. */}
            <span className="min-[440px]:hidden">Añadir</span>
            <span className="hidden min-[440px]:inline">Añadir movimiento</span>
          </button>
          {props.onOpenTicket && <button type="button" onClick={props.onOpenTicket} className="dashboard-secondary-button" aria-label="Escanear ticket" title="Escanear ticket"><ScanLine size={16} /><span className="hidden sm:inline">Escanear ticket</span></button>}
          <div ref={periodRef} className="relative">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={periodOpen}
              onClick={() => setPeriodOpen(!periodOpen)}
              className="dashboard-secondary-button"
            >
              {periodLabel}
              <ChevronDown
                size={14}
                className={`transition-transform duration-200 ${periodOpen ? "rotate-180" : ""}`}
              />
            </button>
            {periodOpen && (
              <div
                role="listbox"
                aria-label="Periodo"
                className="glass-panel animate-in fade-in slide-in-from-top-1 absolute right-0 top-[calc(100%+6px)] z-40 w-40 rounded-2xl p-1 duration-150 md:left-0 md:right-auto"
              >
                {periods.map(({ value, label }) => (
                  <button
                    role="option"
                    aria-selected={period === value}
                    type="button"
                    key={value}
                    onClick={() => {
                      setPeriod(value);
                      setPeriodOpen(false);
                      if (value === "historico" && props.olderMovementsError && !isLocked) void loadOlderMovements?.();
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-bold transition-colors hover:bg-surface-2 ${period === value ? "text-brand-ink" : "text-ink"}`}
                  >
                    {label}
                    {period === value && <Check size={14} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <MoreActionsMenu
            open={actionsOpen}
            onToggle={() => setActionsOpen(!actionsOpen)}
            onClose={() => setActionsOpen(false)}
            onNewHucha={() => props.onOpenHuchaModal(null)}
            onTransfer={props.onOpenTransferModal}
            onHistory={props.onOpenHistoryModal}
            onWrapped={props.onOpenWrappedSelector}
          />
        </div>
      </header>

      <div className="rise" style={step(1)}>
        <FinancialOverview
          balance={props.balance}
          balanceStatus={summaryStatus}
          onRetryBalance={onRetryBalance}
          featured={featuredWallet ? { nombre: featuredWallet.nombre, saldo: featuredWallet.saldo_acumulado, accent: walletAccent(featuredIndex).fill } : undefined}
          ingresos={ingresos}
          gastos={gastos}
          periodLabel={periodLabel}
          periodStatus={periodStatus}
          periodErrorMessage={periodErrorMessage}
          onRetryPeriod={onRetryPeriod}
          trend={trend}
        />
      </div>

      {!isLocked && props.onOpenWrapped && (
        <WrappedCard
          className="rise"
          style={step(1)}
          movimientos={props.chartMovements}
          inicioPeriodo={inicioPeriodo}
          userId={props.userId}
          onOpen={props.onOpenWrapped}
        />
      )}

      <section className="rise" style={step(2)}>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h3 className="dashboard-heading">Mis carteras</h3>
            <p className="dashboard-subtitle">
              {walletsStatus === "error" ? (
                "No disponibles"
              ) : walletsStatus === "loading" ? (
                "Cargando…"
              ) : (
                <>
                  {wallets.length} {wallets.length === 1 ? "activa" : "activas"}
                  {!isLocked && walletsTotal > 0 && (
                    <> · {formatCurrency(walletsTotal)} repartidos</>
                  )}
                </>
              )}
            </p>
          </div>
          {/* From tablet up; on a phone the tile at the end of the carousel does this. */}
          {wallets.length > 0 && (
            <div className="hidden shrink-0 sm:block">
              <button
                type="button"
                onClick={() => props.onOpenHuchaModal(null)}
                className="dashboard-secondary-button"
              >
                <Plus size={15} /> Nueva cartera
              </button>
            </div>
          )}
        </div>
        {!isLocked && walletsTotal > 0 && wallets.length > 1 && (
          <div
            role="img"
            aria-label="Cómo se reparte tu saldo entre las carteras"
            className="mb-3 flex h-1.5 gap-0.5"
          >
            {wallets.map((h, i) => {
              const share = Math.max(0, h.saldo_acumulado) / walletsTotal;
              return share > 0 ? (
                <span
                  key={h.id}
                  title={`${h.nombre} · ${Math.round(share * 100)}%`}
                  className={`h-full min-w-1 rounded-full ${walletAccent(i).fill}`}
                  style={{ width: `${share * 100}%` }}
                />
              ) : null;
            })}
          </div>
        )}
        <div
          ref={walletsRef}
          onScroll={onWalletsScroll}
          className="flowt-wallets-grid -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
          {wallets.length ? (
            <>
              {wallets.map((h, i) => (
                <div key={h.id} className="min-w-[78vw] snap-start sm:min-w-0">
                  <HuchaCard
                    lenderName={props.huchas.find(lender => lender.id === h.deuda_con)?.nombre}
                    hucha={h}
                    prevision={forecast[h.id]}
                    index={i}
                    onEdit={props.onOpenHuchaModal}
                    onDelete={props.onDeleteHucha}
                    onSubsanar={props.onSubsanar}
                    onRevertirDeuda={props.onRevertirDeuda}
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() => props.onOpenHuchaModal(null)}
                className="grid min-h-36 min-w-[44vw] snap-start place-items-center content-center gap-2 rounded-[1.25rem] border border-dashed border-line-strong text-xs font-bold text-ink-soft transition-colors duration-150 hover:border-brand hover:bg-brand-tint hover:text-brand-ink sm:hidden"
              >
                <span className="grid h-9 w-9 place-items-center rounded-full bg-surface-2">
                  <Plus size={16} />
                </span>
                Nueva cartera
              </button>
            </>
          ) : walletsStatus === "error" ? (
            <div role="alert" className="dashboard-empty w-full py-6 sm:col-span-2 lg:col-span-3 xl:col-span-full">
              <p>No se pudieron cargar tus carteras.</p>
              {props.onRetryResources && (
                <button
                  type="button"
                  onClick={() => void props.onRetryResources?.(["wallets"])}
                  className="dashboard-secondary-button mt-2"
                >
                  Reintentar
                </button>
              )}
            </div>
          ) : walletsStatus === "loading" ? (
            <div role="status" className="dashboard-empty w-full py-6 sm:col-span-2 lg:col-span-3 xl:col-span-full">
              <p>Cargando carteras…</p>
            </div>
          ) : (
            <div className="dashboard-empty w-full py-6 sm:col-span-2 lg:col-span-3 xl:col-span-full">
              <EmptyIllustration />
              <p>No tienes carteras activas</p>
              <button
                type="button"
                onClick={() => props.onOpenHuchaModal(null)}
                className="dashboard-secondary-button mt-2"
              >
                <Plus size={15} /> Crear la primera
              </button>
            </div>
          )}
        </div>
        {/* On a phone the wallets are a swipeable carousel: the dots say so and show where you are. */}
        {wallets.length > 1 && (
          <div className="mt-2 flex justify-center gap-1.5 sm:hidden" aria-hidden="true">
            {wallets.map((h, i) => (
              <button
                key={h.id}
                type="button"
                tabIndex={-1}
                onClick={() => scrollToWallet(i)}
                className={`h-1.5 rounded-full transition-all duration-200 ${i === activeWallet ? "w-4 bg-brand" : "w-1.5 bg-line-strong"}`}
              />
            ))}
          </div>
        )}
      </section>

      {isPhone ? (
        <>
          <div className="rise" style={step(3)}>
            {upcomingCard}
          </div>

          <div className="rise" style={step(4)}>
            <ActivityList {...activityProps} initialVisible={5} />
          </div>

          <div className="rise" style={step(5)}>
            <MoreAnalysis
              items={[
                {
                  id: "evolucion",
                  title: "Evolución de finanzas",
                  short: "Evolución",
                  icon: LineChart,
                  content: (
                    <AnalyticsSection
                      chartData={periodChartData}
                      huchas={props.huchas}
                      suscripciones={props.suscripciones}
                      allMovimientos={filtered}
                      periodStatus={periodStatus}
                      periodErrorMessage={periodErrorMessage}
                      onRetry={onRetryPeriod}
                    />
                  ),
                },
                {
                  id: "categorias",
                  title: "Gasto por categorías",
                  short: "Categorías",
                  icon: PieChart,
                  content: <CategoryBreakdown allMovimientos={filtered} periodLabel={periodLabel} periodStatus={periodStatus} periodErrorMessage={periodErrorMessage} onRetry={onRetryPeriod} />,
                },
                {
                  id: "flujo",
                  title: "A dónde va tu dinero",
                  short: "A dónde va",
                  icon: Waypoints,
                  content: <MoneyFlowCard allMovimientos={filtered} periodLabel={periodLabel} periodStatus={periodStatus} periodErrorMessage={periodErrorMessage} onRetry={onRetryPeriod} />,
                },
                {
                  id: "proyeccion",
                  title: "Proyección de saldo",
                  short: "Proyección",
                  icon: TrendingUp,
                  content: (
                    <PredictiveChart
                      huchas={props.huchas}
                      suscripciones={props.suscripciones}
                      allMovimientos={props.chartMovements}
                    />
                  ),
                },
                {
                  id: "ipc",
                  title: "Tu IPC personal",
                  short: "Tu IPC",
                  icon: Percent,
                  content: <PersonalInflationCard movimientos={props.chartMovements} />,
                },
                {
                  id: "renta",
                  title: "Renta",
                  short: "Renta",
                  icon: FileText,
                  content: rentaCard,
                },
                {
                  id: "pequenas",
                  title: "Compras pequeñas",
                  short: "Compras",
                  icon: Coins,
                  content: <SmallPurchasesCard movimientos={filtered} periodLabel={periodLabel} totalGastos={gastos} />,
                },
                {
                  id: "domino",
                  title: "Dominó",
                  short: "Dominó",
                  icon: Dices,
                  content: <DominoCard movimientos={props.chartMovements} />,
                },
                {
                  id: "resumen",
                  title: inicioPeriodo === 1 ? "Resumen del mes" : "Resumen del periodo",
                  short: "Resumen",
                  icon: BarChart3,
                  content: <MonthlySummary movimientos={props.chartMovements} />,
                },
                {
                  id: "bancos",
                  title: "Tus bancos",
                  short: "Bancos",
                  icon: Landmark,
                  content: (
                    <BanksCard movimientos={props.chartMovements} walletsTotal={Math.round((walletsTotal - cashTotal) * 100) / 100} cashExcluded={cashTotal > 0} huchas={props.huchas} onReconcile={props.onReconcile} />
                  ),
                },
              ]}
            />
          </div>
        </>
      ) : (
        <>
        {/* Each row fills the full width and its shorter column stretches its last card, so no row ends in a gap. */}
        <div
          className="rise grid grid-cols-1 gap-4 lg:grid-cols-3"
          style={step(3)}
        >
          <div className={`${column} lg:col-span-2`}>
            <AnalyticsSection
              chartData={periodChartData}
              huchas={props.huchas}
              suscripciones={props.suscripciones}
              allMovimientos={filtered}
              periodStatus={periodStatus}
              periodErrorMessage={periodErrorMessage}
              onRetry={onRetryPeriod}
            />
            <CategoryBreakdown
              allMovimientos={filtered}
              periodLabel={periodLabel}
              periodStatus={periodStatus}
              periodErrorMessage={periodErrorMessage}
              onRetry={onRetryPeriod}
            />
          </div>
          {/* On a phone, what you check most often comes before the charts. */}
          <div className={`${column} order-first lg:order-none`}>
            <BanksCard movimientos={props.chartMovements} walletsTotal={Math.round((walletsTotal - cashTotal) * 100) / 100} cashExcluded={cashTotal > 0} huchas={props.huchas} onReconcile={props.onReconcile} />
            {upcomingCard}
            <MonthlySummary movimientos={props.chartMovements} />
          </div>
        </div>

        <div className="rise" style={step(4)}>
          <MoneyFlowCard allMovimientos={filtered} periodLabel={periodLabel} periodStatus={periodStatus} periodErrorMessage={periodErrorMessage} onRetry={onRetryPeriod} />
        </div>

        <div className="rise empty:hidden" style={step(4)}>
          {rentaCard}
        </div>

        {/* Sin sitios que comparar la tarjeta no pinta nada y el hueco desaparece. */}
        <div className="rise empty:hidden" style={step(4)}>
          <PersonalInflationCard movimientos={props.chartMovements} />
        </div>

        <div className="rise grid grid-cols-1 gap-4 lg:grid-cols-3" style={step(5)}>
          {/* Takes the whole row when there are no small purchases to show beside it. */}
          <div className="min-w-0 lg:col-span-2 lg:only:col-span-3 [&>*]:h-full">
            <PredictiveChart
              huchas={props.huchas}
              suscripciones={props.suscripciones}
              allMovimientos={props.chartMovements}
            />
          </div>
          <SmallPurchasesCard
            movimientos={filtered}
            periodLabel={periodLabel}
            totalGastos={gastos}
          />
        </div>

        {/* Sin cadenas la tarjeta no pinta nada y el hueco desaparece. */}
        <div className="rise empty:hidden" style={step(6)}>
          <DominoCard movimientos={props.chartMovements} />
        </div>

        <div className="rise" style={step(7)}>
          <ActivityList {...activityProps} />
        </div>
        </>
      )}

    </div>
  );
};
