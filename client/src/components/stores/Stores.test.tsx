import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StoresPage } from "./StoresPage";
import {
  commissionExample,
  commissionLabel,
  emptyStore,
  lowCommissionLabel,
  storeBody,
  storeDraftFrom,
  validateStore,
  type StoreData,
} from "./stores";

let params = new URLSearchParams();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/tienda",
  useSearchParams: () => params,
}));
let role: "SUPER_ADMIN" | "STORE_ADMIN" = "SUPER_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "me", role, storeId: null } }) }));

const store = (id: string, name: string, prefix: string, extra: Partial<StoreData> = {}): StoreData => ({
  id,
  name,
  city: name,
  prefix,
  address: null,
  phone: null,
  email: null,
  legalName: null,
  taxId: null,
  cashOpensAt: "09:00:00",
  cashClosesAt: "20:00:00",
  cashFloat: "100.00",
  warrantyDays: 90,
  commissionType: "percent",
  commissionValue: "15.00",
  isMain: false,
  nextOrderNumber: 1,
  isActive: true,
  ...extra,
});
const STORES = [
  store("s1", "Medina de Pomar", "MP", { isMain: true, commissionType: null, commissionValue: null, nextOrderNumber: 1241 }),
  store("s2", "Villarcayo", "VC", { nextOrderNumber: 43 }),
  store("s3", "Espinosa", "ES", { commissionType: "fixed", commissionValue: "8.00", nextOrderNumber: 8 }),
];
const USERS = [
  { id: "me", fullName: "Ana Rojo", role: "SUPER_ADMIN", storeId: null, isActive: true },
  { id: "u2", fullName: "Marta Ibáñez", role: "STORE_ADMIN", storeId: "s2", isActive: true },
];

const GRANTS = [
  { ownerStore: { id: "s1", name: "Medina de Pomar" }, canEdit: false, grantedBy: "Ana Rojo", createdAt: "2026-12-01T10:00:00Z" },
];

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  role = "SUPER_ADMIN";
  params = new URLSearchParams();
  replace.mockClear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/stores" && init?.method === "POST") return json({ id: "s9" }, 201);
    if (url === "/api/stores") return json(STORES);
    if (url === "/api/users") return json(USERS);
    if (url.endsWith("/invoices")) return json([]);
    if (url.endsWith("/commission-history"))
      return json([
        { id: "h2", type: "percent", value: "15.00", createdAt: "2026-09-01T10:00:00Z", changedBy: { id: "me", fullName: "Ana Rojo" } },
        { id: "h1", type: "percent", value: "12.00", createdAt: "2026-03-10T10:00:00Z", changedBy: null },
      ]);
    if (url === "/api/stores/s2/grants/s3" && init?.method === "PUT")
      return json([
        ...GRANTS,
        { ownerStore: { id: "s3", name: "Espinosa" }, canEdit: JSON.parse(init.body as string).canEdit, grantedBy: "Ana Rojo", createdAt: "2026-12-02T10:00:00Z" },
      ]);
    if (url === "/api/stores/s2/grants/s1" && init?.method === "DELETE") return json([]);
    if (url.endsWith("/grants")) return json(url.includes("/s2/") ? GRANTS : []);
    if (url.startsWith("/api/stores/")) return json({ id: url.split("/")[3] });
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sent = (method: string) => {
  const call = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === method);
  return call ? [call[0] as string, JSON.parse((call[1] as RequestInit).body as string)] : null;
};

describe("store logic", () => {
  it("labels the commission and gives the 129,00 € example", () => {
    expect(commissionLabel("percent", "15.00")).toBe("15 %");
    expect(commissionLabel("fixed", "8.00").replace(/\s/g, " ")).toBe("8,00 €/equipo");
    expect(commissionLabel(null, null)).toBe("sin comisión");
    expect(commissionExample("percent", 15)?.replace(/\s/g, " ")).toBe(
      "Ejemplo: una reparación de 129,00 € genera 19,35 € de comisión.",
    );
  });

  it("sends only what changed, and the commission's type and value together", () => {
    const d = storeDraftFrom(STORES[1]);
    expect(storeBody(d, d)).toEqual({});
    expect(storeBody({ ...d, address: " Calle Mayor 1 " }, d)).toEqual({ address: "Calle Mayor 1" });
    expect(storeBody({ ...d, commissionValue: 12 }, d)).toEqual({ commissionType: "percent", commissionValue: 12 });
    expect(storeBody({ ...d, commissionType: null }, d)).toEqual({ commissionType: null, commissionValue: null });
    expect(d.billingPeriod).toBe("monthly");
    expect(storeBody({ ...d, billingPeriod: "per_order" }, d)).toEqual({ billingPeriod: "per_order" });
    // The workshop never sends a commission nor a billing period.
    const main = storeDraftFrom(STORES[0]);
    expect(storeBody(main, undefined, true)).not.toHaveProperty("commissionType");
    expect(storeBody(main, undefined, true)).not.toHaveProperty("billingPeriod");
  });

  it("checks what the server would refuse, where the mistake is", () => {
    expect(
      validateStore({ ...emptyStore(), cashOpensAt: "20:00", cashClosesAt: "09:00", warrantyDays: "30", commissionValue: 120 }, false),
    ).toEqual({
      name: "Escribe el nombre de la tienda.",
      city: "Escribe la ciudad.",
      prefix: "De 2 a 4 letras, por ejemplo VC.",
      cashClosesAt: "La hora de cierre debe ser posterior a la de apertura.",
      warrantyDays: "Al menos 90 días: es el mínimo legal.",
      commissionValue: "El porcentaje no puede pasar de 100.",
    });
    const ok = { ...emptyStore(), name: "Kemova", city: "Burgos", prefix: "KM" };
    expect(validateStore({ ...ok, email: "soporte@" }, true)).toEqual({
      email: "Escribe un correo válido, como nombre@dominio.es.",
    });
    expect(validateStore({ ...ok, email: "soporte@kemova.es" }, true)).toEqual({});
  });
});

describe("low commission on cheap repairs", () => {
  it("labels it, sends the three fields together and drops it with the commission", () => {
    expect(lowCommissionLabel({ commissionLowBelow: "40.00", commissionLowType: "percent", commissionLowValue: "25.00" })?.replace(/\s/g, " ")).toBe(
      "por debajo de 40,00 €: 25 %",
    );
    expect(lowCommissionLabel({ commissionLowBelow: null, commissionLowType: null, commissionLowValue: null })).toBeNull();
    const d = storeDraftFrom(STORES[1]);
    const low = { ...d, commissionLowBelow: 40, commissionLowType: "fixed" as const, commissionLowValue: 5 };
    expect(storeBody(low, d)).toEqual({ commissionLowBelow: 40, commissionLowType: "fixed", commissionLowValue: 5 });
    expect(storeBody({ ...low, commissionLowValue: 6 }, low)).toEqual({
      commissionLowBelow: 40,
      commissionLowType: "fixed",
      commissionLowValue: 6,
    });
    expect(storeBody({ ...low, commissionType: null }, low)).toEqual({
      commissionType: null,
      commissionValue: null,
      commissionLowBelow: null,
      commissionLowType: null,
      commissionLowValue: null,
    });
  });

  it("asks for the price and the value, and keeps percents under 100", () => {
    const ok = { ...storeDraftFrom(STORES[1]), commissionLowType: "percent" as const };
    expect(validateStore(ok, false)).toEqual({
      commissionLowBelow: "Escribe el precio por debajo del cual se aplica.",
      commissionLowValue: "Escribe la comisión reducida.",
    });
    expect(validateStore({ ...ok, commissionLowBelow: 40, commissionLowValue: 120 }, false)).toEqual({
      commissionLowValue: "El porcentaje no puede pasar de 100.",
    });
    expect(validateStore({ ...ok, commissionLowBelow: 40, commissionLowValue: 25 }, false)).toEqual({});
  });
});

describe("StoresPage", () => {
  it("lists the stores with orders, commission and who works there", async () => {
    render(<StoresPage />);
    await act(async () => {});
    const list = screen.getByRole("region", { name: "Tiendas" });
    within(list).getByText("1240 órdenes");
    within(list).getByText(/42 órdenes · 15 % · Marta Ibáñez/);
    within(list).getByText(/7 órdenes · 8,00 €\/equipo/);
    within(within(list).getByRole("button", { name: /Espinosa/ })).getByText(/sin usuario/);
    // The workshop opens first and has no commission section.
    const card = screen.getByRole("complementary", { name: "Tienda Medina de Pomar" });
    expect(within(card).queryByText("Comisión de la tienda")).toBeNull();
  });

  it("saves only what changed in a store with orders", async () => {
    params = new URLSearchParams("tienda=s2");
    render(<StoresPage />);
    await act(async () => {});
    const card = screen.getByRole("complementary", { name: "Tienda Villarcayo" });
    within(card).getByText(/^Ya hay 42 órdenes\. Si lo cambias, conservan su código/);
    within(card).getByText("Marta Ibáñez");
    within(card).getByText("01/09/2026");
    expect(within(card).queryByRole("button", { name: "Guardar cambios" })).toBeNull();

    fireEvent.change(within(card).getByRole("textbox", { name: /^Porcentaje/ }), { target: { value: "12,5" } });
    within(card).getByText(/genera 16,13\s€ de comisión\.$/);
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Guardar cambios" }));
    });
    expect(sent("PATCH")).toEqual(["/api/stores/s2", { commissionType: "percent", commissionValue: 12.5 }]);
  });

  it("sets a lower commission for cheap repairs", async () => {
    params = new URLSearchParams("tienda=s2");
    render(<StoresPage />);
    await act(async () => {});
    const card = screen.getByRole("complementary", { name: "Tienda Villarcayo" });
    fireEvent.click(within(card).getByRole("checkbox", { name: "Otra comisión para reparaciones baratas" }));
    fireEvent.change(within(card).getByLabelText(/^Si la orden cuesta menos de/), { target: { value: "40" } });
    fireEvent.change(within(card).getByRole("textbox", { name: /^Porcentaje reducido/ }), { target: { value: "10" } });
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Guardar cambios" }));
    });
    expect(sent("PATCH")).toEqual([
      "/api/stores/s2",
      { commissionLowBelow: 40, commissionLowType: "percent", commissionLowValue: 10 },
    ]);
  });

  it("changes the prefix of a store with orders: old codes stay, numbering carries on", async () => {
    params = new URLSearchParams("tienda=s2");
    render(<StoresPage />);
    await act(async () => {});
    const card = screen.getByRole("complementary", { name: "Tienda Villarcayo" });
    fireEvent.change(within(card).getByLabelText(/^Prefijo/), { target: { value: "vl" } });
    within(card).getByText("La próxima orden será VL-0043; las 42 anteriores conservan su código.");
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Guardar cambios" }));
    });
    expect(sent("PATCH")).toEqual(["/api/stores/s2", { prefix: "VL" }]);
  });

  it("chooses how a partner store is invoiced", async () => {
    params = new URLSearchParams("tienda=s2");
    render(<StoresPage />);
    await act(async () => {});
    const card = screen.getByRole("complementary", { name: "Tienda Villarcayo" });
    const group = within(card).getByRole("group", { name: "Periodo de facturación" });
    expect(within(group).getByRole("radio", { name: "Mensual" })).toHaveProperty("checked", true);
    within(card).getByText("Una factura al mes.");
    fireEvent.click(within(group).getByRole("radio", { name: "Por orden" }));
    within(card).getByText("Una factura por orden finalizada.");
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Guardar cambios" }));
    });
    expect(sent("PATCH")).toEqual(["/api/stores/s2", { billingPeriod: "per_order" }]);
  });

  it("chooses the B2B model, warns that it only affects new orders and asks for a fallback commission", async () => {
    params = new URLSearchParams("tienda=s2");
    render(<StoresPage />);
    await act(async () => {});
    const card = screen.getByRole("complementary", { name: "Tienda Villarcayo" });
    const group = within(card).getByRole("group", { name: "Cómo se paga la tienda" });
    expect(within(group).getByRole("radio", { name: "Comisión" })).toHaveProperty("checked", true);
    fireEvent.click(within(group).getByRole("radio", { name: "B2B" }));
    within(card).getByText(/Kemova factura a la tienda el precio B2B de cada tarifa/);
    within(card).getByText("El cambio solo afecta a las órdenes nuevas: las ya creadas siguen con el modelo que tenían.");
    within(card).getByText("Comisión de respaldo");
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Guardar cambios" }));
    });
    expect(sent("PATCH")).toEqual(["/api/stores/s2", { pricingModel: "b2b" }]);
  });

  it("will not save a B2B store without a fallback commission", () => {
    const d = storeDraftFrom(STORES[1]);
    expect(validateStore({ ...d, pricingModel: "b2b", commissionType: null, commissionValue: null }, false)).toHaveProperty(
      "commissionType",
    );
    expect(validateStore({ ...d, pricingModel: "b2b" }, false)).not.toHaveProperty("commissionType");
    expect(storeBody({ ...d, pricingModel: "b2b" }, d)).toEqual({ pricingModel: "b2b" });
  });

  it("asks before deactivating a store", async () => {
    params = new URLSearchParams("tienda=s3");
    render(<StoresPage />);
    await act(async () => {});
    const card = screen.getByRole("complementary", { name: "Tienda Espinosa" });
    within(card).getByText("Sin usuario: nadie puede entrar en esta tienda todavía.");
    fireEvent.click(within(card).getByRole("button", { name: "Desactivar…" }));
    expect(sent("PATCH")).toBeNull();
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Sí, desactivar" }));
    });
    expect(sent("PATCH")).toEqual(["/api/stores/s3", { isActive: false }]);
  });

  it("creates a store with its prefix and commission", async () => {
    params = new URLSearchParams("tienda=nueva");
    render(<StoresPage />);
    await act(async () => {});
    const card = screen.getByRole("complementary", { name: "Nueva tienda" });
    fireEvent.change(within(card).getByLabelText(/^Nombre/), { target: { value: "Trespaderne" } });
    fireEvent.change(within(card).getByLabelText(/^Ciudad/), { target: { value: "Trespaderne" } });
    fireEvent.change(within(card).getByLabelText(/^Prefijo/), { target: { value: "tr" } });
    fireEvent.click(within(card).getByRole("button", { name: "Crear tienda" }));
    within(card).getByText("Escribe el valor de la comisión.");
    fireEvent.change(within(card).getByRole("textbox", { name: /^Porcentaje/ }), { target: { value: "12" } });
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Crear tienda" }));
    });
    expect(sent("POST")).toEqual([
      "/api/stores",
      expect.objectContaining({ name: "Trespaderne", prefix: "TR", commissionType: "percent", commissionValue: 12, warrantyDays: 90 }),
    ]);
    expect(replace).toHaveBeenLastCalledWith("/tienda?tienda=s9", { scroll: false });
  });

  it("keeps store accounts out", () => {
    role = "STORE_ADMIN";
    render(<StoresPage />);
    screen.getByText("Sin permiso.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("grants a store to see or edit another store's orders, and takes it back", async () => {
    params = new URLSearchParams("tienda=s2");
    render(<StoresPage />);
    await act(async () => {});
    const card = screen.getByRole("complementary", { name: "Tienda Villarcayo" });
    const granted = within(card).getByRole("list", { name: "Permisos concedidos" });
    within(granted).getByText("Medina de Pomar");
    expect(within(granted).getByRole("combobox", { name: "Permiso sobre Medina de Pomar" }).textContent).toContain(
      "Ver",
    );
    // Only the stores not granted yet, never itself.
    const pick = within(card).getByRole("combobox", { name: "Tienda" });
    expect(pick.textContent).toContain("Elige una tienda…");
    fireEvent.click(pick);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Espinosa"]);
    fireEvent.click(screen.getByRole("option", { name: "Espinosa" }));
    fireEvent.click(within(card).getByRole("combobox", { name: "Permiso" }));
    fireEvent.click(screen.getByRole("option", { name: "Ver y editar" }));
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Conceder" }));
    });
    expect(sent("PUT")).toEqual(["/api/stores/s2/grants/s3", { canEdit: true }]);
    expect(within(card).getByRole("combobox", { name: "Permiso sobre Espinosa" }).textContent).toContain("Ver y editar");
    // Nothing of the store's own form is touched by it.
    expect(within(card).queryByRole("button", { name: "Guardar cambios" })).toBeNull();

    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Quitar el permiso sobre Medina de Pomar" }));
    });
    expect(fetchMock.mock.calls.some(([u, i]) => u === "/api/stores/s2/grants/s1" && (i as RequestInit)?.method === "DELETE")).toBe(true);
  });

  it("offers no grants on the workshop", async () => {
    params = new URLSearchParams("tienda=s1");
    render(<StoresPage />);
    await act(async () => {});
    const card = screen.getByRole("complementary", { name: "Tienda Medina de Pomar" });
    expect(within(card).queryByText("Órdenes de otras tiendas")).toBeNull();
  });
});
