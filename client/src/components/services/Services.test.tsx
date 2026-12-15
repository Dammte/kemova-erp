import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ServicesPage } from "./ServicesPage";
import { ServiceForm } from "./ServiceForm";
import { categoryCounts, defaultsAddedText, estimatesAddedText, filterCatalog, modelLabel, serviceBody, serviceDraftFrom, type CatalogRow, type ServiceData } from "./services";

let params = new URLSearchParams();
const replace = vi.fn((url: string) => {
  params = new URLSearchParams(url.split("?")[1] ?? "");
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/tarifas",
  useSearchParams: () => params,
}));
let role: "SUPER_ADMIN" | "STORE_ADMIN" = "SUPER_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "u1", role, storeId: null } }) }));

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const row = (id: string, name: string, category: string | null, price: string, extra: Partial<CatalogRow> = {}): CatalogRow => ({
  id,
  name,
  description: null,
  category,
  price,
  estimatedTime: null,
  available: true,
  quality: null,
  model: null,
  part: null,
  ...extra,
});
const ROWS: CatalogRow[] = [
  row("s1", "Batería", "Baterías", "59.00", {
    quality: "compatible",
    model: { id: "m1", name: "Galaxy A54", brand: "Samsung" },
    estimatedTime: "1 h",
  }),
  row("s2", "Cambio de pantalla", "Pantallas", "129.00", {
    description: "Pantalla nueva y prueba de táctil",
    quality: "original",
    model: { id: "m2", name: "iPhone 12", brand: "Apple" },
  }),
  row("s3", "Revisión", "Diagnóstico", "20.00"),
  row("s4", "Cambio de pantalla", "Pantallas", "49.00", {
    available: false,
    model: { id: "m3", name: "iPhone 8", brand: "Apple" },
    quality: "compatible",
  }),
];
const DETAIL: ServiceData = {
  id: "s4",
  name: "Cambio de pantalla",
  description: "",
  category: "Pantallas",
  price: "49.00",
  estimatedTime: null,
  available: false,
  modelId: "m3",
  quality: "compatible",
  inventoryId: null,
};

beforeEach(() => {
  role = "SUPER_ADMIN";
  params = new URLSearchParams();
  replace.mockClear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/services/catalog") return json(ROWS);
    if (url === "/api/models") return json([{ id: "m3", name: "iPhone 8", brandId: "b1" }]);
    if (url === "/api/brands") return json([{ id: "b1", name: "Apple" }]);
    if (url === "/api/inventory") return json([]);
    if (url === "/api/services/s4") return init?.method === "PATCH" ? json({ id: "s4" }) : json(DETAIL);
    if (url === "/api/services" && init?.method === "POST") return json({ id: "s9" }, 201);
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("catalog logic", () => {
  it("finds services by any words of name, model or brand, ignoring accents", () => {
    const names = (q: string) => filterCatalog(ROWS, { q, category: null, hideUnavailable: false }).map((r) => r.id);
    expect(names("bateria a54")).toEqual(["s1"]);
    expect(names("APPLE pantalla")).toEqual(["s2", "s4"]);
    expect(names("tactil")).toEqual(["s2"]);
    expect(filterCatalog(ROWS, { q: "", category: "Pantallas", hideUnavailable: true }).map((r) => r.id)).toEqual(["s2"]);
    expect(categoryCounts(ROWS)).toEqual([
      ["Baterías", 1],
      ["Diagnóstico", 1],
      ["Pantallas", 2],
    ]);
    expect([modelLabel(ROWS[0]), modelLabel(ROWS[2])]).toEqual(["Galaxy A54 · Compatible", "Todos los modelos"]);
  });

  it("sends only what changed, and clears optional text as null", () => {
    const d = serviceDraftFrom(DETAIL);
    expect(serviceBody(d, DETAIL)).toEqual({});
    expect(serviceBody({ ...d, price: 45, category: " " }, DETAIL)).toEqual({ price: 45, category: null });
    expect(serviceBody({ ...d, available: true }, DETAIL)).toEqual({ available: true });
  });
});

describe("only estimated rates", () => {
  it("keeps the rates whose price nobody has set yet", () => {
    const rows = [
      { id: "a", name: "Pantalla", estimated: true },
      { id: "b", name: "Batería", estimated: false },
      { id: "c", name: "Conector" },
    ] as CatalogRow[];
    const shown = filterCatalog(rows, { q: "", category: null, hideUnavailable: false, onlyEstimated: true });
    expect(shown.map((r) => r.id)).toEqual(["a"]);
  });
});

describe("ServicesPage", () => {
  it("lists the catalog with withdrawn services marked, and filters in the address", async () => {
    render(<ServicesPage />);
    await act(async () => {});
    within(screen.getByRole("row", { name: /iPhone 8/ })).getByText("No disponible");
    within(screen.getByRole("row", { name: /Galaxy A54/ })).getByText("Galaxy A54 · Compatible");
    screen.getByText("4 servicios");
    // It is the «Lista» view of Tarifas.
    screen.getByRole("heading", { name: "Tarifas" });
    expect(screen.getByRole("link", { name: "Lista" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("button", { name: "Pantallas 2" }));
    expect(replace).toHaveBeenLastCalledWith("/tarifas?categoria=Pantallas", { scroll: false });
    fireEvent.click(screen.getByRole("switch", { name: "Ocultar no disponibles" }));
    // The address is not re-read here, so each change starts from the first one.
    expect(replace).toHaveBeenLastCalledWith("/tarifas?ocultar=1", { scroll: false });

    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar servicio" }), { target: { value: "bateria" } });
    screen.getByText("1 servicio de 4");
  });

  it("offers the usual repairs only while some are missing", async () => {
    let missing = 12;
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/services/defaults" && init?.method === "POST") {
        const created = missing;
        missing = 0;
        return json({ created }, 201);
      }
      if (url === "/api/services/defaults") return json({ missing, total: 14 });
      return base(url, init);
    });
    render(<ServicesPage />);
    await act(async () => {});
    screen.getByText(/Faltan 12 reparaciones habituales sin modelo/);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Añadir servicios básicos" }));
    });
    expect(screen.getByRole("status").textContent).toBe(
      "Añadidos 12 servicios sin precio y no disponibles: ponles precio y márcalos como disponibles.",
    );
    expect(screen.queryByRole("button", { name: "Añadir servicios básicos" })).toBeNull();
    expect(defaultsAddedText(0)).toBe("Ya estaban todos.");
  });

  it("adds estimated rates while some models lack them, marked «Orientativo»", async () => {
    let missing = 2540;
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/services/estimates" && init?.method === "POST") {
        const created = missing;
        missing = 0;
        return json({ created }, 201);
      }
      if (url === "/api/services/estimates") return json({ missing });
      if (url === "/api/services/catalog" && missing === 0) {
        const rows = (await (await base(url, init)).json()) as CatalogRow[];
        return json([...rows, { ...rows[0], id: "est-1", name: "Cambio de batería", price: "69.00", estimated: true }]);
      }
      return base(url, init);
    });
    render(<ServicesPage />);
    await act(async () => {});
    screen.getByText(/2\.?540 tarifas por modelo sin precio todavía/);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Añadir tarifas orientativas" }));
    });
    expect(screen.getByRole("status").textContent).toBe("Se han añadido 2540 tarifas orientativas.");
    expect(screen.queryByRole("button", { name: "Añadir tarifas orientativas" })).toBeNull();
    screen.getByText("Orientativo");
    fireEvent.click(screen.getByRole("switch", { name: "Solo orientativos" }));
    expect(replace).toHaveBeenLastCalledWith("/tarifas?orientativos=1", { scroll: false });
    expect(estimatesAddedText(0)).toBe("Ya tenían todas su tarifa.");
    expect(estimatesAddedText(1)).toBe("Se ha añadido 1 tarifa orientativa.");
  });

  it("keeps store accounts out", () => {
    role = "STORE_ADMIN";
    render(<ServicesPage />);
    screen.getByText("Sin permiso.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("opens a withdrawn service and changes its price without making it available", async () => {
    params = new URLSearchParams("servicio=s4");
    render(<ServicesPage />);
    await act(async () => {});
    const form = screen.getByRole("complementary", { name: "Editar servicio" });
    expect(within(form).getByRole("switch", { name: "Disponible" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.change(within(form).getByLabelText(/^Precio/), { target: { value: "45" } });
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar cambios" }));
    });
    const [url, init] = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === "PATCH") as [
      string,
      RequestInit,
    ];
    expect([url, JSON.parse(init.body as string)]).toEqual(["/api/services/s4", { price: 45 }]);
    expect(replace).toHaveBeenLastCalledWith("/tarifas?servicio=s4", { scroll: false });
  });

  it("turns a rate on and off from the list, without opening it", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/services/catalog") return json(ROWS);
      if (init?.method === "PATCH") return json({ id: "s4" });
      return json({}, 404);
    });
    render(<ServicesPage />);
    await act(async () => {});
    const off = screen.getByRole("button", { name: "Activar Cambio de pantalla" });
    expect(off.getAttribute("aria-pressed")).toBe("false");
    await act(async () => {
      fireEvent.click(off);
    });
    const [url, init] = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === "PATCH") as [
      string,
      RequestInit,
    ];
    expect([url, JSON.parse(init.body as string)]).toEqual(["/api/services/s4", { available: true }]);
    within(screen.getByRole("row", { name: /iPhone 8/ })).getByText("Disponible");
    // The row's click opens the rate; the switch does not.
    expect(replace).not.toHaveBeenCalled();
  });

  it("says why a rate cannot be turned off when the server refuses", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/services/catalog") return json(ROWS);
      if (init?.method === "PATCH") return json({}, 500);
      return json({}, 404);
    });
    render(<ServicesPage />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Desactivar Revisión" }));
    });
    screen.getByRole("alert");
    within(screen.getByRole("row", { name: /Revisión/ })).getByText("Disponible");
  });

  it("turns off every rate the filters show, after confirming", async () => {
    params = new URLSearchParams("categoria=Pantallas");
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/services/catalog") return json(ROWS);
      if (url === "/api/services/availability") return json({ updated: 1 });
      return json({}, 404);
    });
    render(<ServicesPage />);
    await act(async () => {});
    const bar = screen.getByRole("group", { name: "Cambiar las que se ven" });
    // s2 is on and s4 off: one to turn off, one to turn on.
    fireEvent.click(within(bar).getByRole("button", { name: "Desactivar la tarifa" }));
    within(bar).getByText(/¿Desactivar la tarifa\?/);
    await act(async () => {
      fireEvent.click(within(bar).getByRole("button", { name: "Sí, desactivar" }));
    });
    const [url, init] = fetchMock.mock.calls.find(([u]) => u === "/api/services/availability") as [string, RequestInit];
    expect([url, init.method, JSON.parse(init.body as string)]).toEqual([
      "/api/services/availability",
      "PATCH",
      { ids: ["s2"], available: false },
    ]);
    screen.getByText("1 tarifa desactivada.");
    within(screen.getByRole("row", { name: /iPhone 12/ })).getByText("No disponible");
  });

  it("leaves only Pantalla and Batería on in one go, keeping general services (Daniel, 2026-12-15)", async () => {
    const more = [
      ...ROWS,
      row("s5", "Conector de carga", "Carga", "49.00", { model: { id: "m1", name: "Galaxy A54", brand: "Samsung" } }),
    ];
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/services/catalog") return json(more);
      if (url === "/api/services/availability") return json({ updated: 1 });
      return json({}, 404);
    });
    render(<ServicesPage />);
    await act(async () => {});
    const bar = screen.getByRole("group", { name: "Dejar solo lo principal" });
    fireEvent.click(within(bar).getByRole("button", { name: "Dejar solo Pantalla y Batería" }));
    within(bar).getByText(/¿Desactivar la tarifa que no son/);
    await act(async () => {
      fireEvent.click(within(bar).getByRole("button", { name: "Sí, desactivar" }));
    });
    const [, init] = fetchMock.mock.calls.find(([u]) => u === "/api/services/availability") as [string, RequestInit];
    // Only the model rate that is not screen or battery; «Revisión» has no model and stays.
    expect(JSON.parse(init.body as string)).toEqual({ ids: ["s5"], available: false });
  });

  it("offers no bulk change without a filter, so the whole list is never changed by mistake", async () => {
    fetchMock.mockImplementation(async (url: string) => (url === "/api/services/catalog" ? json(ROWS) : json({}, 404)));
    render(<ServicesPage />);
    await act(async () => {});
    expect(screen.queryByRole("group", { name: "Cambiar las que se ven" })).toBeNull();
  });

  it("deletes an unused rate after confirming, and drops it from the list", async () => {
    params = new URLSearchParams("servicio=s4");
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/services/catalog") return json(ROWS);
      if (url === "/api/services/s4") return init?.method === "DELETE" ? json({ message: "ok" }) : json(DETAIL);
      if (url === "/api/models" || url === "/api/brands" || url === "/api/inventory") return json([]);
      return json({}, 404);
    });
    render(<ServicesPage />);
    await act(async () => {});
    const form = screen.getByRole("complementary", { name: "Editar servicio" });
    fireEvent.click(within(form).getByRole("button", { name: "Eliminar tarifa" }));
    within(form).getByText("¿Eliminar esta tarifa? No se puede deshacer.");
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Sí, eliminar" }));
    });
    expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === "DELETE")).toBe(true);
    expect(screen.queryByRole("row", { name: /iPhone 8/ })).toBeNull();
    expect(replace).toHaveBeenLastCalledWith("/tarifas", { scroll: false });
  });

  it("keeps a used rate and says to turn it off instead", async () => {
    params = new URLSearchParams("servicio=s4");
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/services/catalog") return json(ROWS);
      if (url === "/api/services/s4")
        return init?.method === "DELETE"
          ? json({ message: "Esta tarifa ya se ha usado en órdenes o presupuestos: desactívala en lugar de eliminarla" }, 409)
          : json(DETAIL);
      if (url === "/api/models" || url === "/api/brands" || url === "/api/inventory") return json([]);
      return json({}, 404);
    });
    render(<ServicesPage />);
    await act(async () => {});
    const form = screen.getByRole("complementary", { name: "Editar servicio" });
    fireEvent.click(within(form).getByRole("button", { name: "Eliminar tarifa" }));
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Sí, eliminar" }));
    });
    within(form).getByText(/desactívala en lugar de eliminarla/);
    screen.getByRole("row", { name: /iPhone 8/ });
  });
});

describe("ServiceForm", () => {
  it("asks for name and price, then creates an available service with an empty description", async () => {
    const onSaved = vi.fn();
    render(<ServiceForm categories={["Pantallas"]} onSaved={onSaved} onCancel={() => {}} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Crear servicio" }));
    screen.getByText("Escribe el nombre del servicio.");
    screen.getByText("Escribe el precio, por ejemplo 59,00.");

    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: "Cambio de pantalla" } });
    fireEvent.change(screen.getByLabelText(/^Precio/), { target: { value: "129,00" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Modelo" }), { target: { value: "m3" } });
    fireEvent.click(screen.getByRole("radio", { name: "Original" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Crear servicio" }));
    });
    const [, init] = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === "POST") as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(init.body as string)).toEqual({
      name: "Cambio de pantalla",
      description: "",
      price: 129,
      available: true,
      modelId: "m3",
      quality: "original",
    });
    expect(onSaved).toHaveBeenCalledWith("s9");
    expect(screen.getByRole("combobox", { name: "Modelo" }).textContent).toContain("Apple iPhone 8");
  });
});
