import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { FinancePage } from "./FinancePage";
import {
  breakEvenText,
  shortMonth,
  withVat,
  withheld,
  toSupplier,
  type FinanceSummary,
} from "./finance";

vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({ user: { id: "u1", role: "SUPER_ADMIN" } }),
}));

const TOTALS: FinanceSummary["totals"] = {
  income: "2000.00",
  incomeGross: "2420.00",
  partsGross: "605.00",
  expensesGross: "700.00",
  parts: "500.00",
  expenses: "590.00",
  cash: "0.00",
  profit: "910.00",
  vat: "250.00",
  irpf: "182.00",
  repairs: 30,
  pending: "484.00",
  marginPerRepair: "50.00",
  breakEvenRepairs: 10,
};

describe("finance helpers", () => {
  it("adds the VAT to a cost and names months", () => {
    expect(withVat({ amount: "400.00", vatPct: 21 })).toBe(484);
    expect(withVat({ amount: "90.00", vatPct: 0 })).toBe(90);
    expect(shortMonth("2026-11")).toBe("nov 2026");
  });

  it("splits a cost with IRPF withholding into supplier and Hacienda", () => {
    const rent = { amount: "400.00", vatPct: 21, irpfPct: 19 };
    expect(withheld(rent)).toBe(76);
    expect(toSupplier(rent)).toBe(408);
    const invoice = { amount: "392.16", vatPct: 21, irpfPct: 19 };
    expect(withheld(invoice)).toBe(74.51);
    expect(toSupplier(invoice)).toBe(400);
    // Without the field (old costs) nothing changes.
    expect(toSupplier({ amount: "400.00", vatPct: 21 })).toBe(484);
  });

  it("says how many repairs cover the fixed costs", () => {
    expect(breakEvenText(TOTALS)).toBe(
      "Con lo que deja de media cada reparación (50,00 € tras las piezas), cubres los gastos fijos con 10 reparaciones al mes.",
    );
    expect(breakEvenText({ ...TOTALS, breakEvenRepairs: null })).toMatch(
      /Aún no hay reparaciones/,
    );
  });
});

describe("FinancePage", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the period's result and marks a cost as paid", async () => {
    const rent = {
      id: "e1",
      concept: "Alquiler",
      category: "rent",
      date: "2026-12-01",
      month: "2026-12",
      amount: "400.00",
      vatPct: 21,
      status: "pending",
      paidOn: null,
      recurringId: "r1",
      note: null,
    };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH")
        return new Response(JSON.stringify({ ...rent, status: "paid" }));
      if (url.includes("/summary"))
        return new Response(
          JSON.stringify({
            from: "2026-01",
            to: "2026-12",
            months: [],
            totals: TOTALS,
          }),
        );
      if (url.includes("/expenses"))
        return new Response(JSON.stringify([rent]));
      return new Response("[]");
    });
    render(<FinancePage />);
    await act(async () => {});
    const tiles = screen.getByRole("region", { name: "Resultado del periodo" });
    expect(within(tiles).getByText("Beneficio")).toBeTruthy();
    expect(tiles.textContent).toContain("910,00");
    // Net and VAT-inclusive figures together.
    expect(tiles.textContent).toContain("2.420,00");
    expect(tiles.textContent).toContain("605,00");
    expect(tiles.textContent).toContain("700,00");
    expect(
      screen.getByText(/cubres los gastos fijos con 10 reparaciones/),
    ).toBeTruthy();
    expect(screen.getByRole("list").textContent).toContain("484,00");
    // Nothing in Dinero counts: no tile nor column for it.
    expect(within(tiles).queryByText("Dinero marcado")).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Pendiente" }));
    });
    const patch = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === "PATCH",
    );
    expect(String(patch?.[0])).toMatch(/\/finance\/expenses\/e1$/);
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toEqual({
      status: "paid",
    });
  });

  it("names a negative VAT «a compensar» and paints a loss red", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/summary"))
        return new Response(
          JSON.stringify({
            from: "2026-11",
            to: "2026-11",
            months: [],
            totals: { ...TOTALS, profit: "-40.00", vat: "-98.79" },
          }),
        );
      return new Response("[]");
    });
    render(<FinancePage />);
    await act(async () => {});
    const tiles = screen.getByRole("region", { name: "Resultado del periodo" });
    expect(within(tiles).queryByText("IVA a apartar")).toBeNull();
    const vat = within(tiles).getByText("IVA a compensar").parentElement!;
    expect(vat.textContent).toContain("98,79");
    expect(vat.textContent).not.toContain("−");
    expect(vat.getAttribute("data-tone")).toBe("reserve");
    const profit = within(tiles).getByText("Beneficio").parentElement!;
    expect(profit.getAttribute("data-tone")).toBe("loss");
    expect(profit.textContent).toContain("−40,00");
  });

  it("shows the B2B stores and the rates where the store would lose", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/summary"))
        return new Response(
          JSON.stringify({
            from: "2026-11",
            to: "2026-11",
            months: [],
            totals: TOTALS,
          }),
        );
      if (url.includes("/b2b"))
        return new Response(
          JSON.stringify({
            from: "2026-11",
            to: "2026-11",
            stores: [
              {
                storeId: "s1",
                store: "Medina",
                orders: 3,
                charged: "300.00",
                kemova: "196.02",
                kemovaNet: "162.00",
                storeShare: "103.98",
                below: 1,
                fallback: 0,
              },
            ],
            underpriced: [
              {
                id: "r1",
                name: "Pantalla",
                model: "Apple iPhone 11",
                price: "60.00",
                b2bGross: "66.55",
                storeLoss: "6.55",
              },
            ],
            coverage: { available: 10, withB2b: 4 },
          }),
        );
      return new Response("[]");
    });
    render(<FinancePage />);
    await act(async () => {});
    const stores = screen.getByRole("list", {
      name: "Tiendas B2B del periodo",
    });
    expect(stores.textContent).toContain("Medina");
    expect(stores.textContent).toContain("1 por debajo del B2B");
    expect(stores.textContent).toContain("103,98");
    const loss = screen.getByRole("list", {
      name: "Tarifas con margen negativo para la tienda",
    });
    expect(loss.textContent).toContain("Apple iPhone 11 · Pantalla");
    expect(loss.textContent).toContain("6,55");
    expect(screen.getByText(/precio B2B en 4 de 10 tarifas/)).toBeTruthy();
  });

  it("shows the Dinero entries and exits that count in Finanzas", async () => {
    const month = {
      month: "2026-12",
      directIncome: "0.00",
      partnerIncome: "0.00",
      income: "0.00",
      parts: "0.00",
      expenses: "0.00",
      fixedExpenses: "0.00",
      cash: "45.00",
      profit: "45.00",
      vat: "0.00",
      irpf: "9.00",
      repairs: 0,
      pending: "0.00",
    };
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("/summary")
        ? new Response(
            JSON.stringify({
              from: "2026-12",
              to: "2026-12",
              months: [month],
              totals: { ...TOTALS, cash: "45.00" },
            }),
          )
        : new Response("[]"),
    );
    render(<FinancePage />);
    await act(async () => {});
    const tiles = screen.getByRole("region", { name: "Resultado del periodo" });
    expect(within(tiles).getByText("Dinero marcado")).toBeTruthy();
    const table = screen.getByRole("table", { name: "Resultado por mes" });
    expect(
      within(table).getByRole("columnheader", { name: "Dinero" }),
    ).toBeTruthy();
    expect(table.textContent).toContain("45,00");
  });

  it("shows what each partner store kept, already out of the income", async () => {
    const month = {
      month: "2026-12",
      directIncome: "0.00",
      partnerIncome: "160.00",
      commissions: "40.00",
      income: "132.23",
      parts: "0.00",
      expenses: "0.00",
      fixedExpenses: "0.00",
      cash: "0.00",
      profit: "132.23",
      vat: "27.77",
      irpf: "26.45",
      repairs: 2,
      pending: "0.00",
    };
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("/summary")
        ? new Response(
            JSON.stringify({
              from: "2026-12",
              to: "2026-12",
              months: [month],
              totals: {
                ...TOTALS,
                commissions: "40.00",
                commissionsByStore: [
                  {
                    storeId: "s1",
                    store: "Villarcayo Móvil",
                    amount: "40.00",
                    orders: 2,
                  },
                ],
              },
            }),
          )
        : new Response("[]"),
    );
    render(<FinancePage />);
    await act(async () => {});
    const tiles = screen.getByRole("region", { name: "Resultado del periodo" });
    expect(within(tiles).getByText("Comisiones a tiendas")).toBeTruthy();
    expect(
      within(tiles).getByText(/Ya está descontado de Ingresos/),
    ).toBeTruthy();
    const stores = screen.getByRole("list", {
      name: "Comisiones de cada tienda aliada",
    });
    expect(stores.textContent).toMatch(/Villarcayo Móvil2 órdenes40,00\s€/);
    const table = screen.getByRole("table", { name: "Resultado por mes" });
    expect(
      within(table).getByRole("columnheader", { name: "Comisiones" }),
    ).toBeTruthy();
  });

  it("groups the months without activity and closes with the total", async () => {
    const empty = {
      directIncome: "0.00",
      partnerIncome: "0.00",
      income: "0.00",
      parts: "0.00",
      expenses: "0.00",
      fixedExpenses: "0.00",
      cash: "0.00",
      profit: "0.00",
      vat: "0.00",
      irpf: "0.00",
      repairs: 0,
      pending: "0.00",
    };
    const months = [
      { ...empty, month: "2026-01" },
      { ...empty, month: "2026-02" },
      { ...empty, month: "2026-03" },
      {
        ...empty,
        month: "2026-04",
        income: "2000.00",
        parts: "500.00",
        profit: "1500.00",
        repairs: 30,
      },
      { ...empty, month: "2026-05", expenses: "590.00", profit: "-590.00" },
    ];
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("/summary")
        ? new Response(
            JSON.stringify({
              from: "2026-01",
              to: "2026-05",
              months,
              totals: TOTALS,
            }),
          )
        : new Response("[]"),
    );
    render(<FinancePage />);
    await act(async () => {});
    const table = screen.getByRole("table", { name: "Resultado por mes" });
    const rows = within(table).getAllByRole("row");
    // Header, «ene–mar», abr, may and the total.
    expect(rows).toHaveLength(5);
    expect(rows[1].textContent).toBe("ene–mar 2026 · sin actividad");
    // A cost stays black; a loss is the only red figure, with the typographic minus.
    const [cost, loss] = within(rows[3]).getAllByText(/590,00/);
    expect(cost.className).not.toMatch(/loss/);
    expect(loss.textContent?.replace(/\s/g, " ")).toBe("−590,00 €");
    expect(loss.className).toMatch(/loss/);
    expect(
      within(rows[4]).getByRole("rowheader", { name: "Total" }),
    ).toBeTruthy();
    expect(rows[4].textContent).toContain("2.000,00");
  });

  it("changes a cost already created: its amount and its date (Daniel, 2026-12-18)", async () => {
    const rent = {
      id: "e1",
      concept: "Alquiler",
      category: "rent",
      date: "2026-12-01",
      month: "2026-12",
      amount: "400.00",
      vatPct: 21,
      status: "pending",
      paidOn: null,
      recurringId: "r1",
      note: null,
    };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return new Response("{}");
      if (url.includes("/summary"))
        return new Response(
          JSON.stringify({
            from: "2026-01",
            to: "2026-12",
            months: [],
            totals: TOTALS,
          }),
        );
      if (url.includes("/expenses"))
        return new Response(JSON.stringify([rent]));
      return new Response("[]");
    });
    render(<FinancePage />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Cambiar Alquiler" }));
    const form = screen.getByRole("form", { name: "Cambiar el gasto" });
    expect(
      (
        within(form).getByRole("textbox", {
          name: "Concepto",
        }) as HTMLInputElement
      ).value,
    ).toBe("Alquiler");
    fireEvent.change(
      within(form).getByRole("textbox", { name: /^Importe sin IVA/ }),
      {
        target: { value: "420" },
      },
    );
    fireEvent.change(within(form).getByLabelText("Fecha"), {
      target: { value: "2026-12-05" },
    });
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    });
    const patch = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === "PATCH",
    );
    expect(String(patch?.[0])).toMatch(/\/finance\/expenses\/e1$/);
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toMatchObject({
      amount: 420,
      date: "2026-12-05",
      concept: "Alquiler",
    });
  });

  it("changes a fixed cost, which stays out of the months already noted", async () => {
    const fixed = {
      id: "r1",
      concept: "Gestoría",
      category: "advisor",
      amount: "50.00",
      vatPct: 21,
      dayOfMonth: 1,
      startMonth: "2026-11",
      endMonth: null,
    };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return new Response("{}");
      if (url.includes("/summary"))
        return new Response(
          JSON.stringify({
            from: "2026-01",
            to: "2026-12",
            months: [],
            totals: TOTALS,
          }),
        );
      if (url.includes("/recurring"))
        return new Response(JSON.stringify([fixed]));
      return new Response("[]");
    });
    render(<FinancePage />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Cambiar Gestoría" }));
    const form = screen.getByRole("form", { name: "Cambiar el gasto fijo" });
    fireEvent.change(
      within(form).getByRole("textbox", { name: /^Importe sin IVA/ }),
      {
        target: { value: "60" },
      },
    );
    fireEvent.change(
      within(form).getByRole("textbox", { name: "Día del mes" }),
      { target: { value: "5" } },
    );
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    });
    const patch = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === "PATCH",
    );
    expect(String(patch?.[0])).toMatch(/\/finance\/recurring\/r1$/);
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toMatchObject({
      concept: "Gestoría",
      amount: 60,
      dayOfMonth: 5,
      startMonth: "2026-11",
    });
  });

  it("adds a recurring cost", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response("{}", { status: 201 });
      if (url.includes("/summary"))
        return new Response(
          JSON.stringify({
            from: "2026-01",
            to: "2026-12",
            months: [],
            totals: TOTALS,
          }),
        );
      return new Response("[]");
    });
    render(<FinancePage />);
    await act(async () => {});
    fireEvent.click(
      screen.getByRole("button", { name: "Añadir un gasto fijo" }),
    );
    const form = screen.getByRole("form", { name: "Nuevo gasto fijo" });
    fireEvent.change(within(form).getByRole("textbox", { name: "Concepto" }), {
      target: { value: "Gestoría" },
    });
    fireEvent.change(
      within(form).getByRole("combobox", { name: "Categoría" }),
      { target: { value: "advisor" } },
    );
    fireEvent.change(
      within(form).getByRole("textbox", { name: /^Importe sin IVA/ }),
      { target: { value: "50" } },
    );
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    });
    const post = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === "POST",
    );
    expect(String(post?.[0])).toMatch(/\/finance\/recurring$/);
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toMatchObject({
      concept: "Gestoría",
      category: "advisor",
      amount: 50,
      vatPct: 21,
      dayOfMonth: 1,
    });
  });
});
