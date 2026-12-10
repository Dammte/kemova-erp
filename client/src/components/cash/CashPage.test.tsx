import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CashPage } from "./CashPage";
import {
  cashFileName,
  correctedNote,
  countDifferences,
  dayChip,
  dayExportRows,
  shiftDate,
  weekDayState,
  weekExportRows,
  weekLabel,
  type CashDay,
  type CashWeek,
} from "./cash";

const written: { book: { sheets: { sheet: { rows: unknown[][] }; name: string }[] }; name: string }[] = [];
vi.mock("xlsx", () => ({
  utils: {
    aoa_to_sheet: (rows: unknown[][]) => ({ rows }),
    book_new: () => ({ sheets: [] as unknown[] }),
    book_append_sheet: (book: { sheets: unknown[] }, sheet: unknown, name: string) => book.sheets.push({ sheet, name }),
  },
  writeFile: (book: (typeof written)[number]["book"], name: string) => written.push({ book, name }),
}));

let role: "SUPER_ADMIN" | "STORE_ADMIN" = "STORE_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "u1", role, storeId: "vc" } }) }));

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const DAY: CashDay = {
  store: { id: "vc", name: "Villarcayo", opensAt: "09:00", closesAt: "20:30" },
  date: "2026-10-30",
  status: "open",
  byMethod: {
    cash: { amount: "15.00", count: 2 },
    card: { amount: "129.00", count: 1 },
    bizum: { amount: "0.00", count: 0 },
    transfer: { amount: "0.00", count: 0 },
    other: { amount: "0.00", count: 0 },
  },
  total: "144.00",
  cash: { float: "100.00", charges: "35.00", refunds: "-20.00", manual: "-12.50", expected: "102.50" },
  count: null,
  movements: [
    {
      id: "p1",
      kind: "charge",
      at: "2026-10-29T20:20:00Z",
      offHours: true,
      method: "card",
      amount: "129.00",
      note: null,
      orderId: "o1",
      orderCode: "VC-0031",
      clientName: "Jon Arana",
      userName: "Marta Ibáñez",
      corrected: null,
    },
    {
      id: "p2",
      kind: "refund",
      at: "2026-10-30T10:30:00Z",
      offHours: false,
      method: "cash",
      amount: "-20.00",
      note: "Devolución del diagnóstico",
      orderId: "o2",
      orderCode: "VC-0029",
      clientName: "Marta Ruiz",
      userName: "Marta Ibáñez",
      corrected: null,
    },
    {
      id: "m1",
      kind: "out",
      at: "2026-10-30T11:10:00Z",
      offHours: false,
      method: "cash",
      amount: "-12.50",
      note: "Compra de adhesivo",
      orderId: null,
      orderCode: null,
      clientName: null,
      userName: "Marta Ibáñez",
      corrected: null,
    },
  ],
};

const zero = { cash: "0.00", card: "0.00", bizum: "0.00", transfer: "0.00", other: "0.00" };
const WEEK: CashWeek = {
  store: DAY.store,
  from: "2026-10-26",
  to: "2026-10-30",
  days: [
    { date: "2026-10-26", status: "closed", byMethod: { ...zero, cash: "35.00", card: "129.00" }, total: "164.00", manual: "0.00", movements: 2, counted: true, received: 2, delivered: 0 },
    { date: "2026-10-27", status: "closed", byMethod: zero, total: "0.00", manual: "0.00", movements: 0, counted: false, received: 1, delivered: 0 },
    { date: "2026-10-28", status: "closed", byMethod: { ...zero, cash: "-20.00" }, total: "-20.00", manual: "-12.50", movements: 2, counted: false, received: 0, delivered: 1 },
    { date: "2026-10-29", status: "closed", byMethod: zero, total: "0.00", manual: "0.00", movements: 0, counted: false, received: 3, delivered: 2 },
    { date: "2026-10-30", status: "open", byMethod: { ...zero, transfer: "50.00" }, total: "50.00", manual: "0.00", movements: 1, counted: false, received: 0, delivered: 1 },
  ],
  byMethod: { cash: "15.00", card: "129.00", bizum: "0.00", transfer: "50.00", other: "0.00" },
  total: "194.00",
  manual: "-12.50",
  received: 6,
  delivered: 4,
};

beforeEach(() => {
  role = "STORE_ADMIN";
  written.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => {
    if (url.startsWith("/api/cash/week")) return json(WEEK);
    if (url.startsWith("/api/cash/day?date=")) return json({ ...DAY, date: url.slice(-10), status: "closed", movements: [] });
    if (url.startsWith("/api/cash/day")) return json(DAY);
    if (url === "/api/cash/movements") return json({ id: "m2", date: DAY.date }, 201);
    if (url === "/api/cash/count") return json(DAY);
    return json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const plain = (lines: string[]) => lines.map((l) => l.replace(/\s/g, " "));

describe("cash helpers", () => {
  it("names the days and goes back in time", () => {
    expect(shiftDate("2026-11-01", 3)).toBe("2026-10-29");
    expect(dayChip("2026-10-30", "2026-10-30")).toBe("Hoy · vie 30/10");
    expect(dayChip("2026-10-29", "2026-10-30")).toBe("Jue 29/10");
  });

  it("explains count differences without judging", () => {
    expect(plain(countDifferences({ ...DAY, count: { cash: "101.00", terminal: "134.00", note: null, countedBy: null, countedAt: "" } }))).toEqual([
      "Faltan 1,50 € en efectivo.",
      "El datáfono marca 5,00 € más que los cobros con tarjeta.",
    ]);
    expect(plain(countDifferences({ ...DAY, count: { cash: "104.50", terminal: null, note: null, countedBy: null, countedAt: "" } }))).toEqual([
      "Sobran 2,00 € en efectivo.",
    ]);
  });
});

describe("CashPage", () => {
  it("shows the day's takings per method, the movements and the expected cash", async () => {
    render(<CashPage />);
    expect(await screen.findByText(/En curso · se cierra sola a las 20:30/)).toBeTruthy();
    const tiles = screen.getByLabelText("Cobrado por forma de pago");
    expect(within(tiles).getByText("144,00 €")).toBeTruthy();
    expect(within(tiles).getByText("129,00 €")).toBeTruthy();
    expect(screen.getByText(/Fuera de horario · cobrado el 29\/10 a las 21:20/)).toBeTruthy();
    expect(screen.getByText("Compra de adhesivo")).toBeTruthy();
    expect(screen.getByText("102,50 €")).toBeTruthy();
    // Only the store's own till: no store selector.
    expect(screen.queryByLabelText("Tienda")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Entradas y salidas · 1" }));
    expect(screen.queryByText("Jon Arana", { exact: false })).toBeNull();
  });

  it("records an exit only with amount and reason", async () => {
    render(<CashPage />);
    const button = await screen.findByRole("button", { name: "Anotar salida" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Escribe importe y motivo")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "12,5" } });
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Ferretería" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Anotar salida" }));
    });
    const call = fetchMock.mock.calls.find(([url]) => url === "/api/cash/movements");
    expect(JSON.parse(call?.[1].body as string)).toEqual({ kind: "out", amount: 12.5, reason: "Ferretería" });
    expect(await screen.findByText("Salida de 12,50 € anotada")).toBeTruthy();
  });

  it("counts an entry or exit in Finanzas only when marked, and only at Kemova's workshop", async () => {
    // A partner store's till never offers it.
    render(<CashPage />);
    await screen.findByRole("button", { name: "Anotar salida" });
    expect(screen.queryByText(/Cuenta en Finanzas/)).toBeNull();
    cleanup();

    const main: CashDay = { ...DAY, store: { ...DAY.store, isMain: true } };
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith("/api/cash/day")) return json(main);
      if (url === "/api/cash/movements") return json({ id: "m2", date: DAY.date }, 201);
      if (url === "/api/cash/movements/m1") return json({ id: "m1", inFinance: true });
      return json([]);
    });
    render(<CashPage />);
    await screen.findByRole("button", { name: "Anotar salida" });
    fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "15" } });
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Cable para el taller" } });
    fireEvent.click(screen.getByRole("switch", { name: "Cuenta en Finanzas", description: /gasto del negocio/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Anotar salida" }));
    });
    const post = fetchMock.mock.calls.find(([url]) => url === "/api/cash/movements");
    expect(JSON.parse(post?.[1].body as string)).toEqual({
      kind: "out",
      amount: 15,
      reason: "Cable para el taller",
      inFinance: true,
    });

    // An exit already written down is marked from its row.
    await act(async () => {
      fireEvent.click(
        screen.getAllByRole("switch", { name: "Cuenta en Finanzas" }).find((el) => !el.hasAttribute("aria-describedby"))!,
      );
    });
    const patch = fetchMock.mock.calls.find(([url]) => url === "/api/cash/movements/m1");
    expect(patch?.[1].method).toBe("PATCH");
    expect(JSON.parse(patch?.[1].body as string)).toEqual({ inFinance: true });
  });

  it("opens a closed day read-only", async () => {
    render(<CashPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Jue 29/10" }));
    expect(await screen.findByText(/no hubo cobros ni movimientos/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/cash/day?date=2026-10-29", expect.anything());
    expect(screen.queryByText("Entrada o salida")).toBeNull();
    expect(screen.queryByRole("button", { name: "Guardar recuento" })).toBeNull();
  });

  it("opens an older day typed in «Otra fecha»", async () => {
    render(<CashPage />);
    fireEvent.change(await screen.findByRole("textbox", { name: /Otra fecha/ }), { target: { value: "12/10/2026" } });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/cash/day?date=2026-10-12", expect.anything()),
    );
  });

  it("lets a partner pick the store", async () => {
    role = "SUPER_ADMIN";
    fetchMock.mockImplementation(async (url: string) =>
      url === "/api/stores" ? json([{ id: "mp", name: "Medina" }, { id: "vc", name: "Villarcayo" }]) : json(DAY),
    );
    render(<CashPage />);
    fireEvent.click(await screen.findByRole("combobox", { name: "Tienda" }));
    fireEvent.click(screen.getByRole("option", { name: "Villarcayo" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/cash/day?storeId=vc", expect.anything());
  });

  it("offers a retry when the day cannot be loaded", async () => {
    fetchMock.mockImplementation(async () => json({}, 500));
    render(<CashPage />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/No se han podido cargar los movimientos/);
  });

  it("sums the week per day and opens a day from it", async () => {
    expect(weekLabel("2026-10-26", "2026-11-01")).toBe("Semana del 26/10 al 01/11");
    expect(WEEK.days.map(weekDayState)).toEqual([
      "Cerrado · con recuento",
      "Sin movimientos",
      "Cerrado · sin recuento",
      "Sin movimientos",
      "En curso",
    ]);

    render(<CashPage />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Semana" }));
    });
    expect(fetchMock.mock.calls.map((c) => c[0])).toContain("/api/cash/week?date=2026-10-30");
    const week = screen.getByRole("region", { name: "Semana" });
    within(week).getByRole("heading", { name: "Semana del 26/10 al 30/10" });
    const total = within(week).getByRole("rowheader", { name: "Semana" }).parentElement!;
    expect(total.textContent).toMatch(/194,00\s€/);
    // Decision 09: the week's devices, which used to be the Panel's chart.
    const headers = within(week).getAllByRole("columnheader").map((h) => h.textContent);
    const col = (name: string) => headers.indexOf(name);
    const thursday = within(week).getByRole("button", { name: "Jue 29/10" }).closest("tr")!;
    expect(thursday.children[col("Equipos recibidos")].textContent).toBe("3");
    expect(thursday.children[col("Equipos entregados")].textContent).toBe("2");
    expect(total.children[col("Equipos recibidos")].textContent).toBe("6");
    expect(within(week).getByRole("button", { name: "Semana siguiente" }).hasAttribute("disabled")).toBe(true);

    await act(async () => {
      fireEvent.click(within(week).getByRole("button", { name: "Semana anterior" }));
    });
    expect(fetchMock.mock.calls.map((c) => c[0])).toContain("/api/cash/week?date=2026-10-19");

    await act(async () => {
      fireEvent.click(within(week).getByRole("button", { name: "Mié 28/10" }));
    });
    expect(screen.queryByRole("region", { name: "Semana" })).toBeNull();
    expect(fetchMock.mock.calls.map((c) => c[0])).toContain("/api/cash/day?date=2026-10-28");
  });
});

describe("Imprimir y exportar", () => {
  it("builds the day's sheet with the filter applied and the whole day's totals", () => {
    const rows = dayExportRows(DAY, "manual");
    expect(rows[0]).toEqual(["Hora", "Tipo", "Orden", "Cliente", "Nota", "Forma", "Usuario", "Importe (€)"]);
    expect(rows[1]).toEqual(["12:10", "Salida", "", "", "Compra de adhesivo", "Efectivo", "Marta Ibáñez", -12.5]);
    expect(rows[2]).toEqual([]);
    expect(rows.find((r) => r[0] === "Total cobrado")?.at(-1)).toBe(144);
    expect(rows.at(-1)).toEqual(["Efectivo esperado", "", "", "", "", "", "", 102.5]);
    // The charge of the day before, cashed after closing, shows its date.
    expect(dayExportRows(DAY, "charge")[1][0]).toBe("29/10 21:20");
  });

  it("builds the week's sheet with a row per day and the week", () => {
    const rows = weekExportRows(WEEK);
    expect(rows).toHaveLength(WEEK.days.length + 2);
    expect(rows[1]).toEqual(["26/10/2026", 35, 129, 0, 0, 0, 164, 0, "Cerrado · con recuento"]);
    expect(rows.at(-1)).toEqual(["Semana", 15, 129, 0, 50, 0, 194, -12.5, ""]);
  });

  it("names the files after the store, the day or week and the filter", () => {
    expect(cashFileName("Medina de Pomar", "2026-11-12", "day")).toBe("Caja_Medina de Pomar_2026-11-12.xlsx");
    expect(cashFileName("Tienda 1/B", "2026-11-12", "day", "manual")).toBe("Caja_Tienda 1B_2026-11-12_entradas-y-salidas.xlsx");
    expect(cashFileName("Villarcayo", "2026-11-09", "week")).toBe("Caja_Villarcayo_semana_2026-11-09.xlsx");
  });

  it("exports what the screen shows and prints the page", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    render(<CashPage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Devoluciones · 1" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Exportar a Excel" }));
    });
    expect(written).toHaveLength(1);
    expect(written[0].name).toBe("Caja_Villarcayo_2026-10-30_devoluciones.xlsx");
    expect(written[0].book.sheets[0].name).toBe("Caja 2026-10-30");
    expect(written[0].book.sheets[0].sheet.rows[1][1]).toBe("Devolución");
    expect(written[0].book.sheets[0].sheet.rows[2]).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Imprimir" }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Día de caja 30\/10\/2026 · solo devoluciones/)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Semana" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Exportar a Excel" }));
    });
    expect(written[1].name).toBe("Caja_Villarcayo_semana_2026-10-26.xlsx");
    expect(written[1].book.sheets[0].name).toBe("Semana del 26-10 al 30-10");
  });
});

describe("Corregir un día cerrado", () => {
  const CLOSED: CashDay = { ...DAY, date: "2026-10-29", status: "closed" };
  const FIXED: CashDay = {
    ...CLOSED,
    movements: CLOSED.movements.map((m) =>
      m.id === "p1"
        ? { ...m, method: "cash", corrected: { by: "Ana Rojo", at: "2026-11-01T10:00:00Z", before: "card", reason: "Pagó en efectivo" } }
        : m,
    ),
  };

  it("says what a corrected line was", () => {
    expect(correctedNote(FIXED.movements[0])).toBe("Corregido · Ana Rojo · antes Tarjeta");
    const exit = { ...DAY.movements[2], corrected: { by: null, at: "", before: "12.50", reason: "x" } };
    expect(correctedNote(exit)?.replace(/\s/g, " ")).toBe("Corregido · antes −12,50 €");
    expect(correctedNote(DAY.movements[0])).toBeNull();
  });

  it("lets a partner change the method of a closed day's charge, with a reason", async () => {
    role = "SUPER_ADMIN";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/cash/corrections") return json(FIXED, 201);
      if (url.startsWith("/api/cash/day?date=2026-10-29")) return json(CLOSED);
      if (url.startsWith("/api/cash/day")) return json(DAY);
      return json(init ? {} : []);
    });
    render(<CashPage />);
    // Not on the open day.
    await screen.findByText(/En curso/);
    expect(screen.queryByRole("button", { name: /^Corregir/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Jue 29/10" }));
    fireEvent.click(await screen.findByRole("button", { name: /Corregir cobro de 129,00/ }));
    const form = screen.getByRole("form", { name: "Corregir cobro" });
    expect(within(form).getByText("Elige la forma de pago correcta")).toBeTruthy();
    fireEvent.click(within(form).getByRole("radio", { name: "Efectivo" }));
    expect(within(form).getByText("Escribe el motivo")).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Motivo"), { target: { value: "Pagó en efectivo" } });
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Guardar corrección" }));
    });
    const call = fetchMock.mock.calls.find(([url]) => url === "/api/cash/corrections");
    expect(JSON.parse(call?.[1].body as string)).toEqual({ lineId: "p1", method: "cash", reason: "Pagó en efectivo" });
    expect(await screen.findByText("Corrección guardada")).toBeTruthy();
    expect(screen.getByText("Corregido · Ana Rojo · antes Tarjeta")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Corregir cobro" })).toBeNull();
  });

  it("asks for the amount of an exit and never shows the button to a store", async () => {
    role = "SUPER_ADMIN";
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith("/api/cash/day?date=") ? json(CLOSED) : url.startsWith("/api/cash/day") ? json(DAY) : json([]),
    );
    render(<CashPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Jue 29/10" }));
    fireEvent.click(await screen.findByRole("button", { name: /Corregir salida de/ }));
    const form = screen.getByRole("form", { name: "Corregir salida" });
    expect((within(form).getByLabelText("Importe correcto") as HTMLInputElement).value).toBe("12,50");
    fireEvent.click(within(form).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("form", { name: "Corregir salida" })).toBeNull();
    cleanup();

    role = "STORE_ADMIN";
    render(<CashPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Jue 29/10" }));
    await screen.findByText(/Cerrado automáticamente/);
    expect(screen.queryByRole("button", { name: /^Corregir/ })).toBeNull();
  });
});
