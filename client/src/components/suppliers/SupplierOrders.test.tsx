import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { SupplierOrdersPage } from "./SupplierOrdersPage";
import { linesTotal, manualProblem, manualTotals, parseAmount, syncSummary, type SupplierOrder } from "./orders";
import type { SupplierData } from "./suppliers";

let params = new URLSearchParams();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/proveedores/pedidos",
  useSearchParams: () => params,
}));
let role: "SUPER_ADMIN" | "STORE_ADMIN" = "SUPER_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "me", role, storeId: null } }) }));

const SUPPLIER: SupplierData = {
  id: "p1",
  name: "Repuestos Norte",
  taxId: null,
  customerNumber: null,
  contactName: null,
  email: null,
  phone: null,
  website: "https://b2b.norte.test",
  notes: null,
  active: true,
  connection: { kind: "html" } as SupplierData["connection"],
  credentialsUpdatedAt: "2026-11-25T10:00:00Z",
  ordersSyncedAt: null,
};

const order = (id: string, extra: Partial<SupplierOrder> = {}): SupplierOrder => ({
  id,
  supplierId: "p1",
  supplier: { id: "p1", name: "Repuestos Norte" },
  source: "WEB",
  externalId: id,
  reference: `REF${id}`,
  orderDate: "2026-11-25",
  total: "106.03",
  payment: "Tarjeta",
  supplierStatus: "Enviado",
  invoiceUrl: null,
  detailUrl: `https://b2b.norte.test/pedido/${id}`,
  shipping: "0",
  vatPct: "21",
  inStock: true,
  state: "PENDIENTE",
  linesReadAt: "2026-11-25T10:00:00Z",
  createdAt: "2026-11-25T10:00:00Z",
  ...extra,
});
const LINES = [
  {
    id: "l1",
    position: 0,
    description: "Batería X",
    ref: "BT0001",
    productUrl: "https://b2b.norte.test/busqueda?s=BT0001",
    quantity: 2,
    unitPrice: "20.52",
    lineTotal: "41.04",
  },
];

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let listing: SupplierOrder[];

beforeEach(() => {
  role = "SUPER_ADMIN";
  params = new URLSearchParams();
  replace.mockClear();
  listing = [order("1"), order("2", { state: "ANTERIOR", linesReadAt: null })];
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/suppliers") return json([SUPPLIER]);
    if (url === "/api/suppliers/p1/sync") return json({ added: 1, updated: 0, waiting: 0, firstSync: false });
    if (url.startsWith("/api/supplier-orders?"))
      return json({ items: listing, total: listing.length, page: 1, pageSize: 50, counts: { PENDIENTE: 1, ANTERIOR: 1 } });
    if (url === "/api/supplier-orders/2" && init?.method === "PATCH")
      return json({ ...order("2"), lines: LINES, state: JSON.parse(init.body as string).state });
    if (url === "/api/supplier-orders/2") return json({ ...listing[1], lines: [] });
    if (url === "/api/supplier-orders/1") return json({ ...listing[0], lines: LINES });
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = async () => {
  render(<SupplierOrdersPage />);
  await act(async () => {});
};

describe("Pedidos al proveedor", () => {
  it("lists the orders with their state, and counts per state", async () => {
    await show();
    expect(screen.getByText("REF1")).toBeTruthy();
    const chips = within(screen.getByRole("group", { name: "Estado" }));
    expect(chips.getByRole("button", { name: /Pendiente de recibir 1/ })).toBeTruthy();
    expect(chips.getByRole("button", { name: /Todos 2/ })).toBeTruthy();
    expect(screen.getAllByText(/25\/11\/2026 · 106,03\s€ · Enviado/)).toHaveLength(2);
  });

  it("is the first tab of «Proveedores», with the orders still to receive", async () => {
    await show();
    screen.getByRole("heading", { name: "Proveedores" });
    const tabs = within(screen.getByRole("navigation", { name: "Proveedores" }));
    expect(tabs.getByRole("link", { current: "page" }).textContent).toBe("Pedidos1");
    expect(tabs.getByRole("link", { name: /Proveedores/ }).getAttribute("href")).toBe("/proveedores");
  });

  it("filters by state through the address", async () => {
    await show();
    fireEvent.click(within(screen.getByRole("group", { name: "Estado" })).getByRole("button", { name: /Anterior al ERP/ }));
    expect(replace).toHaveBeenCalledWith("/proveedores/pedidos?estado=ANTERIOR", { scroll: false });
  });

  it("asks the server with the filters in the address", async () => {
    params = new URLSearchParams("estado=PENDIENTE&q=bt0001");
    await show();
    const asked = fetchMock.mock.calls.map(([u]) => u as string).find((u) => u.startsWith("/api/supplier-orders?"));
    expect(asked).toBe("/api/supplier-orders?state=PENDIENTE&q=bt0001");
  });

  it("shows one page of 20 at a time with numbered pages, not an endless list", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/suppliers") return json([SUPPLIER]);
      if (url.startsWith("/api/supplier-orders?")) {
        const page = Number(new URLSearchParams(url.split("?")[1]).get("page") ?? 1);
        return json({ items: [order(String(page))], total: 45, page, pageSize: 20, counts: { PENDIENTE: 45 } });
      }
      return json({}, 404);
    });
    await show();
    const pager = within(screen.getByRole("navigation", { name: "Páginas" }));
    expect(pager.getByText("Página 1 de 3 · 45 pedidos")).toBeTruthy();
    await act(async () => {
      fireEvent.click(pager.getByRole("button", { name: "Siguiente" }));
    });
    expect(fetchMock.mock.calls.map(([u]) => u as string)).toContain("/api/supplier-orders?page=2");
    // The next page replaces the list instead of growing it.
    expect(screen.queryByText("REF1")).toBeNull();
    expect(screen.getByText("REF2")).toBeTruthy();
    expect(screen.getByText("Página 2 de 3 · 45 pedidos")).toBeTruthy();
  });

  it("«Sincronizar ahora» reads the website and says what it added", async () => {
    await show();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sincronizar ahora" }));
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/suppliers/p1/sync", expect.objectContaining({ method: "POST" }));
    expect(screen.getByRole("status").textContent).toBe("1 pedido nuevo, pendientes de recibir.");
  });

  it("cannot sync until the supplier has its login saved", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/suppliers") return json([{ ...SUPPLIER, credentialsUpdatedAt: null }]);
      return json({ items: [], total: 0, page: 1, pageSize: 50, counts: {} });
    });
    await show();
    const button = screen.getByRole("button", { name: "Sincronizar ahora" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText("Guarda antes sus credenciales en Proveedores")).toBeTruthy();
    expect(screen.getByText(/Todavía no hay pedidos/)).toBeTruthy();
  });

  it("shows an order with its links and lines", async () => {
    params = new URLSearchParams("pedido=1");
    await show();
    const card = within(screen.getByRole("complementary", { name: "Pedido REF1" }));
    expect(card.getByRole("link", { name: /Ver el pedido en su web/ }).getAttribute("href")).toBe("https://b2b.norte.test/pedido/1");
    expect(card.getByRole("link", { name: "Batería X" }).getAttribute("href")).toBe("https://b2b.norte.test/busqueda?s=BT0001");
    expect(card.getByText("Suma de las líneas sin IVA").nextSibling?.textContent).toMatch(/^41,04\s€$/);
    // The supplier's total is what it charged; lines are kept without VAT.
    expect(card.getByText("Total con IVA")).toBeTruthy();
    expect(card.getByRole("columnheader", { name: "Precio sin IVA" })).toBeTruthy();
    expect(card.getByRole("button", { name: "Descartar" })).toBeTruthy();
    expect(card.getByRole("link", { name: "Revisar y recibir" }).getAttribute("href")).toBe("/inventario?vista=importar&pedidoProveedor=1");
  });

  it("an order from before the ERP can be made pending, which reads its lines", async () => {
    params = new URLSearchParams("pedido=2");
    await show();
    const card = within(screen.getByRole("complementary", { name: "Pedido REF2" }));
    expect(card.getByText(/Todavía no se han leído sus líneas/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(card.getByRole("button", { name: "Marcar pendiente de recibir" }));
    });
    const patch = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === "PATCH");
    expect(JSON.parse((patch![1] as RequestInit).body as string)).toEqual({ state: "PENDIENTE" });
    expect(card.getByRole("link", { name: "Batería X" })).toBeTruthy();
  });

  it("«Nuevo pedido» types an order by hand and opens it", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/suppliers") return json([SUPPLIER]);
      if (url === "/api/supplier-orders" && init?.method === "POST") return json(order("9", { source: "MANUAL" }), 201);
      return json({ items: [], total: 0, page: 1, pageSize: 20, counts: {} });
    });
    params = new URLSearchParams("nuevo=1");
    await show();
    const form = within(screen.getByRole("complementary", { name: "Nuevo pedido" }));
    const save = form.getByRole("button", { name: "Guardar pedido" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(form.getByLabelText(/Nº de factura o de pedido/), { target: { value: "F-1" } });
    fireEvent.change(form.getByLabelText("Producto"), { target: { value: "Pantalla" } });
    fireEvent.change(form.getByLabelText("Cant."), { target: { value: "2" } });
    fireEvent.change(form.getByLabelText("Precio ud."), { target: { value: "10,50" } });
    fireEvent.change(form.getByLabelText(/Envío/), { target: { value: "4" } });
    // 21 + 4 = 25 before tax; 21 % → 5,25 VAT; 30,25 in all.
    expect(form.getByRole("status").textContent).toMatch(/Base 25,00\s€ · IVA 5,25\s€ · Total 30,25\s€/);
    await act(async () => {
      fireEvent.click(form.getByRole("button", { name: "Guardar pedido" }));
    });
    const post = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === "POST");
    expect(JSON.parse((post![1] as RequestInit).body as string)).toEqual({
      supplierId: "p1",
      reference: "F-1",
      orderDate: null,
      vatPct: 21,
      shipping: "4",
      lines: [{ description: "Pantalla", ref: null, quantity: 2, unitPrice: "10.50" }],
    });
    expect(replace).toHaveBeenCalledWith("/proveedores/pedidos?pedido=9", { scroll: false });
  });

  it("«Subir factura» fills the typed order from the file read with AI", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/suppliers") return json([SUPPLIER]);
      if (url === "/api/purchase-invoices/read")
        return json({
          provider: "repuestos norte",
          number: "INV-7",
          invoiceDate: "2026-12-20",
          lines: [{ description: "Pantalla X", ref: "PX", quantity: 3, unitCost: "12.5" }],
        });
      return json({ items: [], total: 0, page: 1, pageSize: 20, counts: {} });
    });
    params = new URLSearchParams("nuevo=1");
    await show();
    const form = within(screen.getByRole("complementary", { name: "Nuevo pedido" }));
    await act(async () => {
      fireEvent.change(form.getByLabelText("Archivo de la factura"), {
        target: { files: [new File(["x"], "f.pdf", { type: "application/pdf" })] },
      });
    });
    expect((form.getByLabelText(/Nº de factura o de pedido/) as HTMLInputElement).value).toBe("INV-7");
    expect((form.getByLabelText("Producto") as HTMLInputElement).value).toBe("Pantalla X");
    expect((form.getByLabelText("Precio ud.") as HTMLInputElement).value).toBe("12,5");
    expect(form.getByText(/Leída \(repuestos norte\): 1 línea\./)).toBeTruthy();
  });

  it("a typed order has no web page, can be counted without stock or deleted", async () => {
    const typed = order("5", { source: "MANUAL", externalId: null, detailUrl: null, shipping: "4", vatPct: "10" });
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/suppliers") return json([SUPPLIER]);
      if (url === "/api/supplier-orders/5" && init?.method === "DELETE") return new Response(null, { status: 204 });
      if (url === "/api/supplier-orders/5/account")
        return json({ ...typed, state: "RECIBIDO", inStock: false, lines: LINES, receivedAt: "2026-12-28T10:00:00Z" });
      if (url === "/api/supplier-orders/5") return json({ ...typed, lines: LINES });
      return json({ items: [typed], total: 1, page: 1, pageSize: 20, counts: { PENDIENTE: 1 } });
    });
    params = new URLSearchParams("pedido=5");
    await show();
    const card = within(screen.getByRole("complementary", { name: "Pedido REF5" }));
    expect(card.queryByRole("link", { name: /Ver el pedido en su web/ })).toBeNull();
    expect(card.queryByRole("button", { name: /leer las líneas/i })).toBeNull();
    expect(card.getByText("10 %")).toBeTruthy();
    expect(card.getByText("Escrito a mano")).toBeTruthy();
    await act(async () => {
      fireEvent.click(card.getByRole("button", { name: "Solo contabilizar" }));
    });
    expect(card.getByRole("heading", { name: "Contabilizado sin stock" })).toBeTruthy();
    expect(card.getByText(/no ha entrado en el stock/)).toBeTruthy();
    expect(card.queryByRole("button", { name: "Borrar pedido" })).toBeNull();
  });

  it("is only for the administrator", async () => {
    role = "STORE_ADMIN";
    await show();
    expect(screen.getByText(/Sin permiso/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("helpers", () => {
  it("says what «Sincronizar» did", () => {
    expect(syncSummary({ added: 804, updated: 0, waiting: 0, firstSync: true })).toMatch(/^804 pedidos guardados como «Anterior al ERP»/);
    expect(syncSummary({ added: 0, updated: 2, waiting: 0, firstSync: false })).toBe(
      "Ningún pedido nuevo. 2 pedidos actualizados (estado o factura del proveedor).",
    );
    expect(syncSummary({ added: 20, updated: 0, waiting: 3, firstSync: false })).toBe(
      "20 pedidos nuevos, pendientes de recibir. Quedan 3 pedidos por traer: vuelve a pulsar «Sincronizar ahora».",
    );
  });

  it("adds up the lines, using quantity × price when the total is missing", () => {
    expect(linesTotal([...LINES, { ...LINES[0], lineTotal: null, unitPrice: "1.5", quantity: 3 }])).toBeCloseTo(45.54);
  });
});

describe("typed order helpers", () => {
  it("reads amounts with a comma and rejects the rest", () => {
    expect(parseAmount("12,5", 2)).toBe("12.5");
    expect(parseAmount(" 3 € ", 2)).toBe("3");
    expect(parseAmount("1,234", 2)).toBeNull();
    expect(parseAmount("abc", 2)).toBeNull();
  });

  it("totals what Finanzas will count, and says what is missing", () => {
    const lines = [{ description: "Pantalla", ref: "", quantity: "2", unitPrice: "10,50" }];
    expect(manualTotals(lines, "4", 21)).toEqual({ net: 25, vat: 5.25, gross: 30.25 });
    expect(manualTotals(lines, "", 0).gross).toBe(21);
    expect(manualProblem("", lines, "")).toMatch(/número de factura/);
    expect(manualProblem("F-1", [{ ...lines[0], quantity: "0" }], "")).toMatch(/cantidades/);
    expect(manualProblem("F-1", lines, "")).toBeUndefined();
  });
});
