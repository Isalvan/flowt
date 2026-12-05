import { fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type { Movimiento } from "../../types";
import { DashboardView } from "./DashboardView";
import { useFinanceData } from "../../hooks/useFinanceData";
import { PreferencesProvider } from "../../context/PreferencesContext";
import { walletAccent } from "../../utils/walletAccent";
import { buildDemoData } from "../../utils/demoData";
import { pretendPhone } from "../../test/phoneMedia";

const privacy = vi.hoisted(() => ({ isLocked: false }));
beforeEach(() => { privacy.isLocked = false; });
vi.mock("../../context/PrivacyContext", () => ({
  usePrivacy: () => ({
    isLocked: privacy.isLocked,
    formatCurrency: (value: number) => String(value),
  }),
}));
vi.mock("./ActivityList", () => ({ ActivityList: () => <div>Actividad</div> }));
vi.mock("./HuchaCard", () => ({ HuchaCard: () => <div>Hucha</div> }));
vi.mock("./MonthlySummary", () => ({
  MonthlySummary: () => <div>Resumen</div>,
}));
vi.mock("./ServiceIcon", () => ({ ServiceIcon: () => <div>Servicio</div> }));
vi.mock("./BanksCard", () => ({
  BanksCard: ({ walletsTotal, cashExcluded }: { walletsTotal: number; cashExcluded?: boolean }) => (
    <div data-testid="banks" data-total={walletsTotal} data-cash-excluded={String(!!cashExcluded)} />
  ),
}));
vi.mock("../common/EmptyIllustration", () => ({
  EmptyIllustration: () => <div />,
}));
vi.mock("./MoreActionsMenu", () => ({
  MoreActionsMenu: () => <button>Más acciones</button>,
}));
vi.mock("./FinancialOverview", () => ({
  FinancialOverview: ({
    balance,
    ingresos,
    gastos,
    periodStatus,
    featured,
  }: {
    balance: number;
    ingresos: number;
    gastos: number;
    periodStatus?: "loading" | "error";
    featured?: { nombre: string; saldo: number; accent: string };
  }) => (
    <div
      data-testid="overview"
      data-balance={balance}
      data-income={periodStatus ? "—" : ingresos}
      data-expense={periodStatus ? "—" : gastos}
      data-featured={featured ? JSON.stringify(featured) : undefined}
    >
      Saldo actual
      {periodStatus && <p role={periodStatus === "error" ? "alert" : "status"}>
        {periodStatus === "error" ? "No se pudieron cargar los movimientos históricos." : "Cargando movimientos…"}
      </p>}
    </div>
  ),
}));
vi.mock("./AnalyticsSection", () => ({
  AnalyticsSection: ({ chartData, periodStatus }: { chartData: unknown; periodStatus?: "loading" | "error" }) => periodStatus ? (
    <div>{periodStatus === "error" ? "No se pudieron cargar los movimientos históricos." : "Cargando movimientos…"}</div>
  ) : (
    <output data-testid="chart-data">{JSON.stringify(chartData)}</output>
  ),
}));

const dateAt = (year: number, month: number, day: number) =>
  new Date(year, month, day);
const movement = (
  id: string,
  tipo: Movimiento["tipo"],
  importe: number,
  date: Date,
): Movimiento => ({
  id,
  tipo,
  importe,
  fecha_operacion: date,
  concepto: id,
});

const renderDashboard = (overrides: Partial<ComponentProps<typeof DashboardView>> = {}, withPreferences = false) => {
  const now = new Date();
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const older = new Date(now.getFullYear() - 1, 5, 1);
  const chartMovements = [
    movement(
      "current-income",
      "ingreso",
      1000,
      dateAt(now.getFullYear(), now.getMonth(), 2),
    ),
    movement(
      "current-expense",
      "gasto",
      100,
      dateAt(now.getFullYear(), now.getMonth(), 3),
    ),
    movement("previous-income", "ingreso", 500, previous),
    movement(
      "previous-expense",
      "gasto",
      50,
      dateAt(previous.getFullYear(), previous.getMonth(), 2),
    ),
    movement("older-income", "ingreso", 200, older),
  ];
  const dashboard = (
    <DashboardView
      movimientos={chartMovements.slice(0, 2)}
      chartMovements={chartMovements}
      huchas={[]}
      suscripciones={[]}
      balance={4321}
      huchaMonthlyBudgets={{}}
      chartData={[]}
      onUpdateConcepto={vi.fn()}
      onConvert={vi.fn()}
      onLink={vi.fn()}
      onUnlink={vi.fn()}
      onChangeHucha={vi.fn()}
      onDeleteMovimiento={vi.fn()}
      onOpenHuchaModal={vi.fn()}
      onDeleteHucha={vi.fn()}
      onOpenTransferModal={vi.fn()}
      onOpenHistoryModal={vi.fn()}
      onOpenManualMovimientoModal={vi.fn()}
      {...overrides}
    />
  );
  const view = render(withPreferences ? <PreferencesProvider forceDemo>{dashboard}</PreferencesProvider> : dashboard);
  return {
    ...view,
    update: (next: Partial<ComponentProps<typeof DashboardView>>) =>
      view.rerender(<DashboardView {...dashboard.props} {...overrides} {...next} />),
  };
};

const choosePeriod = (name: string) => {
  fireEvent.click(
    screen.getByRole("button", { name: /histórico|este mes|mes pasado/i }),
  );
  fireEvent.click(screen.getByRole("option", { name }));
};

describe("Dashboard period selector", () => {
  it.each(['ocio', 'missing', 'archived'])('resolves the featured preference %s using only active wallets', selected => {
    localStorage.setItem('flowt:prefs:demo', JSON.stringify({ cifraDestacada: selected }));
    renderDashboard({ huchas: [
      { id: 'archived', nombre: 'Archivada', activa: false, saldo_acumulado: 999, objetivo: null, tipo_aportacion: 'flat', orden: 0 },
      { id: 'ahorro', nombre: 'Ahorro', saldo_acumulado: 456, objetivo: null, tipo_aportacion: 'flat', orden: 1 },
      { id: 'ocio', nombre: 'Ocio', activa: true, saldo_acumulado: 123, objetivo: null, tipo_aportacion: 'flat', orden: 2 },
    ] }, true);
    const overview = screen.getByTestId('overview');
    if (selected === 'ocio') expect(JSON.parse(overview.getAttribute('data-featured')!)).toEqual({ nombre: 'Ocio', saldo: 123, accent: walletAccent(1).fill });
    else {
      expect(overview).not.toHaveAttribute('data-featured');
      expect(overview).toHaveAttribute('data-balance', '4321');
    }
    expect(JSON.parse(localStorage.getItem('flowt:prefs:demo')!).cifraDestacada).toBe(selected);
    localStorage.clear();
  });
  it("leaves the cash wallet out of what it compares with the banks", () => {
    renderDashboard({ huchas: [
      { id: 'dia', nombre: 'Día a día', saldo_acumulado: 70.1, objetivo: null, tipo_aportacion: 'resto', orden: 0 },
      { id: 'efectivo', nombre: 'Efectivo', es_metalico: true, saldo_acumulado: 30.2, objetivo: null, tipo_aportacion: 'flat', orden: 1 },
    ] });
    expect(screen.getByTestId('banks')).toHaveAttribute('data-total', '70.1');
    expect(screen.getByTestId('banks')).toHaveAttribute('data-cash-excluded', 'true');
  });
  it("renders complete historical figures from the generated demo", async () => {
    localStorage.clear();
    const expected = buildDemoData(new Date());
    const { result } = renderHook(() => useFinanceData(true));
    renderDashboard({
      balance: result.current.balance,
      huchas: result.current.huchas,
      chartMovements: result.current.chartMovements,
      chartMovementsLoading: result.current.chartMovementsLoading,
      olderMovements: result.current.olderMovements,
      olderMovementsLoaded: result.current.olderMovementsLoaded,
      loadOlderMovements: result.current.loadOlderMovements,
    });
    expect(screen.getByTestId("overview")).toHaveAttribute("data-income", String(expected.stats.total_ingresos));
    const walletCents = result.current.huchas.reduce((sum, h) => sum + Math.round(h.saldo_acumulado * 100), 0);
    expect(Number(screen.getByTestId("overview").getAttribute("data-balance"))).toBe(result.current.balance);
    expect(Math.round(result.current.balance * 100)).toBe(walletCents);
    expect(Number(screen.getByTestId("overview").getAttribute("data-expense"))).toBeCloseTo(expected.stats.total_gastos, 2);
    expect((await screen.findByTestId("chart-data")).textContent).toContain("2150");
  });

  it("requests older movements for histórico and hides partial figures until they arrive", async () => {
    const loadOlderMovements = vi.fn().mockResolvedValue(undefined);
    const view = renderDashboard({ loadOlderMovements, olderMovementsLoading: true, olderMovementsLoaded: false });
    expect(loadOlderMovements).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("Cargando movimientos");
    expect(screen.getByTestId("overview")).toHaveAttribute("data-balance", "4321");
    expect(screen.getByTestId("overview")).toHaveAttribute("data-income", "—");
    expect(screen.getByTestId("overview")).toHaveAttribute("data-expense", "—");
    expect(screen.queryByTestId("chart-data")).not.toBeInTheDocument();

    choosePeriod("Este mes");
    expect(screen.getByTestId("overview")).toHaveAttribute("data-income", "1000");
    choosePeriod("Histórico");
    expect(loadOlderMovements).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("overview")).toHaveAttribute("data-income", "—");

    view.update({
      olderMovements: [movement("old", "ingreso", 300, new Date(2020, 0, 1))],
      loadOlderMovements,
      olderMovementsLoading: false,
      olderMovementsLoaded: true,
    });
    expect(screen.queryByText(/Cargando movimientos/)).not.toBeInTheDocument();
    expect(screen.getByTestId("overview")).toHaveAttribute("data-income", "2000");
    expect((await screen.findByTestId("chart-data")).textContent).toContain("300");
  });

  it("shows a historical error without partial totals or charts", () => {
    renderDashboard({ loadOlderMovements: vi.fn().mockResolvedValue(undefined), olderMovementsError: true });
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron cargar los movimientos históricos.");
    expect(screen.getByTestId("overview")).toHaveAttribute("data-balance", "4321");
    expect(screen.getByTestId("overview")).toHaveAttribute("data-income", "—");
    expect(screen.getByTestId("overview")).toHaveAttribute("data-expense", "—");
    expect(screen.queryByTestId("chart-data")).not.toBeInTheDocument();
  });

  it("never reports loading while locked, even without an unlock action", () => {
    privacy.isLocked = true;
    const loadOlderMovements = vi.fn().mockResolvedValue(undefined);
    renderDashboard({ chartMovementsLoading: true, olderMovementsLoading: true, loadOlderMovements });
    expect(screen.queryByText(/Cargando movimientos/)).not.toBeInTheDocument();
    expect(screen.queryByRole("status", { name: /Cargando/ })).not.toBeInTheDocument();
    expect(loadOlderMovements).not.toHaveBeenCalled();
  });

  it("retries after returning to histórico and shows the successful totals without a retry loop", async () => {
    const loadOlderMovements = vi.fn().mockResolvedValue(undefined);
    const view = renderDashboard({ loadOlderMovements, olderMovementsLoading: true });
    expect(loadOlderMovements).toHaveBeenCalledTimes(1);
    view.update({ olderMovementsLoading: false, olderMovementsError: true });
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron cargar");
    expect(loadOlderMovements).toHaveBeenCalledTimes(1);
    choosePeriod("Este mes");
    choosePeriod("Histórico");
    expect(loadOlderMovements).toHaveBeenCalledTimes(2);
    view.update({ olderMovementsLoading: true, olderMovementsError: false });
    expect(screen.getByTestId("overview")).toHaveAttribute("data-income", "—");
    view.update({
      olderMovementsLoading: false,
      olderMovementsError: false,
      olderMovementsLoaded: true,
      olderMovements: [movement("old", "ingreso", 300, new Date(2020, 0, 1))],
    });
    expect(screen.getByTestId("overview")).toHaveAttribute("data-income", "2000");
    expect((await screen.findByTestId("chart-data")).textContent).toContain("300");
    expect(loadOlderMovements).toHaveBeenCalledTimes(2);
  });

  it("does not auto-retry older movements when already in error and retries only on user action", () => {
    const loadOlderMovements = vi.fn().mockResolvedValue(undefined);
    renderDashboard({ loadOlderMovements, olderMovementsError: true });
    expect(loadOlderMovements).not.toHaveBeenCalled();
    choosePeriod("Este mes");
    choosePeriod("Histórico");
    expect(loadOlderMovements).toHaveBeenCalledTimes(1);
  });

  it("shows error notices with retry actions for failed wallets and subscriptions instead of empty states", () => {
    const onRetryResources = vi.fn().mockResolvedValue(undefined);
    renderDashboard({
      huchas: [],
      suscripciones: [],
      resourceStates: {
        wallets: "error",
        categories: "ready",
        recent: "ready",
        summary: "error",
        chart: "error",
        subscriptions: "error",
        mail: "ready",
      },
      onRetryResources,
    });

    expect(screen.queryByText("No tienes carteras activas")).not.toBeInTheDocument();
    expect(screen.queryByText("No hay cargos próximos")).not.toBeInTheDocument();
    const walletsError = screen.getByText("No se pudieron cargar tus carteras.").parentElement!;
    const subsError = screen.getByText("No se pudieron cargar las suscripciones.").parentElement!;
    const chartError = screen.getAllByText("No se pudieron cargar los movimientos.")[0].parentElement!;

    fireEvent.click(within(walletsError).getByRole("button", { name: "Reintentar" }));
    fireEvent.click(within(subsError).getByRole("button", { name: "Reintentar" }));
    fireEvent.click(within(chartError).getByRole("button", { name: "Reintentar" }));
    expect(onRetryResources).toHaveBeenCalledWith(["wallets"]);
    expect(onRetryResources).toHaveBeenCalledWith(["subscriptions"]);
    expect(onRetryResources).toHaveBeenCalledWith(["chart"]);
  });

  it("starts with historical figures and chart data", async () => {
    renderDashboard();
    expect(screen.getByTestId("overview")).toHaveAttribute(
      "data-income",
      "1700",
    );
    expect(screen.getByTestId("overview")).toHaveAttribute(
      "data-expense",
      "150",
    );
    expect((await screen.findByTestId("chart-data")).textContent).toContain("200");
  });

  it("filters this month and preserves the current balance", async () => {
    renderDashboard();
    choosePeriod("Este mes");
    expect(screen.getByTestId("overview")).toHaveAttribute(
      "data-income",
      "1000",
    );
    expect(screen.getByTestId("overview")).toHaveAttribute(
      "data-expense",
      "100",
    );
    expect(screen.getByTestId("overview")).toHaveAttribute(
      "data-balance",
      "4321",
    );
    expect(screen.getByText("Saldo actual")).toBeInTheDocument();
    expect((await screen.findByTestId("chart-data")).textContent).not.toContain("500");
  });

  it("filters last month figures and chart data", async () => {
    renderDashboard();
    choosePeriod("Mes pasado");
    expect(screen.getByTestId("overview")).toHaveAttribute(
      "data-income",
      "500",
    );
    expect(screen.getByTestId("overview")).toHaveAttribute(
      "data-expense",
      "50",
    );
    expect((await screen.findByTestId("chart-data")).textContent).toContain("500");
    expect((await screen.findByTestId("chart-data")).textContent).not.toContain("1000");
  });
});

describe("DashboardView on a phone", () => {
  beforeEach(() => { pretendPhone(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("keeps the summary, wallets and activity on top and folds the analysis cards", async () => {
    renderDashboard();
    expect(screen.getByTestId("overview")).toBeInTheDocument();
    expect(screen.getByText("Mis carteras")).toBeInTheDocument();
    expect(screen.getByText("Próximos cargos")).toBeInTheDocument();
    expect(screen.getByText("Actividad")).toBeInTheDocument();
    const more = screen.getByRole("region", { name: "Más análisis" });
    expect(screen.queryByTestId("banks")).not.toBeInTheDocument();
    expect(screen.queryByTestId("chart-data")).not.toBeInTheDocument();
    expect(screen.queryByText("Resumen", { selector: "div" })).not.toBeInTheDocument();

    const banks = within(more).getByRole("button", { name: /Tus bancos/ });
    expect(banks).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(banks);
    expect(banks).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("banks")).toBeInTheDocument();

    // One card open at a time: opening another closes the first.
    const evolucion = within(more).getByRole("button", { name: /Evolución de finanzas/ });
    fireEvent.click(evolucion);
    expect(await screen.findByTestId("chart-data")).toBeInTheDocument();
    expect(screen.queryByTestId("banks")).not.toBeInTheDocument();
    expect(banks).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(evolucion);
    expect(screen.queryByTestId("chart-data")).not.toBeInTheDocument();
  });

  it("shows short names on the tiles and opens a card under its own row", () => {
    renderDashboard();
    const more = screen.getByRole("region", { name: "Más análisis" });
    const tiles = within(more).getAllByRole("button");
    expect(tiles.map((t) => t.textContent)).toEqual([
      "Evolución", "Categorías", "A dónde va", "Proyección", "Tu IPC", "Renta", "Compras", "Dominó", "Resumen", "Bancos",
    ]);
    // Second tile of the first row: its card follows the third tile, before the second row.
    fireEvent.click(tiles[1]);
    const body = document.getElementById(tiles[1].getAttribute("aria-controls")!);
    expect(body).not.toBeNull();
    expect(tiles[2].nextElementSibling).toBe(body);
  });

  it("brings the tapped tile to the top so its card opens below it in view", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      renderDashboard();
      const tiles = within(screen.getByRole("region", { name: "Más análisis" })).getAllByRole("button");
      fireEvent.click(tiles[0]);
      fireEvent.click(tiles[8]);
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
      expect(scrollIntoView.mock.contexts[1]).toBe(tiles[8]);
      expect(scrollIntoView).toHaveBeenLastCalledWith(expect.objectContaining({ block: "start" }));
      // Closing a card leaves the page where it is.
      fireEvent.click(tiles[8]);
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("lists every analysis card so nothing is lost", () => {
    renderDashboard();
    const titles = within(screen.getByRole("region", { name: "Más análisis" }))
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    for (const title of ["Evolución de finanzas", "Gasto por categorías", "A dónde va tu dinero", "Proyección de saldo",
      "Tu IPC personal", "Compras pequeñas", "Dominó", "Resumen del mes", "Tus bancos"]) {
      expect(titles.some((t) => t?.includes(title))).toBe(true);
    }
  });
});
