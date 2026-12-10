import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TodayPage } from "./TodayPage";
import { ago, expiresIn, longDate, versusLastWeek, type TodaySummary } from "./today";

let role: "SUPER_ADMIN" | "STORE_ADMIN" = "SUPER_ADMIN";
let backup: { lastExportAt: string | null; by: string | null } = { lastExportAt: new Date().toISOString(), by: "Ana" };
vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "u1", role, storeId: null } }) }));

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const SUMMARY: TodaySummary = {
  date: "2026-10-29",
  counts: {
    received: 6,
    receivedLastWeek: 4,
    inProgress: 12,
    inProgressUrgent: 3,
    waitingParts: 3,
    waitingPartsLate: 1,
    ready: 5,
    readyNotNotified: 0,
    collectedToday: "612.00",
    pendingBalance: "1284.50",
  },
  toNotify: { total: 0, rows: [] },
  lateParts: { total: 1, rows: [{ id: "o9", code: "MP-0129", clientName: "Rubén Castro", model: "Galaxy A54", days: 9 }] },
  uncollected: {
    total: 1,
    rows: [{ id: "o8", code: "MP-0088", clientName: "Raúl Ortiz", phone: "611 222 333", model: "iPhone 11", days: 44, balance: "59.00", notices: 2 }],
  },
  expiringQuotes: { total: 0, rows: [] },
  lowStock: { total: 1, rows: [{ id: "i1", sku: "PAN-IP13", name: "Pantalla iPhone 13", stock: 0, minimalStock: 2 }] },
};

beforeEach(() => {
  role = "SUPER_ADMIN";
  backup = { lastExportAt: new Date().toISOString(), by: "Ana" };
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => {
    if (url === "/api/stores") return json([{ id: "mp", name: "Medina" }, { id: "vc", name: "Villarcayo" }]);
    if (url.startsWith("/api/today")) return json(SUMMARY);
    if (url === "/api/backup/status") return json(backup);
    return json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("today helpers", () => {
  it("compares with the same weekday and writes the date", () => {
    expect(versusLastWeek(6, 4, "2026-10-29")).toBe("2 más que el jueves pasado");
    expect(versusLastWeek(2, 2, "2026-10-29")).toBe("Igual que el jueves pasado");
    expect(versusLastWeek(1, 3, "2026-10-29")).toBe("2 menos que el jueves pasado");
    expect(longDate("2026-10-29")).toBe("Jueves, 29/10/2026");
    expect([ago(0), ago(1), ago(3)]).toEqual(["hoy", "ayer", "hace 3 días"]);
    expect([expiresIn(0), expiresIn(1), expiresIn(4)]).toEqual(["Caduca hoy", "Caduca mañana", "Caduca en 4 días"]);
  });
});

describe("TodayPage", () => {
  it("shows the day's figures and the lists to deal with", async () => {
    render(<TodayPage />);
    await act(async () => {});
    screen.getByText("Jueves, 29/10/2026 · Todas las tiendas");
    expect(screen.getByRole("link", { name: "Nueva orden" }).getAttribute("href")).toBe("/ordenes/nueva");
    const stats = screen.getByRole("region", { name: "Cifras de hoy" });
    expect(within(stats).getByText("Recibidas hoy").nextSibling?.textContent).toBe("6");
    within(stats).getByText("2 más que el jueves pasado");
    within(stats).getByText("Todas avisadas");
    expect(within(stats).getByText("Cobrado hoy").nextSibling?.textContent).toMatch(/^612,00\s€$/);
    // Each figure opens the list behind it.
    const link = (label: string) => within(stats).getByText(label).closest("a")?.getAttribute("href");
    expect(link("Recibidas hoy")).toBe("/ordenes?tab=all");
    expect(link("En progreso")).toBe("/ordenes?tab=en_progreso");
    expect(link("Pendientes de piezas")).toBe("/ordenes?tab=pendiente_piezas");
    expect(link("Listas para recoger")).toBe("/ordenes?tab=finalizado");
    expect(link("Cobrado hoy")).toBe("/dinero");
    expect(link("Pendiente de cobro")).toBe("/ordenes?vista=debt");
    expect(screen.queryByRole("region", { name: /Abiertas por estado/ })).toBeNull();

    // Empty cards are left out (design R5 5.6).
    expect(screen.queryByRole("region", { name: /Para avisar/ })).toBeNull();
    const parts = screen.getByRole("region", { name: /Esperando pieza/ });
    within(parts).getByText("9 días esperando");
    within(parts).getByText("Rubén Castro · Galaxy A54");
    expect(within(parts).getByRole("link", { name: "MP-0129" }).getAttribute("href")).toBe("/ordenes?orden=o9");
    const uncollected = screen.getByRole("region", { name: /Sin recoger/ });
    within(uncollected).getByText(/^Raúl Ortiz · iPhone 11 · debe 59,00\s€$/);
    within(uncollected).getByText("2 avisos enviados");
    expect(within(uncollected).getByRole("link", { name: "Llamar" }).getAttribute("href")).toBe("tel:611222333");
    const stock = screen.getByRole("region", { name: /Stock bajo/ });
    within(stock).getByText("Agotado");
    within(stock).getByText("Pantalla iPhone 13 · mínimo 2");
    within(stock).getByText("solo tú");
  });

  it("puts the day's appointments first, in two or three lines (Daniel, 2026-12-06; design R5 5.6)", async () => {
    const at = (d: number, h: number, m = 0) => new Date(2026, 9, 29 + d, h, m).toISOString();
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith("/api/today"))
        return json({
          ...SUMMARY,
          appointments: {
            total: 3,
            rows: [
              { id: "a1", code: "MP-0140", clientName: "Irene Gil", phone: "611 222 333", model: "iPhone 13", status: "pendiente_cliente", at: at(-2, 10), note: null, dayOffset: -2 },
              { id: "a2", code: "MP-0141", clientName: "Luis Sanz", phone: null, model: null, status: "pendiente_cliente", at: at(0, 17, 30), note: "Viene con la factura", dayOffset: 0 },
              { id: "a3", code: "MP-0142", clientName: "Ana Ruiz", phone: null, model: null, status: "en_progreso", at: at(1, 0), note: null, dayOffset: 1 },
            ],
          },
        });
      return json([]);
    });
    render(<TodayPage />);
    await act(async () => {});
    const card = screen.getByRole("region", { name: /Citas de hoy y mañana/ });
    const rows = within(card).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Hace 2 días · no ha venido · MP-0140AvisarIrene Gil · iPhone 13",
      "Hoy · 17:30 · MP-0141Ver ordenLuis SanzViene con la factura",
      "Mañana · todo el día · MP-0142Ver ordenAna Ruiz",
    ]);
    // A missed appointment is chased on WhatsApp.
    expect(within(rows[0]).getByRole("link", { name: "Avisar" }).getAttribute("href")).toBe("https://wa.me/34611222333");
    expect(within(rows[1]).getByRole("link", { name: "MP-0141" }).getAttribute("href")).toBe("/ordenes?orden=a2");
    expect(within(card).getAllByRole("link", { name: "Ver orden" })[0].getAttribute("href")).toBe("/ordenes?orden=a2");
  });

  it("shows no appointments card when there are none", async () => {
    render(<TodayPage />);
    await act(async () => {});
    expect(screen.queryByRole("region", { name: /Citas de hoy/ })).toBeNull();
  });

  it("lets a partner look at one store", async () => {
    render(<TodayPage />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("combobox", { name: "Tienda" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("option", { name: "Villarcayo" }));
    });
    expect(fetchMock.mock.calls.map((c) => c[0])).toContain("/api/today?storeId=vc");
  });

  it("offers a retry when the panel does not load", async () => {
    role = "STORE_ADMIN";
    fetchMock.mockImplementation(async () => json({}, 500));
    render(<TodayPage />);
    await act(async () => {});
    screen.getByText(/No se ha podido cargar el panel/);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("shows a store what it is owed but not the day's takings", async () => {
    role = "STORE_ADMIN";
    render(<TodayPage />);
    await act(async () => {});
    const stats = screen.getByRole("region", { name: "Cifras de hoy" });
    expect(within(stats).queryByText("Cobrado hoy")).toBeNull();
    within(stats).getByText("Pendiente de cobro");
  });

  it("warns the partners when the last backup is over 7 days old, and only then", async () => {
    render(<TodayPage />);
    await act(async () => {});
    expect(screen.queryByRole("note", { name: "Copia de seguridad" })).toBeNull();
    cleanup();

    backup = { lastExportAt: new Date(Date.now() - 9 * 24 * 3600 * 1000).toISOString(), by: "Ana" };
    render(<TodayPage />);
    await act(async () => {});
    const note = screen.getByRole("note", { name: "Copia de seguridad" });
    expect(note.textContent).toContain("Hace 9 días que no se hace una copia de seguridad");
    expect(screen.getByRole("link", { name: "Hacer copia" }).getAttribute("href")).toBe("/copia-seguridad");
  });

  it("does not ask a store about backups", async () => {
    role = "STORE_ADMIN";
    backup = { lastExportAt: null, by: null };
    render(<TodayPage />);
    await act(async () => {});
    expect(screen.queryByRole("note", { name: "Copia de seguridad" })).toBeNull();
    expect(fetchMock.mock.calls.map((c) => c[0])).not.toContain("/api/backup/status");
  });

  it("lists the quotes about to lapse, and leaves the card out when there are none", async () => {
    render(<TodayPage />);
    await act(async () => {});
    expect(screen.queryByRole("region", { name: /Presupuestos por caducar/ })).toBeNull();
    cleanup();

    const expiring = {
      total: 2,
      rows: [
        { id: "q1", code: "PMP-0012", clientName: "Aitor Etxeberria", validUntil: "2026-10-30", daysLeft: 1 },
        { id: "q2", code: "PMP-0015", clientName: "Lucía Pardo", validUntil: "2026-11-02", daysLeft: 4 },
      ],
    };
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith("/api/today") ? json({ ...SUMMARY, expiringQuotes: expiring }) : json([]),
    );
    render(<TodayPage />);
    await act(async () => {});
    const card = screen.getByRole("region", { name: /Presupuestos por caducar/ });
    within(card).getByText("Aitor Etxeberria", { selector: "p" });
    within(card).getByText("Caduca mañana");
    within(card).getByText("Caduca en 4 días");
    expect(within(card).getAllByRole("link", { name: "Ver presupuesto" })[0].getAttribute("href")).toBe(
      "/presupuestos?presupuesto=q1",
    );
    expect(within(card).getByRole("link", { name: "Ver presupuestos" }).getAttribute("href")).toBe("/presupuestos");
  });

  it("lists the shipments to receive and, for the partners, the supplier orders", async () => {
    const incoming = {
      total: 1,
      rows: [{ id: "e14", code: "ENV-0014", fromStore: "Villarcayo", devices: 4, sentAt: "2026-10-28T10:00:00Z" }],
    };
    const supplierOrders = {
      total: 1,
      rows: [{ id: "p1", reference: "KQWERTY", supplier: "RPhone B2B", lines: 3, amount: "293.60", supplierStatus: "Enviado" }],
    };
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith("/api/today") ? json({ ...SUMMARY, incoming, supplierOrders }) : json([]),
    );
    render(<TodayPage />);
    await act(async () => {});
    const shipments = screen.getByRole("region", { name: /Por recibir de tiendas/ });
    within(shipments).getByText("Villarcayo · 4 equipos");
    within(shipments).getByText("Salió el 28/10");
    expect(within(shipments).getByRole("link", { name: "Recibir" }).getAttribute("href")).toBe("/envios?envio=e14");
    const orders = screen.getByRole("region", { name: /Pedidos al proveedor por recibir/ });
    within(orders).getByText(/^RPhone B2B · 3 líneas · 293,60\s€$/);
    within(orders).getByText("Enviado");
    expect(within(orders).getByRole("link", { name: "Revisar y recibir" }).getAttribute("href")).toBe(
      "/proveedores/pedidos?pedido=p1",
    );
    cleanup();

    // Envíos is hidden from the stores for now (Daniel, 2026-12-03): no card.
    role = "STORE_ADMIN";
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith("/api/today")
        ? json({ ...SUMMARY, incoming: { ...incoming, rows: [{ ...incoming.rows[0], fromStore: "Medina de Pomar" }] }, supplierOrders: null })
        : json([]),
    );
    render(<TodayPage />);
    await act(async () => {});
    expect(screen.queryByRole("region", { name: /Por recibir/ })).toBeNull();
    expect(screen.queryByRole("region", { name: /Pedidos al proveedor/ })).toBeNull();
  });

  it("puts a store's unread important notes first, and «Leída» takes one off (Daniel, 2026-12-10)", async () => {
    const storeNotes = {
      total: 2,
      rows: [
        { id: 7, orderId: "o7", code: "VC-0007", store: "Villarcayo", author: "Lucía", type: "urgent", content: "El cliente viene a las 17:00", createdAt: new Date().toISOString() },
        { id: 5, orderId: "o5", code: "VC-0005", store: "Villarcayo", author: null, type: "important", content: "Revisar la pantalla", createdAt: "2026-10-27T10:00:00Z" },
      ],
    };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/today")) return json({ ...SUMMARY, storeNotes });
      if (url.endsWith("/review")) return json({ id: 7, reviewedAt: "2026-10-29T10:00:00Z" }, 201);
      return json(init ? {} : []);
    });
    render(<TodayPage />);
    await act(async () => {});
    const card = screen.getByRole("region", { name: /Notas de tiendas por leer/ });
    expect(document.querySelector("section[aria-labelledby^=\"card-\"]")).toBe(card);
    within(card).getByText("Urgente · hoy");
    within(card).getByText("El cliente viene a las 17:00");
    within(card).getByText("Villarcayo · Lucía");
    expect(within(card).getByRole("link", { name: "VC-0007" }).getAttribute("href")).toBe("/ordenes?orden=o7");
    await act(async () => {
      fireEvent.click(within(card).getAllByRole("button", { name: "Leída" })[0]);
    });
    const post = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/review"));
    expect(post?.[0]).toBe("/api/service-orders/o7/sticky-notes/7/review");
    expect((post?.[1] as RequestInit).method).toBe("POST");
    expect(within(card).queryByText("El cliente viene a las 17:00")).toBeNull();
    within(card).getByText("Revisar la pantalla");
  });

  it("says all is done when every list is empty", async () => {
    role = "STORE_ADMIN";
    const none = { total: 0, rows: [] };
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith("/api/today")
        ? json({ ...SUMMARY, lateParts: none, uncollected: none, lowStock: null, supplierOrders: null })
        : json([]),
    );
    render(<TodayPage />);
    await act(async () => {});
    screen.getByText("Todo al día. No hay nada pendiente para hoy.");
    expect(screen.queryByRole("region", { name: /Esperando pieza/ })).toBeNull();
  });
});
