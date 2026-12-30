import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { RatesPage } from "./RatesPage";
import { generalMinutes, modelOptions } from "./RateEditor";

let role: "SUPER_ADMIN" | "STORE_ADMIN" = "SUPER_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({ user: { id: "u1", role } }),
}));
import { breakdownLines, choicesFor, groupRates, pushRecent, whatsappText, type RateRow } from "./rates";

const A54 = { id: "m1", name: "Galaxy A54", brand: "Samsung" };
const row = (over: Partial<RateRow>): RateRow => ({
  id: "x",
  name: "Batería Galaxy A54",
  category: "Batería",
  price: "55.00",
  estimatedTime: "1 h",
  quality: null,
  model: A54,
  stock: null,
  ...over,
});
const COMPATIBLE = row({ id: "r1", quality: "compatible", stock: { units: 4, low: false } });
const ORIGINAL = row({ id: "r2", quality: "original", price: "79.00", stock: { units: 0, low: true } });
const CONNECTOR = row({ id: "r3", name: "Conector de carga Galaxy A54", category: "Conector de carga", price: "45.00" });

describe("rates helpers", () => {
  it("takes the bench minutes of the general service of the same repair", () => {
    const catalog = [
      { id: "g1", category: "Cambio de batería", labourMinutes: 30, model: null },
      { id: "g2", category: "Pantalla", labourMinutes: null, model: null },
      { id: "r1", category: "Cambio de batería", labourMinutes: 50, model: { id: "m1" } },
    ];
    expect(generalMinutes(catalog, { id: "r9", category: " cambio de BATERÍA ", modelId: "m1" })).toBe(30);
    expect(generalMinutes(catalog, { id: "r9", category: "Pantalla", modelId: "m1" })).toBeNull();
    // The general service itself has nothing to inherit.
    expect(generalMinutes(catalog, { id: "g1", category: "Cambio de batería", modelId: null })).toBeNull();
  });

  it("puts every quality of the same repair and model together, cheapest quality first", () => {
    const groups = groupRates([ORIGINAL, COMPATIBLE, CONNECTOR]);
    expect(groups.map((g) => [g.repair, g.options.map((o) => o.id), g.single?.id])).toEqual([
      ["Batería", ["r1", "r2"], undefined],
      ["Conector de carga", [], "r3"],
    ]);
    expect(choicesFor(groups[0])).toEqual(["all", "compatible", "original"]);
    expect(choicesFor(groups[1])).toEqual([]);
  });

  it("orders and quotes more qualities than compatible and original", () => {
    const OLED = row({ id: "r6", quality: "oled_flexible", price: "139.00" });
    const SP = row({ id: "r7", quality: "service_pack", price: "229.00" });
    const [screenGroup] = groupRates([SP, COMPATIBLE, OLED]);
    expect(screenGroup.options.map((o) => o.quality)).toEqual(["compatible", "oled_flexible", "service_pack"]);
    expect(whatsappText(screenGroup, "all")).toMatch(
      /55,00\s€ con pieza compatible, 139,00\s€ con pieza oled flexible o 229,00\s€ con pieza original service pack\./,
    );
    expect(whatsappText(screenGroup, "oled_flexible")).toMatch(/: batería, 139,00\s€ con pieza oled flexible\./);
  });

  it("writes the WhatsApp text with the price asked for, and «hoy» only when the part is in stock", () => {
    const [battery, connector] = groupRates([COMPATIBLE, ORIGINAL, CONNECTOR]);
    expect(whatsappText(battery, "all")).toMatch(
      /^Hola, te paso el precio para tu Galaxy A54: batería, 55,00\s€ con pieza compatible o 79,00\s€ con pieza original\. Tiempo estimado: 1 h\. Tenemos la pieza: puede estar hoy\.\nPrecio válido 30 días\.\nKemova$/,
    );
    expect(whatsappText(battery, "original")).not.toContain("puede estar hoy");
    expect(whatsappText(battery, "original")).toMatch(/79,00\s€ con pieza original/);
    expect(whatsappText(connector, "compatible")).toMatch(/^Hola, te paso el precio para tu Galaxy A54: conector de carga, 45,00\s€\./);
  });

  it("remembers five recent searches, newest first and without repeats", () => {
    let list: string[] = [];
    for (const q of ["a", "uno", "dos", "tres", "cuatro", "cinco", "DOS"]) list = pushRecent(list, q);
    expect(list).toEqual(["DOS", "cinco", "cuatro", "tres", "uno"]);
  });

  it("names models with their brand and sorts them for the select", () => {
    expect(
      modelOptions(
        [
          { id: "m2", name: "iPhone 12", brandId: "b1" },
          { id: "m1", name: "Galaxy A54", brandId: "b2" },
          { id: "m3", name: "Genérico", brandId: null },
        ],
        [
          { id: "b1", name: "Apple" },
          { id: "b2", name: "Samsung" },
        ],
      ).map((o) => o.label),
    ).toEqual(["Apple iPhone 12", "Genérico", "Samsung Galaxy A54"]);
  });

  it("leaves out withdrawn models, except the one the rate already has", () => {
    const models = [
      { id: "m8", name: "iPhone 8", brandId: "b1", active: false },
      { id: "m12", name: "iPhone 12", brandId: "b1", active: true },
    ];
    const brands = [{ id: "b1", name: "Apple" }];
    expect(modelOptions(models, brands).map((o) => o.id)).toEqual(["m12"]);
    expect(modelOptions(models, brands, "m8").map((o) => o.id)).toEqual(["m12", "m8"]);
  });
});

describe("RatesPage", () => {
  const fetchMock = vi.fn();
  const IPHONE = { id: "m2", name: "iPhone 13", brand: "Apple" };
  const SCREEN = row({ id: "r4", name: "Pantalla iPhone 13", category: "Pantalla", price: "149.00", model: IPHONE, quality: "compatible" });
  const CHECKUP = row({ id: "r5", name: "Revisión", category: null, price: "20.00", model: null });
  const ALL = [COMPATIBLE, ORIGINAL, CONNECTOR, SCREEN, CHECKUP];

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    localStorage.clear();
    role = "SUPER_ADMIN";
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const show = async (rows: RateRow[] = ALL) => {
    if (!fetchMock.getMockImplementation()) fetchMock.mockResolvedValue(new Response(JSON.stringify(rows)));
    render(<RatesPage />);
    await act(async () => {});
  };
  const filter = (text: string) =>
    fireEvent.change(screen.getByRole("searchbox", { name: "Filtrar tarifas" }), { target: { value: text } });
  const matrix = () => screen.getByRole("table", { name: "Tarifas por modelo y reparación" });
  const header = () => within(matrix()).getAllByRole("columnheader").map((h) => h.textContent);
  const models = () => within(matrix()).getAllByRole("rowheader").map((h) => h.textContent);

  it("shows the whole price list as models × repairs, with the stock for partners", async () => {
    await show();
    expect(String(fetchMock.mock.calls[0][0])).toContain("/services/rates/all");
    // Screen and battery lead (Daniel, 2026-12-10); the rest by how many models have them.
    expect(header()).toEqual(["Modelo", "Pantalla", "Batería", "Conector de carga", "Revisión"]);
    expect(models()).toEqual(["Galaxy A54Samsung", "iPhone 13Apple", "General"]);
    const battery = within(matrix()).getByRole("button", { name: /^Batería Galaxy A54: 55,00/ });
    expect(battery.textContent).toMatch(/55,00\s€stock 4/);
    // There is no quality selector: each cell starts on its cheapest price.
    expect(screen.queryByRole("radio", { name: "Original" })).toBeNull();
    expect(within(matrix()).getAllByLabelText("No se hace").length).toBe(8);
  });

  it("starts on the cheapest price of each cell, saying how many qualities it has", async () => {
    await show();
    expect(screen.queryByRole("group", { name: "Calidad de la pieza" })).toBeNull();
    expect(within(matrix()).getByRole("button", { name: /^Batería Galaxy A54: 55,00/ }).textContent).toContain("stock 4");
    filter("pantalla");
    expect(within(matrix()).getByRole("button", { name: /^Pantalla iPhone 13: 149,00/ }).textContent).not.toContain("calidades");
  });

  it("is one section with the list of services: «Matriz» and «Lista», only for partners", async () => {
    await show();
    const views = screen.getByRole("group", { name: "Vista de tarifas" });
    expect(within(views).getByRole("link", { name: "Matriz" }).getAttribute("aria-current")).toBe("page");
    expect(within(views).getByRole("link", { name: "Lista" }).getAttribute("href")).toBe("/tarifas?vista=lista");
    cleanup();
    role = "STORE_ADMIN";
    await show();
    expect(screen.queryByRole("group", { name: "Vista de tarifas" })).toBeNull();
  });

  it("shows a store on the B2B model its price and margin, never Kemova's", async () => {
    role = "STORE_ADMIN";
    const b2b = { net: 54, gross: 65.34, storeMargin: 27.82, storeMarginPct: 52, negative: false };
    const withB2b = [row({ id: "b1", name: "Pantalla Galaxy A54", category: "Pantalla", price: "99.00", quality: "original", b2b })];
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(withB2b)));
    await show();
    filter("a54");
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Pantalla Galaxy A54/ }));
    const card = screen.getByRole("region", { name: "Tu precio B2B" });
    expect(card.textContent).toContain("Tu precio B2B (sin IVA)");
    expect(card.textContent).toMatch(/54,00\s€/);
    expect(card.textContent).toMatch(/Kemova te factura \(con IVA\)65,34\s€/);
    expect(card.textContent).toMatch(/Tu margen al precio recomendado \(52 % del B2B\)27,82\s€/);
    expect(card.textContent).not.toMatch(/Te queda/);
    // A store on the commission model has none of it.
    cleanup();
    const without = [row({ id: "b2", name: "Pantalla Galaxy A54", category: "Pantalla", price: "99.00", quality: "original" })];
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(without)));
    await show();
    filter("a54");
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Pantalla Galaxy A54/ }));
    expect(screen.queryByRole("region", { name: "Tu precio B2B" })).toBeNull();
  });

  it("filters the models by name or brand and the repairs by their name, without accents", async () => {
    await show();
    filter("bateria a54");
    expect(header()).toEqual(["Modelo", "Batería"]);
    expect(models()).toEqual(["Galaxy A54Samsung"]);
    filter("apple");
    expect(models()).toEqual(["iPhone 13Apple"]);
    filter("zzz");
    expect(screen.getByText(/Ninguna tarifa coincide con «zzz»/)).toBeTruthy();
  });

  it("opens the chosen cell with the WhatsApp text, the intake and the quote", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await show();
    filter("a54");
    // No empty side column until a cell is picked: the hint sits above the matrix.
    expect(screen.queryByRole("region", { name: "Tarifa elegida" })).toBeNull();
    expect(screen.getByText(/Elige una celda para ver el precio/)).toBeTruthy();
    const cell = within(matrix()).getByRole("button", { name: /^Batería Galaxy A54/ });
    fireEvent.click(cell);
    expect(cell.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText(/Elige una celda para ver el precio/)).toBeNull();
    fireEvent.click(cell);
    expect(cell.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("region", { name: "Tarifa elegida" })).toBeNull();
    fireEvent.click(cell);
    const chosen = screen.getByRole("region", { name: "Tarifa elegida" });
    expect(chosen.textContent).toContain("Batería · Galaxy A54");
    expect(chosen.textContent).toMatch(/55,00\s€En stock 4/);
    expect(chosen.textContent).toContain("Sin stock: se pide");
    const panel = within(chosen).getByRole("region", { name: "Texto para WhatsApp" });
    fireEvent.click(within(panel).getByRole("radio", { name: "Original" }));
    await act(async () => {
      fireEvent.click(within(panel).getByRole("button", { name: "Copiar para WhatsApp" }));
    });
    expect(writeText.mock.calls[0][0]).toMatch(/79,00\s€ con pieza original/);
    expect(within(panel).getByRole("status").textContent).toBe("Copiado.");
    expect(within(panel).getByRole("link", { name: "Dar de alta" }).getAttribute("href")).toBe("/ordenes/nueva?servicio=r2");
    expect(within(panel).getByRole("link", { name: "Crear presupuesto" }).getAttribute("href")).toBe(
      "/presupuestos?presupuesto=nuevo&servicio=r2",
    );
    // The filter that found it is remembered.
    expect(screen.getByRole("button", { name: "a54" })).toBeTruthy();
  });

  it("lets a partner give a rate its model and quality, then loads the list again", async () => {
    const detail = { id: "r3", name: "Conector de carga Galaxy A54", category: "Conector de carga", price: "45.00", estimatedTime: "1 h", modelId: null, quality: null, inventoryId: null };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/r3")) return new Response(JSON.stringify(detail));
      if (url.endsWith("/models")) return new Response(JSON.stringify([{ id: "m1", name: "Galaxy A54", brandId: "b1" }]));
      if (url.endsWith("/brands")) return new Response(JSON.stringify([{ id: "b1", name: "Samsung" }]));
      if (url.endsWith("/inventory")) return new Response("[]");
      return new Response(JSON.stringify([{ ...CONNECTOR, model: null }]));
    });
    await show();
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Conector de carga general/ }));
    fireEvent.click(screen.getByRole("button", { name: "Editar Conector de carga Galaxy A54" }));
    await act(async () => {});
    const form = screen.getByRole("form", { name: "Editar Conector de carga Galaxy A54" });
    fireEvent.change(within(form).getByRole("combobox", { name: "Modelo" }), { target: { value: "m1" } });
    fireEvent.click(within(form).getByRole("radio", { name: "Compatible" }));
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    });
    const patch = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PATCH");
    expect(String(patch?.[0])).toContain("/services/r3");
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toMatchObject({
      modelId: "m1",
      quality: "compatible",
      inventoryId: null,
      price: 45,
    });
    expect(screen.queryByRole("form", { name: /^Editar/ })).toBeNull();
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes("/services/rates/all")).length).toBe(2);
  });

  it("suggests the price from the part's cost and bench time, and shows the margin", async () => {
    const detail = { id: "r3", name: "Conector de carga Galaxy A54", category: "Conector de carga", price: "45.00", estimatedTime: "1 h", modelId: null, quality: null, inventoryId: "p1", labourMinutes: null };
    const RULE = { labourPerHour: 30, partMarkupPct: 30, minMarginPct: 25 };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/r3")) return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/pricing")) return new Response(JSON.stringify(RULE));
      if (url.endsWith("/models") || url.endsWith("/brands")) return new Response("[]");
      if (url.endsWith("/inventory")) return new Response(JSON.stringify([{ id: "p1", sku: "CON-A54", name: "Conector A54", costPrice: "8" }]));
      return new Response(JSON.stringify([{ ...CONNECTOR, model: null, margin: { amount: 29.19, pct: 78, low: false } }]));
    });
    await show();
    screen.getByText("Precio sugerido y margen");
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Conector de carga general/ }));
    screen.getByText(/^Margen 29,19\s€ \(78 %\)$/);
    fireEvent.click(screen.getByRole("button", { name: "Editar Conector de carga Galaxy A54" }));
    await act(async () => {});
    const form = screen.getByRole("form", { name: "Editar Conector de carga Galaxy A54" });
    const pricing = within(form).getByLabelText("Precio sugerido");
    // 8 × 1.3 × 1.21 = 12.58 → 19.
    expect(pricing.textContent).toContain("Pieza 8,00\u00a0€ sin IVA · 9,68\u00a0€ con IVA (coste medio de compra)");
    expect(pricing.textContent).toContain("Recomendado 19,00\u00a0€");
    fireEvent.change(within(form).getByRole("textbox", { name: /^Minutos de trabajo/ }), { target: { value: "30" } });
    // (10.40 + 15) × 1.21 = 30.73 → 39.
    expect(pricing.textContent).toContain("Recomendado 39,00\u00a0€");
    fireEvent.click(within(pricing).getByRole("button", { name: "Usar" }));
    // 39 / 1.21 = 32.23; minus 8 = 24.23, 75 %.
    expect(pricing.textContent).toContain("Margen 24,23\u00a0€ (75 %)");
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    });
    const patch = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PATCH");
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toMatchObject({ price: 39, labourMinutes: 30 });
  });

  it("lets the owner type the part's cost by hand (with VAT), which recalculates the recommended price", async () => {
    const detail = { id: "r3", name: "Conector de carga Galaxy A54", category: "Conector de carga", price: "45.00", estimatedTime: "1 h", modelId: null, quality: null, inventoryId: "p1", labourMinutes: null, partRef: "PT1", partCost: "6.50", partCostManual: false };
    const RULE = { labourPerHour: 30, partMarkupPct: 30, minMarginPct: 25, fixedCostPerRepair: 0 };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/r3")) return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/pricing")) return new Response(JSON.stringify(RULE));
      if (url.endsWith("/models") || url.endsWith("/brands")) return new Response("[]");
      if (url.endsWith("/inventory")) return new Response(JSON.stringify([{ id: "p1", sku: "CON-A54", name: "Conector A54", costPrice: "8" }]));
      return new Response(JSON.stringify([{ ...CONNECTOR, model: null, margin: { amount: 29.19, pct: 78, low: false } }]));
    });
    await show();
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Conector de carga general/ }));
    fireEvent.click(screen.getByRole("button", { name: "Editar Conector de carga Galaxy A54" }));
    await act(async () => {});
    const form = screen.getByRole("form", { name: "Editar Conector de carga Galaxy A54" });
    const pricing = within(form).getByLabelText("Precio sugerido");
    // The stock part's 8 € wins until a cost is typed.
    expect(pricing.textContent).toContain("Pieza 8,00\u00a0€ sin IVA");
    expect(pricing.textContent).toContain("Recomendado 19,00\u00a0€");
    // 60,50 with VAT = 50 before VAT: 50 × 1.3 × 1.21 = 78.65 → 79.
    fireEvent.change(within(form).getByRole("textbox", { name: /^Coste de la pieza/ }), { target: { value: "60,50" } });
    expect(pricing.textContent).toContain("Pieza 50,00\u00a0€ sin IVA · 60,50\u00a0€ con IVA (escrito a mano)");
    expect(pricing.textContent).toContain("Recomendado 79,00\u00a0€");
    // The price stays free: only «Usar» takes the recommendation.
    expect(within(form).getByRole("textbox", { name: /^Precio(?! B2B)/ })).toHaveProperty("value", "45,00");
    fireEvent.change(within(form).getByRole("textbox", { name: /^Referencia de la pieza/ }), { target: { value: "PT9" } });
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    });
    const patch = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PATCH");
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toMatchObject({
      price: 45,
      partRef: "PT9",
      partCost: 50,
      partCostManual: true,
    });
  });


  it("lets the owner set the B2B price (before VAT) and warns when the store would lose money", async () => {
    const detail = { id: "r3", name: "Conector de carga Galaxy A54", category: "Conector de carga", price: "99.00", estimatedTime: "1 h", modelId: null, quality: null, inventoryId: null, labourMinutes: null, partRef: null, partCost: "35.00", partCostManual: true, b2bPrice: "54.00" };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/r3")) return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/pricing")) return new Response(JSON.stringify({ labourPerHour: 30, partMarkupPct: 30, minMarginPct: 25, fixedCostPerRepair: 0 }));
      if (url.endsWith("/models") || url.endsWith("/brands") || url.endsWith("/inventory")) return new Response("[]");
      return new Response(JSON.stringify([{ ...CONNECTOR, model: null }]));
    });
    await show();
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Conector de carga general/ }));
    fireEvent.click(screen.getByRole("button", { name: "Editar Conector de carga Galaxy A54" }));
    await act(async () => {});
    const form = screen.getByRole("form", { name: "Editar Conector de carga Galaxy A54" });
    const field = within(form).getByRole("textbox", { name: /^Precio B2B/ });
    expect(field).toHaveProperty("value", "54,00");
    // 99 / 1.21 = 81.82; minus 54 = 27.82. The invoice is 54 × 1.21 = 65.34.
    expect(form.textContent).toContain("Factura con IVA: 65,34\u00a0€");
    expect(form.textContent).toContain("Margen de la tienda al precio recomendado: 27,82\u00a0€");
    fireEvent.change(field, { target: { value: "90" } });
    expect(within(form).getByRole("alert").textContent).toContain("la tienda perdería 8,18\u00a0€");
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    });
    const patch = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PATCH");
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toMatchObject({ b2bPrice: 90 });
  });

  it("suggests the B2B price (part + 20 €) without filling it in by itself", async () => {
    const detail = { id: "r3", name: "Conector de carga Galaxy A54", category: "Conector de carga", price: "99.00", estimatedTime: "1 h", modelId: null, quality: null, inventoryId: null, labourMinutes: null, partRef: null, partCost: "35.00", partCostManual: true, b2bPrice: null };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/r3")) return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/pricing")) return new Response(JSON.stringify({ labourPerHour: 30, partMarkupPct: 30, minMarginPct: 25, fixedCostPerRepair: 0 }));
      if (url.endsWith("/models") || url.endsWith("/brands") || url.endsWith("/inventory")) return new Response("[]");
      return new Response(JSON.stringify([{ ...CONNECTOR, model: null }]));
    });
    await show();
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Conector de carga general/ }));
    fireEvent.click(screen.getByRole("button", { name: "Editar Conector de carga Galaxy A54" }));
    await act(async () => {});
    const form = screen.getByRole("form", { name: "Editar Conector de carga Galaxy A54" });
    const field = within(form).getByRole("textbox", { name: /^Precio B2B/ });
    // Nothing is filled in by itself.
    expect(field).toHaveProperty("value", "");
    expect(form.textContent).toContain("Sugerido: 55,00\u00a0€");
    fireEvent.click(within(form).getByRole("button", { name: "Usar el sugerido" }));
    expect(field).toHaveProperty("value", "55,00");
    expect(within(form).queryByRole("button", { name: "Usar el sugerido" })).toBeNull();
  });

  it("lets the owner hide a rate from the stores on the B2B model", async () => {
    const detail = { id: "r3", name: "Conector de carga Galaxy A54", category: "Conector de carga", price: "99.00", estimatedTime: "1 h", modelId: null, quality: null, inventoryId: null, labourMinutes: null, partRef: null, partCost: "35.00", partCostManual: true, b2bPrice: null, b2bVisible: true };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/r3")) return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/pricing")) return new Response(JSON.stringify({ labourPerHour: 30, partMarkupPct: 30, minMarginPct: 25, fixedCostPerRepair: 0 }));
      if (url.endsWith("/models") || url.endsWith("/brands") || url.endsWith("/inventory")) return new Response("[]");
      return new Response(JSON.stringify([{ ...CONNECTOR, model: null }]));
    });
    await show();
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Conector de carga general/ }));
    fireEvent.click(screen.getByRole("button", { name: "Editar Conector de carga Galaxy A54" }));
    await act(async () => {});
    const form = screen.getByRole("form", { name: "Editar Conector de carga Galaxy A54" });
    const visible = within(form).getByRole("switch", { name: "Visible para tiendas B2B" });
    expect(visible.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(visible);
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    });
    const patch = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PATCH");
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toMatchObject({ b2bVisible: false });
  });

  it("shows the market price next to the price, and says when there is none", async () => {
    const base = { id: "r3", name: "Conector de carga Galaxy A54", category: "Conector de carga", price: "89.00", estimatedTime: "1 h", modelId: null, quality: null, inventoryId: null, labourMinutes: null };
    const answer = (detail: object) =>
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (init?.method === "PATCH") return new Response(JSON.stringify(detail));
        if (url.endsWith("/services/r3")) return new Response(JSON.stringify(detail));
        if (url.endsWith("/services/pricing")) return new Response(JSON.stringify({ labourPerHour: 30, partMarkupPct: 30, minMarginPct: 25, fixedCostPerRepair: 0 }));
        if (url.endsWith("/models") || url.endsWith("/brands") || url.endsWith("/inventory")) return new Response("[]");
        return new Response(JSON.stringify([{ ...CONNECTOR, model: null }]));
      });
    answer({ ...base, marketMin: "49.00", marketMax: "65.00", marketMedian: "51.50", marketEvidence: "orientativa", marketCheckedAt: "2026-12-15" });
    await show();
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Conector de carga general/ }));
    fireEvent.click(screen.getByRole("button", { name: "Editar Conector de carga Galaxy A54" }));
    await act(async () => {});
    const form = screen.getByRole("form", { name: "Editar Conector de carga Galaxy A54" });
    const guide = within(form).getByLabelText("Precio de mercado");
    expect(guide.textContent).toContain("orientativa · revisado 15/12/2026");
    expect(guide.textContent).toContain("por encima del precio más alto del mercado");
    // Nothing is sent about the market unless the owner changes it.
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar" }));
    });
    const patch = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PATCH");
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).not.toHaveProperty("marketMin");
  });

  it("says out loud that a rate has no market price instead of inventing one", async () => {
    const detail = { id: "r3", name: "Conector de carga Galaxy A54", category: "Conector de carga", price: "89.00", estimatedTime: "1 h", modelId: null, quality: null, inventoryId: null, labourMinutes: null };
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/services/r3")) return new Response(JSON.stringify(detail));
      if (url.endsWith("/services/pricing")) return new Response(JSON.stringify({ labourPerHour: 30, partMarkupPct: 30, minMarginPct: 25, fixedCostPerRepair: 0 }));
      if (url.endsWith("/models") || url.endsWith("/brands") || url.endsWith("/inventory")) return new Response("[]");
      return new Response(JSON.stringify([{ ...CONNECTOR, model: null }]));
    });
    await show();
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Conector de carga general/ }));
    fireEvent.click(screen.getByRole("button", { name: "Editar Conector de carga Galaxy A54" }));
    await act(async () => {});
    const guide = within(screen.getByRole("form", { name: "Editar Conector de carga Galaxy A54" })).getByLabelText("Precio de mercado");
    expect(guide.textContent).toContain("Sin referencia de mercado para esta tarifa");
  });

  it("lets the owner change the pricing rule and counts the rates under the minimum", async () => {
    const RULE = { labourPerHour: 30, partMarkupPct: 30, minMarginPct: 25 };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/services/pricing"))
        return new Response(init?.method === "PUT" ? String(init.body) : JSON.stringify(RULE));
      return new Response(JSON.stringify([{ ...CONNECTOR, margin: { amount: 2, pct: 5, low: true } }]));
    });
    await show();
    screen.getByText(/1 tarifa con margen bajo/);
    expect(within(matrix()).getByText("margen bajo")).toBeTruthy();
    const form = screen.getByRole("form", { name: "Regla del precio sugerido" });
    fireEvent.change(within(form).getByRole("textbox", { name: /^Margen mínimo/ }), { target: { value: "30" } });
    fireEvent.change(within(form).getByRole("textbox", { name: /^Consumibles y gastos fijos/ }), { target: { value: "8" } });
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar la regla" }));
    });
    const put = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PUT");
    expect(JSON.parse(String((put?.[1] as RequestInit).body))).toEqual({
      labourPerHour: 30,
      partMarkupPct: 30,
      minMarginPct: 30,
      fixedCostPerRepair: 8,
    });
    screen.getByRole("status");
  });

  it("lets a partner change prices in the matrix itself (decision 08)", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "PATCH" ? new Response("{}") : new Response(JSON.stringify(ALL)),
    );
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Editar matriz" }));
    const field = screen.getByRole("textbox", { name: "Precio Batería Galaxy A54" }) as HTMLInputElement;
    expect(field.value).toBe("55,00");

    const battery = screen.getByRole("textbox", { name: "Precio Batería Galaxy A54" });
    fireEvent.change(battery, { target: { value: "abc" } });
    fireEvent.blur(battery);
    expect(screen.getByRole("alert").textContent).toBe("Precio no válido");
    expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === "PATCH")).toBe(false);

    fireEvent.change(battery, { target: { value: "59,90" } });
    await act(async () => {
      fireEvent.keyDown(battery, { key: "Enter" });
    });
    const patch = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PATCH");
    expect(String(patch?.[0])).toContain("/services/r1");
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toEqual({ price: 59.9 });

    // An untouched cell is not saved on leaving it; Esc puts the price back.
    const screenPrice = screen.getByRole("textbox", { name: "Precio Pantalla iPhone 13" });
    fireEvent.blur(screenPrice);
    fireEvent.change(screenPrice, { target: { value: "1" } });
    fireEvent.keyDown(screenPrice, { key: "Escape" });
    expect((screenPrice as HTMLInputElement).value).toBe("149,00");
    expect(fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "PATCH").length).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "Terminar edición" }));
    expect(within(matrix()).getByRole("button", { name: /^Batería Galaxy A54: 59,90/ })).toBeTruthy();
  });

  it("breaks the chosen price down for the owner: VAT, part, bench time, fixed costs and what is left", async () => {
    const breakdown = {
      price: 45,
      net: 37.19,
      vat: 7.81,
      part: { cost: 6.5, ref: "SM-A546-CON", from: "tarifa" as const },
      labour: { minutes: 30, perHour: 30, amount: 15 },
      fixed: 3,
      profit: 12.69,
      pct: 34,
      low: false,
    };
    await show([{ ...CONNECTOR, breakdown }]);
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Conector de carga/ }));
    const desglose = within(screen.getByRole("region", { name: "Tarifa elegida" })).getByLabelText("Desglose del precio");
    const text = desglose.textContent ?? "";
    expect(text).toContain("IVA 21 %−7,81\u00a0€");
    expect(text).toContain("Pieza SM-A546-CON (de la tarifa, sin IVA)−6,50\u00a0€");
    expect(text).toContain("Mano de obra (30 min a 30,00\u00a0€/h)−15,00\u00a0€");
    expect(text).toContain("Consumibles y gastos fijos−3,00\u00a0€");
    expect(text).toContain("Te queda (34 % del precio sin IVA)12,69\u00a0€");
  });

  it("shows the breakdown of one quality at a time, in its own card", async () => {
    const bd = (price: number, profit: number) => ({
      price,
      net: price / 1.21,
      vat: price - price / 1.21,
      part: null,
      labour: null,
      fixed: 0,
      profit,
      pct: 50,
      low: false,
    });
    await show([
      { ...COMPATIBLE, breakdown: bd(55, 10) },
      { ...ORIGINAL, breakdown: bd(79, 20) },
    ]);
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Batería Galaxy A54/ }));
    const chosen = screen.getByRole("region", { name: "Tarifa elegida" });
    within(chosen).getByRole("heading", { name: /Desglose del precio · Compatible/ });
    expect(within(chosen).getByLabelText("Desglose del precio · Compatible").textContent).toContain("10,00");
    fireEvent.click(within(within(chosen).getByRole("group", { name: "Calidad del desglose" })).getByRole("radio", { name: "Original" }));
    expect(within(chosen).getByLabelText("Desglose del precio · Original").textContent).toContain("20,00");
    expect(within(chosen).queryByLabelText("Desglose del precio · Compatible")).toBeNull();
  });

  it("says what is missing when a price has no part cost or bench time", () => {
    const lines = breakdownLines({ price: 20, net: 16.53, vat: 3.47, part: null, labour: null, fixed: 0, profit: 16.53, pct: 100, low: false });
    expect(lines.map((l) => l.label)).toEqual([
      "Precio al cliente (con IVA)",
      "IVA 21 %",
      "Precio sin IVA",
      "Pieza: sin coste guardado",
      "Mano de obra: sin minutos de trabajo",
      "Te queda (100 % del precio sin IVA)",
    ]);
  });

  it("does not offer editing to a partner store", async () => {
    role = "STORE_ADMIN";
    await show([CONNECTOR]);
    expect(screen.queryByRole("button", { name: "Editar matriz" })).toBeNull();
    fireEvent.click(within(matrix()).getByRole("button", { name: /^Conector de carga/ }));
    expect(screen.queryByRole("button", { name: /^Editar/ })).toBeNull();
  });
});
