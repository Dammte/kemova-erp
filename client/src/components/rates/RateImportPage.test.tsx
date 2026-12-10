import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { RateImportPage } from "./RateImportPage";
import { changeCount, importRows, importSummary, type ImportResult } from "./rateImport";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const PREVIEW: ImportResult = {
  applied: false,
  rows: 3,
  newBrands: 0,
  newModels: 1,
  created: 1,
  updated: 1,
  unchanged: 1,
  hidden: 1,
  kept: 0,
  changes: [
    { line: 3, brand: "Apple", model: "iPhone 13", repair: "Pantalla", quality: "oled_flexible", from: null, to: 139 },
    { line: 2, brand: "Apple", model: "iPhone 13", repair: "Pantalla", quality: "compatible", from: 99, to: 89 },
  ],
  problems: [],
};
const WITH_ERROR: ImportResult = {
  ...PREVIEW,
  problems: [{ line: 7, message: "Precio «59.9»: usa coma decimal (59,90)" }],
};

const pick = async (name = "tarifas.csv") => {
  const file = new File(["marca;modelo;reparacion;precio\n"], name, { type: "text/csv" });
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Archivo CSV de tarifas"), { target: { files: [file] } });
  });
};
const step = () => screen.getByRole("list", { name: "Pasos de la importación" }).querySelector('[aria-current="step"]');

describe("rate import helpers", () => {
  it("sums up only what happens and counts what applying changes", () => {
    expect(importSummary(PREVIEW)).toBe(
      "3 tarifas en el archivo: 1 nuevas, 1 cambian, 1 sin cambios, 1 orientativas dejan de ofrecerse, 1 modelos nuevos.",
    );
    expect(changeCount(PREVIEW)).toBe(4);
  });

  it("lists the rows in file order, errors with how to fix them", () => {
    expect(importRows(WITH_ERROR).map((r) => [r.line, r.kind, r.todo])).toEqual([
      [2, "changed", "Se actualiza"],
      [3, "new", "Se añade"],
      [7, "error", "Precio «59.9»: usa coma decimal (59,90)"],
    ]);
  });
});

describe("RateImportPage", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    push.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("starts on «Elegir archivo» and cannot apply without a file", () => {
    render(<RateImportPage />);
    expect(step()?.textContent).toMatch(/Elegir archivo/);
    expect(screen.getByRole("button", { name: /Arrastra el archivo CSV/ })).toBeTruthy();
    expect((screen.getByRole("button", { name: /^Aplicar/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Elige un archivo")).toBeTruthy();
  });

  it("previews, then applies only when confirmed", async () => {
    fetchMock.mockResolvedValueOnce(json(PREVIEW)).mockResolvedValueOnce(json({ ...PREVIEW, applied: true }));
    render(<RateImportPage />);
    await pick();
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/services\/import$/);
    expect(step()?.textContent).toMatch(/Vista previa/);
    expect(screen.getByText(/tarifas\.csv/).parentElement?.textContent).toMatch(/3 filas leídas/);
    const rows = within(screen.getByRole("table", { name: "Cambios del archivo" })).getAllByRole("row");
    expect(rows[1].textContent).toMatch(/^2Pantalla · Apple iPhone 13 · Compatible99,00\s€ → 89,00\s€Se actualiza$/);
    expect(rows[2].textContent).toMatch(/^3Pantalla · Apple iPhone 13 · OLED flexiblenueva · 139,00\s€Se añade$/);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Aplicar 4 cambios" }));
    });
    expect(String(fetchMock.mock.calls[1][0])).toMatch(/\/services\/import\?apply=true$/);
    expect(step()?.textContent).toMatch(/Aplicar/);
    expect(screen.getByRole("heading", { name: "Tarifas actualizadas" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ver tarifas" }));
    expect(push).toHaveBeenCalledWith("/tarifas?vista=lista");
  });

  it("stops at the preview while a row has an error, and filters by kind", async () => {
    fetchMock.mockResolvedValueOnce(json(WITH_ERROR));
    render(<RateImportPage />);
    await pick();
    expect(screen.getByRole("alert").textContent).toMatch(/1 fila tiene un error/);
    const applyButton = screen.getByRole("button", { name: /Aplicar 4 cambios/ });
    expect((applyButton as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Corrige la fila con error")).toBeTruthy();
    fireEvent.click(applyButton);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Con error/ }));
    const rows = within(screen.getByRole("table", { name: "Cambios del archivo" })).getAllByRole("row");
    expect(rows).toHaveLength(2);
    expect(rows[1].textContent).toMatch(/^7errorPrecio «59\.9»: usa coma decimal \(59,90\)$/);

    fireEvent.click(screen.getByRole("button", { name: "Elegir otro archivo" }));
    expect(step()?.textContent).toMatch(/Elegir archivo/);
  });

  it("says why a file cannot be read and stays on the first step", async () => {
    fetchMock.mockResolvedValueOnce(json({ message: "Elige el archivo CSV de tarifas" }, 400));
    render(<RateImportPage />);
    await pick();
    expect(screen.getByRole("alert").textContent).toBe("Elige el archivo CSV de tarifas");
    expect(step()?.textContent).toMatch(/Elegir archivo/);
  });
});
