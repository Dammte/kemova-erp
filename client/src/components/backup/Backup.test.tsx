import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { SessionUser } from "@/components/auth/AuthProvider";
import { BackupPage } from "./BackupPage";
import {
  backupFileName,
  cell,
  daysSince,
  isStale,
  sheetRows,
  type BackupExport,
} from "./backup";
import { clientSheet, orderSheet, storeFileName, type StoreExport } from "./storeExport";

let user: SessionUser;
vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({ user }),
}));
const writeFile = vi.fn();
vi.mock("xlsx", () => ({
  utils: {
    aoa_to_sheet: (rows: unknown[][]) => ({ rows }),
    book_new: () => ({ sheets: [] as unknown[] }),
    book_append_sheet: (
      book: { sheets: unknown[] },
      sheet: unknown,
      name: string,
    ) => book.sheets.push({ sheet, name }),
  },
  writeFile: (...args: unknown[]) => writeFile(...args),
}));

const SUPER: SessionUser = {
  id: "u1",
  email: "ana@kemova.es",
  fullName: "Ana Rojo",
  role: "SUPER_ADMIN",
  storeId: null,
  mustChangePassword: false,
};
const EXPORT: BackupExport = {
  exportedAt: "2026-11-01T23:30:00Z",
  tables: [
    {
      name: "service_orders",
      columns: ["code", "reportedFaults", "total"],
      rows: [{ code: "MP-0001", reportedFaults: ["battery"], total: "59.00" }],
    },
    {
      name: "client",
      columns: ["firstName", "phoneNumber"],
      rows: [{ firstName: "Iker", phoneNumber: null }],
    },
  ],
};

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
let last: { lastExportAt: string | null; by: string | null };

beforeEach(() => {
  user = SUPER;
  last = { lastExportAt: null, by: null };
  writeFile.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/backup/export" && init?.method === "POST") {
      last = { lastExportAt: EXPORT.exportedAt, by: "Ana Rojo" };
      return json(EXPORT);
    }
    return json(last);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function show() {
  render(<BackupPage />);
  await act(async () => {});
}

describe("BackupPage", () => {
  it("warns when no copy was ever made", async () => {
    await show();
    screen.getByText("Aún no se ha hecho ninguna copia.");
    expect(
      screen.getByRole("region", { name: "Última copia" }).className,
    ).toMatch(/stale/);
  });

  it("exports every table to one Excel, a sheet per table, then shows the new date", async () => {
    await show();
    fireEvent.click(
      screen.getByRole("button", { name: "Exportar todos los datos" }),
    );
    await act(async () => {});
    await act(async () => {});
    expect(writeFile).toHaveBeenCalledTimes(1);
    const [book, name] = writeFile.mock.calls[0];
    expect(name).toBe("Kemova_copia_2026-11-02.xlsx");
    expect(book.sheets.map((s: { name: string }) => s.name)).toEqual([
      "service_orders",
      "client",
    ]);
    expect(screen.getByRole("status").textContent).toBe(
      "Descargado Kemova_copia_2026-11-02.xlsx: 2 tablas y 2 registros. Guárdalo fuera de este ordenador.",
    );
    expect(
      screen.getByRole("region", { name: "Última copia" }).textContent,
    ).toMatch(/por Ana Rojo/);
  });

  it("says when the export fails and keeps the button", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? json({ message: "Algo falló" }, 500)
        : json(last),
    );
    await show();
    fireEvent.click(
      screen.getByRole("button", { name: "Exportar todos los datos" }),
    );
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toBe("Algo falló");
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("a store downloads only its orders and clients, in two sheets", async () => {
    user = { ...SUPER, role: "STORE_ADMIN", storeId: "s2" };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url === "/api/backup/store-export" && init?.method === "POST"
        ? json(STORE)
        : json({ message: "no" }, 403),
    );
    await show();
    screen.getByRole("heading", { name: "Exportar datos" });
    expect(screen.queryByText("Exportar todos los datos")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Descargar Excel" }));
    await act(async () => {});
    await act(async () => {});
    const [book, name] = writeFile.mock.calls[0];
    expect(name).toBe("Kemova_Medina de Pomar_2026-12-03.xlsx");
    expect(book.sheets.map((s: { name: string }) => s.name)).toEqual(["Órdenes", "Clientes"]);
    expect(screen.getByRole("status").textContent).toBe(
      "Descargado Kemova_Medina de Pomar_2026-12-03.xlsx: 1 órdenes y 1 clientes.",
    );
  });
});

const STORE: StoreExport = {
  storeName: "Medina de Pomar",
  exportedAt: "2026-12-03T10:00:00Z",
  orders: [
    {
      code: "MP-0007",
      createdAt: "2026-12-01T09:15:00Z",
      status: "entregado",
      workshopStatus: "repaired",
      clientName: "Iker Sáez",
      clientPhone: "611000111",
      clientDni: "12345678Z",
      deviceType: "movil",
      deviceBrand: "Apple",
      deviceModel: "iPhone 12",
      deviceImei: null,
      reportedFaults: ["battery", "camera"],
      faultNotes: null,
      workDone: "Cambio de batería",
      totalPrice: "59.90",
      amountPaid: "59.90",
      balance: "0.00",
      paymentStatus: "paid",
      finishedAt: null,
      deliveredAt: "2026-12-02T17:00:00Z",
    },
  ],
  clients: [
    {
      firstName: "Iker",
      lastName: "Sáez",
      dniType: "NIE",
      dni: "X1234567L",
      phoneNumber: "611000111",
      email: null,
      address: null,
      postalCode: null,
      city: "Medina de Pomar",
      observations: null,
      createdAt: "2026-12-01T09:15:00Z",
    },
  ],
};

describe("storeExport", () => {
  it("names things as the screens do, with amounts as numbers", () => {
    const [head, row] = orderSheet(STORE.orders);
    expect(head).toHaveLength(row.length);
    expect(row[0]).toBe("MP-0007");
    expect(row[1]).toMatch(/^01\/12\/2026 \d\d:15$/);
    expect(row[2]).toBe("Entregado");
    expect(row[3]).toBe("Reparado");
    expect(orderSheet([{ ...STORE.orders[0], workshopStatus: null }])[1][3]).toBeNull();
    expect(row[11]).toBe("Batería, Cámara");
    expect(row.slice(14, 18)).toEqual([59.9, 59.9, 0, "Pagado"]);
    expect(row[18]).toBeNull();
    const [cHead, client] = clientSheet(STORE.clients);
    expect(cHead).toHaveLength(client.length);
    expect(client.slice(0, 4)).toEqual(["Iker", "Sáez", "NIE", "X1234567L"]);
    expect(storeFileName({ ...STORE, storeName: "Tienda 1/B", exportedAt: "2026-12-03T23:30:00Z" })).toBe(
      "Kemova_Tienda 1B_2026-12-04.xlsx",
    );
  });
});

describe("backup", () => {
  it("turns database values into cells", () => {
    expect(sheetRows(EXPORT.tables[0])).toEqual([
      ["code", "reportedFaults", "total"],
      ["MP-0001", '["battery"]', "59.00"],
    ]);
    expect(cell(undefined)).toBeNull();
    expect(cell(3)).toBe(3);
    expect(cell({ a: 1 })).toBe('{"a":1}');
    expect(cell("x".repeat(40000))).toHaveLength(32767);
  });

  it("knows when the last copy is too old", () => {
    const now = Date.parse("2026-11-10T12:00:00Z");
    expect(daysSince(null, now)).toBeNull();
    expect(daysSince("2026-11-03T12:00:00Z", now)).toBe(7);
    expect(
      isStale({ lastExportAt: "2026-11-03T12:00:00Z", by: null }, now),
    ).toBe(false);
    expect(
      isStale({ lastExportAt: "2026-11-02T11:00:00Z", by: null }, now),
    ).toBe(true);
    expect(isStale({ lastExportAt: null, by: null }, now)).toBe(true);
    expect(backupFileName("2026-10-31T23:30:00Z")).toBe(
      "Kemova_copia_2026-11-01.xlsx",
    );
  });
});

describe("BackupReminder", () => {
  it("words the warning for a missing or an old copy", async () => {
    const { reminderText } = await import("./BackupReminder");
    const now = Date.parse("2026-11-10T12:00:00Z");
    expect(reminderText({ lastExportAt: null, by: null }, now)).toBe(
      "Aún no se ha hecho ninguna copia de seguridad de los datos.",
    );
    expect(
      reminderText({ lastExportAt: "2026-11-01T12:00:00Z", by: null }, now),
    ).toBe(
      "Hace 9 días que no se hace una copia de seguridad (se recomienda cada 7).",
    );
  });
});
