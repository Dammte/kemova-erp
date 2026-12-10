import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { SupplierReturnsPage } from "./SupplierReturnsPage";
import { differenceText, shortLines, type ReturnDetail, type ReturnLine, type ReturnList } from "./returns";
import type { SupplierData } from "./suppliers";

let params = new URLSearchParams();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/proveedores/devoluciones",
  useSearchParams: () => params,
}));
let role: "SUPER_ADMIN" | "STORE_ADMIN" = "SUPER_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "me", role, storeId: null } }) }));

const SUPPLIER = { id: "p1", name: "RPhone", active: true } as SupplierData;
const line = (extra: Partial<ReturnLine> = {}): ReturnLine => ({
  id: "l1",
  inventoryId: "i1",
  sku: "PAN-A54",
  name: "Pantalla Galaxy A54",
  quantity: 2,
  unitCost: "45.5",
  reason: "unused",
  fromStock: true,
  orderRef: null,
  note: null,
  stock: 3,
  ...extra,
});
const detail = (extra: Partial<ReturnDetail> = {}): ReturnDetail => ({
  id: "r1",
  code: "DV-0001",
  supplierId: "p1",
  supplier: "RPhone",
  status: "draft",
  note: null,
  trackingRef: null,
  createdAt: "2026-12-06T10:00:00Z",
  sentAt: null,
  lines: 1,
  units: 2,
  expected: "91.00",
  creditAmount: null,
  creditRef: null,
  creditedOn: null,
  difference: null,
  overdue: false,
  sentBy: null,
  createdBy: "Daniel",
  items: [line()],
  ...extra,
});

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let list: ReturnList;
let current: ReturnDetail;

beforeEach(() => {
  role = "SUPER_ADMIN";
  params = new URLSearchParams();
  replace.mockClear();
  current = detail();
  list = {
    items: [current],
    balances: [{ supplierId: "p1", supplier: "RPhone", pending: "60.00", pendingReturns: 1, overdueReturns: 1, lost: "7.50" }],
  };
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/suppliers") return json([SUPPLIER]);
    if (url === "/api/inventory")
      return json([
        { id: "i1", sku: "PAN-A54", name: "Pantalla Galaxy A54", stock: 3 },
        { id: "i2", sku: "BAT-IP13", name: "Batería iPhone 13", stock: 1 },
      ]);
    if (url.startsWith("/api/supplier-returns?") || url === "/api/supplier-returns") {
      if (init?.method === "POST") return json(current, 201);
      return json(list);
    }
    if (url.startsWith("/api/supplier-returns/r1")) return json(current);
    return json({});
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const calls = (method: string) =>
  fetchMock.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === method)
    .map(([url, init]) => [url, (init as RequestInit).body ? JSON.parse((init as RequestInit).body as string) : null]);

async function show() {
  render(<SupplierReturnsPage />);
  await act(async () => {});
}

describe("returns helpers", () => {
  it("says what the credit note left", () => {
    expect(differenceText(null)).toBeNull();
    expect(differenceText("0.00")).toBe("Abono completo");
    expect(differenceText("7.50")).toMatch(/^Faltan 7,50\s€ por abonar$/);
    expect(differenceText("-2.00")).toMatch(/^2,00\s€ abonados de más$/);
  });

  it("adds up the units of a part across lines before comparing with its stock", () => {
    const lines = [line(), line({ id: "l2", reason: "defective", quantity: 2 }), line({ id: "l3", fromStock: false, quantity: 9 })];
    expect(shortLines(lines)).toEqual(["Pantalla Galaxy A54: hay 3, devuelves 4"]);
  });
});

describe("SupplierReturnsPage", () => {
  it("is the administrator's only", async () => {
    role = "STORE_ADMIN";
    await show();
    screen.getByText("Sin permiso.");
  });

  it("lists the returns with what each supplier still owes and has lost", async () => {
    await show();
    expect(screen.getByRole("link", { name: /Devoluciones/ }).getAttribute("aria-current")).toBe("page");
    const owed = screen.getByRole("region", { name: "Saldos por proveedor" });
    expect(owed.textContent).toMatch(/RPhone60,00\s€pendiente de abonar · 1 devolución/);
    within(owed).getByText(/1 sin abono hace más de 30 días · Perdido: 7,50\s€/);
    const table = screen.getByRole("table", { name: "Devoluciones" });
    within(table).getByRole("button", { name: "DV-0001" });
    within(table).getByText("Borrador");
    // Tapping the supplier filters the list by it.
    fireEvent.click(within(owed).getByRole("button", { name: /RPhone/ }));
    expect(replace).toHaveBeenLastCalledWith("/proveedores/devoluciones?proveedor=p1", { scroll: false });
  });

  it("adds up the table and offers to clear an empty filter", async () => {
    list = {
      ...list,
      items: [
        { ...detail({ status: "credited", creditAmount: "83.50", difference: "7.50" }), id: "r1" },
        { ...detail({ code: "DV-0002", status: "sent", expected: "20.00", units: 1 }), id: "r2" },
      ],
    };
    await show();
    const table = screen.getByRole("table", { name: "Devoluciones" });
    expect(within(table).getAllByText(/faltan 7,50/)).toHaveLength(2);
    const total = within(table).getByRole("rowheader", { name: "Total" }).parentElement!;
    expect(total.textContent).toMatch(/3111,00\s€83,50\s€faltan 7,50\s€/);
    cleanup();

    params = new URLSearchParams("estado=credited");
    list = { ...list, items: [] };
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Quitar filtros" }));
    expect(replace).toHaveBeenLastCalledWith("/proveedores/devoluciones", { scroll: false });
  });

  it("opens the supplier's draft with «Nueva devolución» (one supplier: no need to choose)", async () => {
    await show();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Nueva devolución" }));
    });
    expect(calls("POST")).toEqual([["/api/supplier-returns", { supplierId: "p1" }]]);
    expect(replace).toHaveBeenCalledWith("/proveedores/devoluciones?devolucion=r1", { scroll: false });
  });

  it("fills the draft from the inventory and corrects a line", async () => {
    params = new URLSearchParams("devolucion=r1");
    await show();
    const card = screen.getByRole("complementary", { name: "Devolución DV-0001" });
    within(card).getByText("Stock 3 → 1 al enviar");

    fireEvent.change(within(card).getByLabelText("Añadir repuesto del inventario"), { target: { value: "bateria" } });
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: /Batería iPhone 13 · BAT-IP13 · stock 1/ }));
    });
    const reason = within(card).getByRole("group", { name: "Motivo" });
    fireEvent.click(within(reason).getByRole("radio", { name: "Defectuosa" }));
    fireEvent.change(within(card).getByLabelText("Cantidad"), { target: { value: "1" } });
    fireEvent.blur(within(card).getByLabelText("Cantidad"));
    await act(async () => {});
    expect(calls("POST")).toEqual([["/api/supplier-returns/r1/lines", { inventoryId: "i2" }]]);
    expect(calls("PATCH")).toEqual([
      ["/api/supplier-returns/r1/lines/l1", { reason: "defective" }],
      ["/api/supplier-returns/r1/lines/l1", { quantity: 1 }],
    ]);
  });

  it("does not close a draft that takes more than the stock, and asks before sending", async () => {
    current = detail({ items: [line({ quantity: 5 })] });
    params = new URLSearchParams("devolucion=r1");
    await show();
    const card = screen.getByRole("complementary", { name: "Devolución DV-0001" });
    expect(within(card).getByRole("button", { name: "Cerrar y enviar DV-0001" })).toHaveProperty("disabled", true);
    within(card).getByText(/hay 3, devuelves 5/, { selector: "p" });
    cleanup();

    current = detail();
    await show();
    const ready = screen.getByRole("complementary", { name: "Devolución DV-0001" });
    fireEvent.change(within(ready).getByLabelText(/Nº de seguimiento/), { target: { value: "RMA-77" } });
    within(ready).getByRole("listitem", { current: "step", name: undefined });
    expect(within(ready).getByRole("listitem", { current: "step" }).textContent).toContain("Borrador");
    fireEvent.click(within(ready).getByRole("button", { name: "Cerrar y enviar DV-0001" }));
    within(ready).getByText(/Salen 2 unidades del inventario/);
    current = detail({ status: "sent", sentAt: "2026-12-06T11:00:00Z", trackingRef: "RMA-77" });
    await act(async () => {
      fireEvent.click(within(ready).getByRole("button", { name: "Confirmar envío" }));
    });
    expect(calls("POST")).toEqual([["/api/supplier-returns/r1/send", { trackingRef: "RMA-77" }]]);
    // Sent: the lines are a table and the credit note can be recorded.
    within(ready).getByRole("table");
    expect(within(ready).getByRole("listitem", { current: "step" }).textContent).toContain("Enviada");
    within(ready).getByRole("button", { name: /^Registrar abono de 91,00/ });
  });

  it("records the credit note and shows what is missing", async () => {
    current = detail({ status: "sent", sentAt: "2026-12-06T11:00:00Z" });
    params = new URLSearchParams("devolucion=r1");
    await show();
    const card = screen.getByRole("complementary", { name: "Devolución DV-0001" });
    // It offers the expected value; the supplier paid less.
    expect(within(card).getByLabelText("Importe sin IVA")).toHaveProperty("value", "91,00");
    fireEvent.change(within(card).getByLabelText("Importe sin IVA"), { target: { value: "83,5" } });
    fireEvent.blur(within(card).getByLabelText("Importe sin IVA"));
    fireEvent.change(within(card).getByLabelText("Nº de abono"), { target: { value: "AB-12" } });
    current = detail({
      status: "credited",
      sentAt: "2026-12-06T11:00:00Z",
      creditAmount: "83.50",
      creditRef: "AB-12",
      creditedOn: "2026-12-10",
      difference: "7.50",
    });
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: /^Registrar abono de 83,50/ }));
    });
    expect(calls("POST")).toEqual([["/api/supplier-returns/r1/credit", { amount: 83.5, ref: "AB-12", date: null }]]);
    within(card).getByText(/Faltan 7,50\s€ por abonar/);
    within(card).getByRole("button", { name: "Quitar el abono" });
  });
});
