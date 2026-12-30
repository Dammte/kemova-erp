import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { BillingPage } from "./BillingPage";
import {
  monthName,
  periodName,
  shiftWeek,
  weekOf,
  odooCsv,
  previousMonth,
  reportCsv,
  type InvoiceReport,
} from "./billing";

vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({ user: { id: "u1", role: "SUPER_ADMIN" } }),
}));

const line = (
  orderId: string,
  code: string,
  paid: string,
  commission: string,
  excluded: { reason: string } | null = null,
) => ({
  orderId,
  orderCode: code,
  finishedAt: "2026-11-15T11:00:00.000Z",
  device: "Galaxy A54",
  price: paid,
  commissionAmount: commission,
  toKenova: (Number(paid) - Number(commission)).toFixed(2),
  excluded,
});

const REPORT: InvoiceReport = {
  id: "rep1",
  store: { id: "s1", name: "Medina" },
  month: "2026-11",
  status: "review",
  lines: [
    line("o1", "MD-0001", "119.00", "20.00"),
    line("o2", "MD-0002", "30.00", "20.00"),
  ],
  orders: 2,
  collected: "149.00",
  commission: "40.00",
  toKenova: "109.00",
  odooRef: null,
  note: null,
  readyAt: null,
  registeredAt: null,
};

describe("correction lines (Daniel, 2026-12-12)", () => {
  const fix = {
    ...line("adj1", "MD-0001", "-121.00", "0.00"),
    device: null,
    adjustment: { description: "Anula MD-0001 facturada de más", orderId: "o1" },
  };
  const withFix: InvoiceReport = {
    ...REPORT,
    lines: [...REPORT.lines, fix],
    toKenova: "-12.00",
    store: { ...REPORT.store, taxId: "B12345678" },
  };

  it("goes in the Odoo sheet as a signed row and in the foot of the invoice", () => {
    const csv = odooCsv(withFix)!;
    expect(csv).toContain(
      "B12345678,2026-11,MD-0001,2026-11-15,,Corrección: Anula MD-0001 facturada de más,-121.00,0.00",
    );
    expect(reportCsv(withFix)).toContain("Anula MD-0001 facturada de más");
    expect(reportCsv(withFix)).toContain("Total;;;;;-9,92;-2,08;-12,00");
  });
});

describe("billing helpers", () => {
  it("names weeks and moves between them", () => {
    expect(weekOf(new Date(2026, 11, 15))).toBe("2026-W51");
    expect(weekOf(new Date(2026, 0, 1))).toBe("2026-W01");
    expect(weekOf(new Date(2027, 0, 3))).toBe("2026-W53");
    expect(shiftWeek("2026-W51", -1)).toBe("2026-W50");
    expect(shiftWeek("2026-W53", 1)).toBe("2027-W01");
    expect(periodName("2026-W51")).toMatch(/^semana 51 · 14 dic – 20 dic 2026$/);
    expect(periodName("2026-11")).toBe("noviembre de 2026");
  });

  it("names months and goes back one", () => {
    expect(monthName("2026-11")).toBe("noviembre de 2026");
    expect(previousMonth("2026-01")).toBe("2025-12");
    expect(previousMonth("2026-12")).toBe("2026-11");
  });

  it("writes the invoiced orders with base and VAT for Odoo, leaving out the excluded", () => {
    const csv = reportCsv({
      ...REPORT,
      lines: [
        REPORT.lines[0],
        line("o2", "MD-0002", "30.00", "20.00", { reason: "Garantía" }),
      ],
    });
    const rows = csv.replace("﻿", "").trim().split("\r\n");
    expect(rows).toEqual([
      "orden;fecha;equipo;precio;comision;base;iva;total",
      "MD-0001;2026-11-15;Galaxy A54;119,00;20,00;81,82;17,18;99,00",
      "Total;;;;;81,82;17,18;99,00",
    ]);
  });

  it("writes the Odoo importer sheet with the store's NIF, leaving out the excluded", () => {
    const csv = odooCsv({
      ...REPORT,
      store: { id: "s1", name: "Medina", taxId: " B12345678 " },
      lines: [
        REPORT.lines[0],
        line("o2", "MD-0002", "30.00", "20.00", { reason: "Garantía" }),
      ],
    });
    expect(csv?.trim().split("\r\n")).toEqual([
      "tienda_cif,mes,orden,fecha,dispositivo,descripcion,cobrado,comision",
      `B12345678,${REPORT.month},MD-0001,2026-11-15,Galaxy A54,Reparación Galaxy A54,119.00,20.00`,
    ]);
  });

  it("gives no Odoo sheet while the store has no NIF", () => {
    expect(odooCsv(REPORT)).toBeNull();
    expect(
      odooCsv({ ...REPORT, store: { id: "s1", name: "M", taxId: "  " } }),
    ).toBeNull();
  });

  it("quotes Odoo cells that carry a comma", () => {
    const csv = odooCsv({
      ...REPORT,
      store: { id: "s1", name: "Medina", taxId: "B1" },
      lines: [{ ...REPORT.lines[0], device: "iPhone 13, azul" }],
    });
    expect(csv).toContain('"iPhone 13, azul","Reparación iPhone 13, azul"');
  });
});

describe("BillingPage", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("marks a B2B order and offers no commission change on it", async () => {
    const b2bLine = {
      ...line("o9", "MD-0009", "99.00", "33.66"),
      pricingModel: "b2b" as const,
    };
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/history")) return new Response("[]");
      return new Response(
        JSON.stringify([{ ...REPORT, lines: [REPORT.lines[0], b2bLine] }]),
      );
    });
    render(<BillingPage />);
    await act(async () => {});
    const card = screen.getByRole("region", { name: "Facturación de Medina" });
    expect(within(card).getByText("B2B")).toBeTruthy();
    expect(
      within(card).getByRole("button", { name: "Cambiar la comisión de MD-0001" }),
    ).toBeTruthy();
    expect(
      within(card).queryByRole("button", { name: "Cambiar la comisión de MD-0009" }),
    ).toBeNull();
  });

  it("changes the commission of one order from the invoice (Daniel, 2026-12-18)", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/history")) return new Response("[]");
      if (init?.method === "PATCH") return new Response("{}");
      return new Response(JSON.stringify([REPORT]));
    });
    render(<BillingPage />);
    await act(async () => {});
    const card = screen.getByRole("region", { name: "Facturación de Medina" });
    fireEvent.click(within(card).getByRole("button", { name: "Cambiar la comisión de MD-0001" }));
    const form = within(card).getByRole("form", { name: "Comisión de MD-0001" });
    fireEvent.change(within(form).getByLabelText(/Importe por esta orden/), { target: { value: "5" } });
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar comisión" }));
    });
    const patch = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PATCH")!;
    expect(String(patch[0])).toMatch(/\/service-orders\/o1\/commission$/);
    expect(JSON.parse(String((patch[1] as RequestInit).body))).toEqual({ type: "fixed", value: 5 });
  });

  it("leaves an order out with a reason and then marks the month ready", async () => {
    // The server's state: each change is what the next load returns.
    let state: InvoiceReport = REPORT;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/history")) return new Response("[]");
      if (init?.method === "PUT") {
        expect(JSON.parse(String(init.body))).toEqual({
          reason: "Garantía de otra orden",
        });
        state = {
          ...REPORT,
          lines: [
            REPORT.lines[0],
            {
              ...REPORT.lines[1],
              excluded: { reason: "Garantía de otra orden" },
            },
          ],
          orders: 1,
          toKenova: "99.00",
        };
        return new Response(JSON.stringify(state));
      }
      if (init?.method === "POST") {
        state = { ...state, status: "ready" };
        return new Response(JSON.stringify(state));
      }
      return new Response(JSON.stringify([state]));
    });
    render(<BillingPage />);
    await act(async () => {});
    const card = screen.getByRole("region", { name: "Facturación de Medina" });
    expect(
      within(card).getByRole("listitem", { current: "step" }).textContent,
    ).toContain("En revisión");
    fireEvent.click(
      within(card).getByRole("button", {
        name: "Quitar MD-0002 de la factura",
      }),
    );
    // The reason is optional (Daniel, 2026-12-10).
    const confirm = within(card).getByRole("button", {
      name: "Quitar MD-0002",
    });
    expect(confirm.hasAttribute("disabled")).toBe(false);
    expect(confirm.getAttribute("aria-disabled")).not.toBe("true");
    // The device opens its order in a new tab.
    const device = within(card).getByRole("link", {
      name: "Abrir la orden MD-0001 (Galaxy A54)",
    });
    expect(device.getAttribute("href")).toBe("/ordenes/o1");
    expect(device.getAttribute("target")).toBe("_blank");
    fireEvent.click(within(card).getByRole("radio", { name: "Otro" }));
    fireEvent.change(
      within(card).getByRole("textbox", {
        name: "Por qué no se factura MD-0002",
      }),
      { target: { value: "Garantía de otra orden" } },
    );
    await act(async () => {
      fireEvent.click(
        within(card).getByRole("button", { name: "Quitar MD-0002" }),
      );
    });
    const removed = within(card).getByRole("region", {
      name: "Quitadas de esta factura · 1",
    });
    expect(removed.textContent).toContain("Motivo: Garantía de otra orden");
    expect(
      within(removed).getByRole("button", { name: "Volver a incluir" }),
    ).toBeTruthy();
    // The order left out keeps its hypothetical breakdown, and the summary at the bottom
    // adds both up (Daniel, 2026-12-18).
    const leftRow = within(removed).getByRole("row", { name: /MD-0002/ });
    expect(leftRow.textContent).toMatch(/30,00\s€.*20,00\s€.*10,00\s€/);
    const summary = within(card).getByRole("table", { name: "Resumen de la factura" });
    const cellsOf = (label: string) =>
      Array.from(within(summary).getByRole("row", { name: new RegExp(label) }).querySelectorAll("td")).map(
        (c) => c.textContent?.replace(/\s/g, " "),
      );
    expect(cellsOf("^Facturado")).toEqual(["1", "119,00 €", "20,00 €", "99,00 €"]);
    expect(cellsOf("^Quitado")).toEqual(["1", "30,00 €", "20,00 €", "10,00 €"]);
    expect(cellsOf("^Con lo quitado")).toEqual(["2", "149,00 €", "40,00 €", "109,00 €"]);
    // Only MD-0001 is invoiced: 99,00 € with VAT, 81,82 € base.
    const totals = within(card).getByLabelText("Pie de la factura");
    expect(totals.textContent).toContain("81,82");
    expect(totals.textContent).toContain("17,18");
    expect(totals.textContent).toContain("99,00");

    await act(async () => {
      fireEvent.click(
        within(card).getByRole("button", { name: "Cerrar revisión" }),
      );
    });
    const post = fetchMock.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === "POST",
    );
    expect(String(post?.[0])).toMatch(/\/invoice-reports\/rep1\/ready$/);
    expect(
      within(card).getByRole("listitem", { current: "step" }).textContent,
    ).toContain("Listo para Odoo");
    const register = within(card).getByRole("button", {
      name: "Escribe el nº de Odoo",
    });
    expect(register.hasAttribute("disabled")).toBe(true);
    fireEvent.change(
      within(card).getByRole("textbox", { name: "Nº de factura en Odoo" }),
      { target: { value: "FV/2026/00104" } },
    );
    expect(
      within(card).getByRole("button", { name: "Registrar con FV/2026/00104" }),
    ).toBeTruthy();
  });

  it("shows one store at a time, with its history", async () => {
    const other: InvoiceReport = {
      ...REPORT,
      id: "rep2",
      store: { id: "s2", name: "Villarcayo" },
      lines: [],
      orders: 0,
      toKenova: "0.00",
    };
    fetchMock.mockImplementation(
      async (url: string) =>
        new Response(
          url.endsWith("/history")
            ? JSON.stringify([
                {
                  id: "h1",
                  store: { id: "s2", name: "Villarcayo" },
                  month: "2026-10",
                  status: "registered",
                  odooRef: "FV/2026/00091",
                  orders: 4,
                  toKenova: "200.00",
                },
              ])
            : JSON.stringify([REPORT, other]),
        ),
    );
    render(<BillingPage />);
    await act(async () => {});
    expect(
      screen.getByRole("region", { name: "Facturación de Medina" }),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /Historial/ })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Villarcayo/ }));
    expect(
      screen.queryByRole("region", { name: "Facturación de Medina" }),
    ).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Historial · Villarcayo" }),
    ).toBeTruthy();
    expect(screen.getByText("FV/2026/00091")).toBeTruthy();
  });

  it("offers to start the review of a month nobody has opened", async () => {
    fetchMock.mockImplementation(
      async (url: string) =>
        new Response(
          url.endsWith("/history")
            ? "[]"
            : JSON.stringify([{ ...REPORT, id: null, status: null }]),
        ),
    );
    render(<BillingPage />);
    await act(async () => {});
    const card = screen.getByRole("region", { name: "Facturación de Medina" });
    expect(within(card).getByText("Sin abrir")).toBeTruthy();
    expect(
      within(card).getByRole("button", { name: "Empezar la revisión" }),
    ).toBeTruthy();
    expect(
      within(card).queryByRole("button", {
        name: "Quitar MD-0001 de la factura",
      }),
    ).toBeNull();
  });

  it("asks for a week when «Semana» is picked, and moves between weeks", async () => {
    fetchMock.mockImplementation(
      async (url: string) =>
        new Response(
          url.endsWith("/history")
            ? "[]"
            : JSON.stringify([{ ...REPORT, id: null, status: null }]),
        ),
    );
    render(<BillingPage />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: "Semana" }));
    await act(async () => {});
    const asked = () =>
      fetchMock.mock.calls
        .map((c) => String(c[0]))
        .filter((u) => u.includes("invoice-reports?month="));
    expect(asked().at(-1)).toMatch(/month=\d{4}-W\d{2}$/);
    const first = asked().at(-1)!;
    fireEvent.click(screen.getByRole("button", { name: "Semana anterior" }));
    await act(async () => {});
    expect(asked().at(-1)).not.toBe(first);
    expect(asked().at(-1)).toMatch(/month=\d{4}-W\d{2}$/);
  });

  it("lists the orders waiting for an invoice and opens one on its own", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/history")) return new Response("[]");
      if (url.endsWith("/pending-orders"))
        return new Response(
          JSON.stringify([
            {
              orderId: "o1",
              orderCode: "MD-0001",
              storeId: "s1",
              storeName: "Medina",
              price: "119.00",
              finishedAt: "2026-11-15T11:00:00.000Z",
            },
          ]),
        );
      return new Response(
        JSON.stringify([{ ...REPORT, id: null, status: null, month: "O-MD-0001" }]),
      );
    });
    render(<BillingPage />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: "Orden" }));
    await act(async () => {});
    const list = screen.getByRole("region", { name: "Órdenes por facturar" });
    fireEvent.click(within(list).getByRole("button", { name: /MD-0001 · Medina/ }));
    await act(async () => {});
    expect(
      fetchMock.mock.calls.some((c) =>
        String(c[0]).endsWith("invoice-reports?month=O-MD-0001"),
      ),
    ).toBe(true);
    expect(
      screen.getByRole("region", { name: "Facturación de Medina" }),
    ).toBeTruthy();
    expect(periodName("O-MD-0001")).toBe("orden MD-0001");
  });
});

describe("B2B orders on the invoice (Daniel, 2026-12-29)", () => {
  // The store charged 99,00; Kemova invoices 54,00 + 21 % VAT = 65,34.
  const b2b = {
    ...line("o9", "MD-0009", "99.00", "33.66"),
    pricingModel: "b2b" as const,
  };
  const report: InvoiceReport = {
    ...REPORT,
    store: { ...REPORT.store, taxId: "B12345678" },
    lines: [b2b],
    toKenova: "65.34",
  };

  it("keeps the sheet's arithmetic: base is the B2B price, and marks the line", () => {
    expect(reportCsv(report).replace("﻿", "").trim().split("\r\n")).toEqual([
      "orden;fecha;equipo;precio;comision;base;iva;total",
      "MD-0009;2026-11-15;Galaxy A54;99,00;33,66;54,00;11,34;65,34",
      "Total;;;;;54,00;11,34;65,34",
    ]);
    expect(odooCsv(report)?.trim().split("\r\n")[1]).toBe(
      `B12345678,${REPORT.month},MD-0009,2026-11-15,Galaxy A54,Reparación Galaxy A54 (tarifa B2B),99.00,33.66`,
    );
  });

  it("writes a negative share when the store charged less than the B2B price", () => {
    const low = {
      ...line("o8", "MD-0008", "50.00", "-15.34"),
      pricingModel: "b2b" as const,
    };
    expect(odooCsv({ ...report, lines: [low] })?.trim().split("\r\n")[1]).toMatch(
      /,50\.00,-15\.34$/,
    );
  });
});
