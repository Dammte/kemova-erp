import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { RateImport, importSummary, type ImportResult } from "./RateImport";

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const PREVIEW: ImportResult = {
  applied: false,
  rows: 3,
  newBrands: 0,
  newModels: 1,
  created: 2,
  updated: 1,
  unchanged: 0,
  hidden: 1,
  kept: 0,
  changes: [
    { line: 2, brand: "Apple", model: "iPhone 13", repair: "Pantalla", quality: "compatible", from: 99, to: 89 },
    { line: 3, brand: "Apple", model: "iPhone 13", repair: "Pantalla", quality: "oled_flexible", from: null, to: 139 },
  ],
  problems: [],
};

describe("RateImport", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const pick = async (name = "tarifas.csv") => {
    const file = new File(["marca;modelo;reparacion;precio\n"], name, { type: "text/csv" });
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Archivo CSV de tarifas"), { target: { files: [file] } });
    });
  };

  it("sums up only what happens", () => {
    expect(importSummary(PREVIEW)).toBe(
      "3 tarifas en el archivo: 2 nuevas, 1 cambian, 1 orientativas dejan de ofrecerse, 1 modelos nuevos.",
    );
  });

  it("shows what the file would change, and loads it only when confirmed", async () => {
    const onImported = vi.fn();
    fetchMock.mockResolvedValueOnce(json(PREVIEW)).mockResolvedValueOnce(json({ ...PREVIEW, applied: true }));
    render(<RateImport onImported={onImported} />);
    await pick();
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/services\/import$/);
    const region = screen.getByRole("region", { name: "Vista previa de la importación" });
    const rows = within(region).getAllByRole("row").map((r) => r.textContent);
    expect(rows[1]).toMatch(/Apple iPhone 13Pantalla · Compatible99,00\s€89,00\s€/);
    expect(rows[2]).toMatch(/Pantalla · OLED flexibleNueva139,00\s€/);
    expect(onImported).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(within(region).getByRole("button", { name: "Importar 3 tarifas" }));
    });
    expect(String(fetchMock.mock.calls[1][0])).toMatch(/\/services\/import\?apply=true$/);
    expect(onImported).toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toMatch(/^Importado\. 3 tarifas en el archivo/);
  });

  it("lists the rows with problems and offers no import", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ ...PREVIEW, problems: [{ line: 7, message: "Calidad desconocida: «china»" }] }),
    );
    render(<RateImport onImported={() => {}} />);
    await pick();
    expect(screen.getByRole("alert").textContent).toMatch(/1 fila tiene un problema/);
    expect(screen.getByText("Fila 7: Calidad desconocida: «china»")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Importar \d/ })).toBeNull();
  });

  it("says why a file cannot be read", async () => {
    fetchMock.mockResolvedValueOnce(json({ message: "Elige el archivo CSV de tarifas" }, 400));
    render(<RateImport onImported={() => {}} />);
    await pick();
    expect(screen.getByRole("status").textContent).toBe("Elige el archivo CSV de tarifas");
  });
});
