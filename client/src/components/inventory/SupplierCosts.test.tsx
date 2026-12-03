import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SupplierCostsButton } from "./SupplierCostsButton";
import { costRunLine, type CostStatus } from "./supplierCosts";
import { supplierCostLine, bodyFor, emptyDraft, fromSupplier, type PartData } from "./partFormModel";

const RUN = {
  trigger: "manual" as const,
  startedAt: "2026-12-02T18:00:00.000Z",
  finishedAt: "2026-12-02T18:01:00.000Z",
  checked: 4,
  changed: 2,
  notFound: 1,
  ambiguous: 1,
  noPrice: 0,
  left: 0,
  problems: [],
};

describe("«Actualizar costes»", () => {
  const fetchMock = vi.fn();
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("says what the last run did", () => {
    expect(costRunLine({ running: false, run: null, parts: 3 })).toBeNull();
    expect(costRunLine({ running: true, run: RUN, parts: 3 })).toBe("Leyendo los precios del proveedor…");
    expect(costRunLine({ running: false, run: RUN, parts: 3 })).toMatch(
      /^Última vez \(.+\): 4 piezas consultadas, 2 precios cambiados, 2 por revisar\.$/,
    );
    const night: CostStatus = {
      running: false,
      parts: 3,
      run: { ...RUN, trigger: "nightly", checked: 1, changed: 0, notFound: 0, ambiguous: 0, left: 5, problems: ["Delta: sin sesión."] },
    };
    expect(costRunLine(night)).toMatch(/^Revisión nocturna \(.+\): 1 pieza consultada, 0 precios cambiados, 5 para la próxima\. Delta: sin sesión\.$/);
  });

  it("starts a run and shows how it goes", async () => {
    let running = false;
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        running = true;
        return json(RUN, 202);
      }
      return json({ running, run: running ? null : RUN, parts: 4 });
    });
    await act(async () => {
      render(<SupplierCostsButton />);
    });
    screen.getByText(/^Última vez/);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Actualizar costes" }));
    });
    expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/supplier-costs") && (i as RequestInit)?.method === "POST")).toBe(true);
    screen.getByText("Leyendo los precios del proveedor…");
  });

  it("cannot run without parts with a supplier reference", async () => {
    fetchMock.mockResolvedValue(json({ running: false, run: null, parts: 0 }));
    await act(async () => {
      render(<SupplierCostsButton />);
    });
    expect((screen.getByRole("button", { name: /Actualizar costes/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("the part's supplier reference", () => {
  const part = (extra: Partial<PartData>): PartData => ({
    id: "p1",
    sku: "PT",
    name: "Pantalla",
    description: null,
    category: null,
    brand: null,
    model: null,
    ubication: null,
    provider: "RPhone",
    stock: 0,
    minimalStock: 0,
    salesPrice: null,
    costPrice: null,
    ...extra,
  });

  it("says what was read for it", () => {
    expect(supplierCostLine(part({}))).toBeNull();
    expect(supplierCostLine(part({ supplierRef: "PT1705" }))).toBe(
      "Aún sin leer: «Actualizar costes» consultará su precio.",
    );
    expect(
      supplierCostLine(
        part({ supplierRef: "PT1705", supplierCost: "17.7686", supplierCostStatus: "OK", supplierCostAt: "2026-12-02T03:30:00Z" }),
      ),
    ).toMatch(/^En el proveedor: 17,77\s€ sin IVA \(leído el 02\/12\)\.$/);
    expect(supplierCostLine(part({ supplierRef: "3D001", supplierCost: "1", supplierCostStatus: "AMBIGUA" }))).toMatch(
      /^La referencia 3D001 tiene varios precios en el proveedor\. Último precio leído: 1,00\s€ sin IVA\.$/,
    );
  });

  it("is kept from the supplier's search and sent with the part", () => {
    const d = fromSupplier(emptyDraft(), { name: "Pantalla", ref: "PT1705", price: "17.7686" }, "RPhone");
    expect(d.supplierRef).toBe("PT1705");
    expect(bodyFor(d)).toMatchObject({ supplierRef: "PT1705", provider: "RPhone" });
    // Cleared on edit, it goes as null.
    expect(bodyFor({ ...d, supplierRef: "" }, part({ supplierRef: "PT1705" }))).toMatchObject({ supplierRef: null });
  });
});
