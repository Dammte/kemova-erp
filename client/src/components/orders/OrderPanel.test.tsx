import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import OrderPanel from "./OrderPanel";
import { canQuote, shopDays, whatsappHref, type OrderDetail, type OrderNote, type OrderPayment } from "./orderDetail";
import { sortNotes } from "./OrderNotes";
import { lastMethod } from "./CancelForm";
import { accessoryList } from "./DeliverForm";

const ORDER: OrderDetail = {
  id: "o1",
  code: "MP-0142",
  status: "en_progreso",
  priority: "high",
  createdAt: "2026-10-29T09:57:00Z",
  finishedAt: null,
  deliveredAt: null,
  reportedFaults: ["broken_screen"],
  faultNotes: null,
  physicalCondition: "Rayas en el marco",
  accessories: "Funda",
  observations: null,
  totalPrice: "149.00",
  amountPaid: "59.00",
  balance: "90.00",
  paymentStatus: "paid_partial",
  cancelReason: null,
  workDone: null,
  warrantyOfId: null,
  client: {
    id: "c1",
    firstName: "Lucía",
    lastName: "Fernández",
    dniType: "NIF",
    dni: "12345678Z",
    email: "lucia@correo.es",
    phoneNumber: "612 345 678",
    preferredContact: "PHONE",
  },
  device: {
    id: "d1",
    type: "movil",
    brand: "Apple",
    model: "iPhone 13",
    imei: "356789104521337",
    unlockSecretType: "CODE",
  },
  lines: [{ id: "l1", kind: "service", description: "Cambio de pantalla", unitPrice: "149.00", quantity: 1 }],
  serviceHistory: [
    { id: "h1", action: "created", description: "Orden creada", performedAt: "2026-10-29T09:57:00Z" },
  ],
};

const PAYMENTS = [
  {
    id: "p1",
    kind: "charge",
    amount: "79.00",
    method: "card",
    note: null,
    createdAt: "2026-10-29T09:58:00Z",
    createdBy: { id: "u1", fullName: "Ana Rojo" },
  },
  {
    id: "p2",
    kind: "refund",
    amount: "20.00",
    method: "card",
    note: "Funda devuelta",
    createdAt: "2026-10-29T10:30:00Z",
    createdBy: null,
  },
];

const NOTES = [
  {
    id: 1,
    content: "No restaurar sin llamar",
    type: "important",
    createdAt: "2026-10-29T09:58:00Z",
    createdBy: { id: "u1", fullName: "Ana Rojo" },
  },
];

let role: "SUPER_ADMIN" | "STORE_ADMIN" = "STORE_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({ user: { id: "u1", role } }),
}));

const INVENTORY = [
  { id: "i1", sku: "SCR-IP13", name: "Pantalla iPhone 13", stock: 3 },
  { id: "i2", sku: "BAT-A54", name: "Batería Galaxy A54", stock: 0 },
];

const fetchMock = vi.fn();
const onClose = vi.fn();
const onChanged = vi.fn();

function serve(overrides: Record<string, Response> = {}) {
  fetchMock.mockImplementation(async (url: string) => {
    if (overrides[url]) return overrides[url];
    if (url.endsWith("/payments")) return new Response(JSON.stringify(PAYMENTS));
    if (url.endsWith("/sticky-notes")) return new Response(JSON.stringify(NOTES));
    if (url.endsWith("/unlock-secret")) return new Response(JSON.stringify({ type: "CODE", value: "4321" }));
    if (url.endsWith("/inventory")) return new Response(JSON.stringify(INVENTORY));
    return new Response(JSON.stringify(ORDER));
  });
}

beforeEach(() => {
  onClose.mockReset();
  onChanged.mockReset();
  role = "STORE_ADMIN";
  fetchMock.mockReset();
  serve();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(order?: Partial<OrderDetail>) {
  if (order) serve({ "/api/service-orders/o1": new Response(JSON.stringify({ ...ORDER, ...order })) });
  render(
    <OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />,
  );
  await act(async () => {});
}

const tab = (name: string | RegExp) => fireEvent.click(screen.getByRole("tab", { name }));
const more = () => fireEvent.click(screen.getByRole("button", { name: "Más acciones" }));
/** The buttons and links on the action bar, in order, without what «Más» holds. */
const bar = () =>
  Array.from(
    screen
      .getByRole("region", { name: "Acciones de la orden" })
      .querySelectorAll(":scope > div > button, :scope > div > a, :scope > div > span > button, :scope > div > div > button[aria-label='Más acciones']"),
  ).map((b) => b.textContent);
const charge = () => {
  more();
  fireEvent.click(screen.getByRole("button", { name: "Cobrar" }));
};
const NOTES_TAB = /^Notas y avisos/;

const patches = () =>
  fetchMock.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === "PATCH")
    .map(([url, init]) => [url, JSON.parse((init as RequestInit).body as string)]);

/** Daniel, 2026-12-12: the work done is required to finish. */
function ensureWork() {
  const el = screen.getByLabelText(/Trabajo realizado/) as HTMLTextAreaElement;
  if (!el.value.trim()) fireEvent.change(el, { target: { value: "Trabajo hecho" } });
}

describe("OrderPanel", () => {
  it("leads with the main action, then client, device, money, the fault and the tabs", async () => {
    role = "SUPER_ADMIN";
    await open();
    screen.getByRole("dialog", { name: "Orden MP-0142" });
    // Design R5 B·5.4: one primary, two secondary, the rest under «Más».
    expect(bar()).toEqual(["Finalizar…", "Pedir pieza…", "Avisar al cliente", "Más"]);
    expect(screen.getByRole("button", { name: "Finalizar…" }).className).toMatch(/primary/);
    const titles = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual(["Cliente", "Equipo", "Dinero", "Avería declarada"]);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Trabajo",
      "Pagos2",
      "Notas y avisos1",
      "Historial",
    ]);
    expect(screen.getByRole("tab", { name: "Trabajo" }).getAttribute("aria-selected")).toBe("true");
    screen.getByText("Pantalla");
    screen.getByText("Estado: Rayas en el marco · Entrega: Funda");
    screen.getByText("Alta");
    cleanup();

    // Daniel, 2026-12-10: a partner store waits for the workshop to finish it.
    role = "STORE_ADMIN";
    await open();
    expect(bar()).toEqual(["Avisar al cliente", "Cobrar", "Más"]);
    screen.getByText("Móvil · Apple iPhone 13");
    expect(screen.getByText("IMEI …521337").getAttribute("title")).toBe("356789104521337");
    screen.getByText("Lucía Fernández");
    screen.getByText("NIF 12345678Z", { exact: false });
    // An important note is shown above the tabs, whichever is open.
    expect(screen.getByRole("list", { name: "Notas importantes" }).textContent).toBe("No restaurar sin llamar");
    screen.getByText("Cambio de pantalla");
    screen.getByText("Sin trabajo realizado todavía · se escribe al finalizar.");
    expect(screen.getByRole("link", { name: "Ficha" }).getAttribute("href")).toBe("/serviceOrders/o1");

    tab("Historial");
    screen.getByText("Orden creada");
    expect(screen.queryByText("Cambio de pantalla")).toBeNull();
  });

  it("shows the client's appointment and lets it be moved or removed (Daniel, 2026-12-06)", async () => {
    const at = new Date(2026, 11, 12, 10, 30).toISOString();
    await open({ status: "pendiente_cliente", appointmentAt: at, appointmentNote: "Trae la factura" });
    const box = screen.getByRole("region", { name: "Cita con el cliente" });
    within(box).getByText("Sáb 12/12 · 10:30");
    within(box).getByText("Trae la factura");

    fireEvent.click(within(box).getByRole("button", { name: "Cambiar" }));
    expect(within(box).getByLabelText("Día")).toHaveProperty("value", "12/12/2026");
    // «Todo el día» empties the hour; the day is typed as dd/mm/aaaa.
    fireEvent.click(within(box).getByRole("button", { name: "Todo el día" }));
    fireEvent.change(within(box).getByLabelText("Día"), { target: { value: "13/12/2099" } });
    await act(async () => {
      fireEvent.click(within(box).getByRole("button", { name: "Guardar cita" }));
    });
    expect(patches()).toEqual([
      [
        "/api/service-orders/o1",
        { appointmentAt: new Date(2099, 11, 13).toISOString(), appointmentNote: "Trae la factura" },
      ],
    ]);
  });

  it("offers an appointment only while the order waits on the client or has one", async () => {
    await open();
    expect(screen.queryByRole("region", { name: "Cita con el cliente" })).toBeNull();
    cleanup();
    await open({ status: "pendiente_cliente" });
    const box = screen.getByRole("region", { name: "Cita con el cliente" });
    fireEvent.click(within(box).getByRole("button", { name: "Añadir cita" }));
    expect(within(box).getByRole("button", { name: "Guardar cita" })).toHaveProperty("disabled", true);
    within(box).getByText("Indica el día");
  });

  it("moves between tabs with the arrow keys", async () => {
    await open();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Trabajo" }), { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "Historial" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Historial" }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Trabajo" }).getAttribute("aria-selected")).toBe("true");
  });

  it("«Cobrar» opens the charge form in Pagos", async () => {
    await open();
    charge();
    expect(screen.getByRole("tab", { name: "Pagos 2" }).getAttribute("aria-selected")).toBe("true");
    screen.getByLabelText("Importe");
  });

  it("keeps the less frequent actions under «⋯» and closes it with Esc, not the panel", async () => {
    await open();
    const button = screen.getByRole("button", { name: "Más acciones" });
    expect(screen.queryByRole("link", { name: "Imprimir resguardo" })).toBeNull();
    more();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("link", { name: "Imprimir resguardo" }).getAttribute("href")).toBe("/ordenes/o1/resguardo");
    screen.getByRole("link", { name: "Imprimir etiqueta" });
    screen.getByRole("button", { name: "Cancelar orden…" });
    fireEvent.keyDown(button, { key: "Escape" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("a finished order leads with «Entregar…», then «Avisar al cliente» and «Cobrar»", async () => {
    await open({ status: "finalizado", finishedAt: "2026-10-30T10:00:00Z" });
    expect(bar()).toEqual(["Entregar…", "Avisar al cliente", "Cobrar", "Más"]);
    more();
    screen.getByRole("button", { name: "Reabrir orden…" });
    screen.getByRole("button", { name: "Cancelar orden…" });
  });

  it("shows where a store's device is and waits for it to be back before handing it over", async () => {
    await open({ status: "finalizado", finishedAt: "2026-10-30T10:00:00Z", location: "at_workshop" });
    screen.getByLabelText("Ubicación: En el taller");
    expect(screen.queryByRole("button", { name: "Avisar al cliente" })).toBeNull();
    const deliver = screen.getByRole("button", { name: "Entregar…" });
    expect(deliver.hasAttribute("disabled")).toBe(true);
    screen.getByText("El equipo aún no ha vuelto a la tienda (En el taller)");
    cleanup();

    await open({ status: "finalizado", finishedAt: "2026-10-30T10:00:00Z", location: "ready_at_store" });
    screen.getByLabelText("Ubicación: En tienda (listo para entregar)");
    screen.getByRole("button", { name: "Avisar al cliente" });
    expect(screen.getByRole("button", { name: "Entregar…" }).hasAttribute("disabled")).toBe(false);
  });

  it("a partner store neither finishes nor delivers before the workshop finishes; the workshop does (Daniel, 2026-12-10)", async () => {
    await open({ status: "en_progreso", location: "at_workshop" });
    expect(screen.queryByRole("button", { name: "Finalizar…" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Entregar…" })).toBeNull();
    cleanup();

    role = "SUPER_ADMIN";
    await open({ status: "en_progreso", location: "at_workshop" });
    expect(screen.getByRole("button", { name: "Finalizar…" }).hasAttribute("disabled")).toBe(false);
  });

  it("says a delivered order is read only and still offers printing", async () => {
    await open({ status: "entregado", balance: "0.00" });
    screen.getByText("Entregada · solo lectura");
    expect(screen.queryByRole("button", { name: "Cobrar" })).toBeNull();
    // Printing the receipt is what is left: the main action.
    expect(bar()[0]).toBe("Imprimir resguardo");
    expect(screen.getByRole("link", { name: "Imprimir resguardo" }).getAttribute("href")).toBe("/ordenes/o1/resguardo");
    screen.getByRole("button", { name: "Devolver cobro…" });
    more();
    screen.getByRole("link", { name: "Imprimir etiqueta" });
    expect(screen.queryByRole("button", { name: "Cancelar orden…" })).toBeNull();
  });

  it("a store reopens its own delivered order after saying what it undoes", async () => {
    await open({ status: "entregado", balance: "0.00" });
    more();
    fireEvent.click(screen.getByRole("button", { name: "Reabrir orden…" }));
    screen.getByText(/se borran las fechas de finalizada y entregada y su comisión/);
    expect(patches()).toEqual([]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reabrir orden" }));
    });
    expect(patches()).toEqual([["/api/service-orders/o1", { status: "en_progreso" }]]);
  });

  it("right after creating it, points to printing the receipt", async () => {
    render(
      <OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} justCreated />,
    );
    await act(async () => {});
    screen.getByText("Orden creada.");
    expect(document.activeElement).toBe(screen.getAllByRole("link", { name: "Imprimir resguardo" })[0]);
  });

  it("lists charges and refunds and what is still owed", async () => {
    await open();
    expect(screen.getByText("Pendiente").nextSibling?.textContent).toMatch(/^90,00\s€$/);
    tab("Pagos 2");
    screen.getByText("79,00 €");
    screen.getByText("−20,00 €");
    screen.getByText(/Devolución · Tarjeta · Funda devuelta/);
  });

  it("calls and messages the client", async () => {
    await open();
    expect(screen.getByRole("link", { name: "Llamar" }).getAttribute("href")).toBe("tel:612345678");
    expect(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toBe(
      "https://wa.me/34612345678",
    );
  });

  it("shows the unlock code straight away, with no button or warning", async () => {
    await open();
    await screen.findByText("4321");
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/devices/d1/unlock-secret")).toBe(true);
    expect(screen.queryByRole("button", { name: "Mostrar" })).toBeNull();
    expect(screen.queryByText(/Quedará registrado/)).toBeNull();
  });

  it("says when the order does not exist or is another store's", async () => {
    serve({ "/api/service-orders/o1": new Response("{}", { status: 404 }) });
    await open();
    screen.getByText("No encontramos la orden MP-0142");
  });

  it("adds an internal note on the spot, with its author", async () => {
    await open();
    tab(NOTES_TAB);
    screen.getByText(/Ana Rojo · 29\/10\/2026 \d\d:58 · importante/);
    const field = screen.getByLabelText("Nueva nota interna");
    expect(screen.getByRole("button", { name: "Añadir" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(field, { target: { value: "  Pieza pedida a MobileParts  " } });
    serve({
      "/api/service-orders/o1/sticky-notes": new Response(
        JSON.stringify({
          id: 2,
          content: "Pieza pedida a MobileParts",
          type: "normal",
          createdAt: "2026-10-30T10:00:00Z",
          createdBy: { id: "u2", fullName: "Diego Sanz" },
        }),
        { status: 201 },
      ),
    });
    fireEvent.click(screen.getByRole("button", { name: "Añadir" }));
    await act(async () => {});
    const [, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
    expect(init.body).toBe(JSON.stringify({ content: "Pieza pedida a MobileParts", type: "normal" }));
    screen.getByText("Pieza pedida a MobileParts");
    screen.getByText(/Diego Sanz/);
    expect((field as HTMLTextAreaElement).value).toBe("");
  });

  it("a store marks a note urgent and is told the workshop will see it in «Hoy»", async () => {
    await open();
    tab(NOTES_TAB);
    fireEvent.change(screen.getByLabelText("Nueva nota interna"), { target: { value: "Cliente con prisa" } });
    const types = within(screen.getByRole("group", { name: "Tipo de nota" }));
    expect((types.getByLabelText("Normal") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(types.getByLabelText("Urgente"));
    screen.getByText("Va arriba y le llega al taller en «Hoy» hasta que la lea.");
    serve({
      "/api/service-orders/o1/sticky-notes": new Response(
        JSON.stringify({ id: 3, content: "Cliente con prisa", type: "urgent", createdAt: "2026-10-30T10:00:00Z" }),
        { status: 201 },
      ),
    });
    fireEvent.click(screen.getByRole("button", { name: "Añadir" }));
    await act(async () => {});
    const [, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
    expect(init.body).toBe(JSON.stringify({ content: "Cliente con prisa", type: "urgent" }));
    screen.getByText(/30\/10\/2026 \d\d:00 · urgente/);
    expect((types.getByLabelText("Normal") as HTMLInputElement).checked).toBe(true);
  });

  it("keeps the note typed when it cannot be saved", async () => {
    await open();
    tab(NOTES_TAB);
    const field = screen.getByLabelText("Nueva nota interna");
    fireEvent.change(field, { target: { value: "Llamar mañana" } });
    serve({
      "/api/service-orders/o1/sticky-notes": new Response(JSON.stringify({ message: "boom" }), {
        status: 500,
      }),
    });
    fireEvent.keyDown(field, { key: "Enter", ctrlKey: true });
    await act(async () => {});
    screen.getByRole("alert");
    expect((field as HTMLTextAreaElement).value).toBe("Llamar mañana");
  });

  it("closes with Esc and with the close button", async () => {
    await open();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("OrderPanel next step", () => {
  it("finishes the order with the work done, the tests and the result", async () => {
    role = "SUPER_ADMIN";
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Finalizar…" }));
    // Design R5 B·5.1: the result first; the button says what is missing.
    screen.getByRole("button", { name: "Elige el resultado" });

    // The work done is optional (Daniel, 2026-12-06) and folded.
    fireEvent.change(screen.getByLabelText(/Trabajo realizado/), { target: { value: " Pantalla cambiada " } });
    fireEvent.click(screen.getByLabelText("Carga"));
    fireEvent.click(screen.getByLabelText("Táctil"));
    fireEvent.click(screen.getByLabelText("No reparado"));
    screen.getByRole("button", { name: "Elige el motivo" });
    fireEvent.click(screen.getByLabelText("Otro"));
    fireEvent.change(screen.getByLabelText("Por qué no se repara"), { target: { value: "Placa dañada" } });
    const reads = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Finalizar orden" }));
    await act(async () => {});

    expect(patches()).toEqual([
      [
        "/api/service-orders/o1",
        {
          status: "finalizado",
          workDone: "Pantalla cambiada",
          testsDone: ["touch", "charging"],
          result: "not_repaired",
          notRepairedReason: "Placa dañada",
        },
      ],
    ]);
    expect(onChanged).toHaveBeenCalledTimes(1);
    // The panel reloads the order after the change.
    expect(fetchMock.mock.calls.length).toBeGreaterThan(reads + 1);
  });

  it("sends a repaired order without a reason", async () => {
    role = "SUPER_ADMIN";
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Finalizar…" }));
    fireEvent.click(screen.getByLabelText("Reparado"));
    ensureWork();
    fireEvent.click(screen.getByRole("button", { name: "+ Sustituida la pantalla" }));
    fireEvent.change(screen.getByLabelText(/Trabajo realizado/), { target: { value: "Batería nueva" } });
    fireEvent.click(screen.getByRole("button", { name: "Finalizar orden" }));
    await act(async () => {});
    expect(patches()[0][1]).toEqual({
      status: "finalizado",
      workDone: "Batería nueva",
      testsDone: [],
      result: "repaired",
      notRepairedReason: null,
    });
  });

  it.each([
    ["pendiente_piezas", "Pieza recibida"],
    ["pendiente_cliente", "Cliente respondió"],
  ] as const)("takes a %s order back to work", async (status, label) => {
    await open({ status });
    // Waiting on the client, «Avisar», «Finalizar…» and «Cobrar» come first.
    if (status === "pendiente_cliente") more();
    fireEvent.click(screen.getByRole("button", { name: label }));
    await act(async () => {});
    expect(patches()).toEqual([["/api/service-orders/o1", { status: "en_progreso" }]]);
    expect(onChanged).toHaveBeenCalled();
  });

  const FINISHED = { status: "finalizado", finishedAt: "2026-10-30T10:00:00Z", workDone: "Pantalla OLED nueva" } as const;
  const posts = () =>
    fetchMock.mock.calls
      .filter(([, init]) => (init as RequestInit | undefined)?.method === "POST")
      .map(([url, init]) => [url, JSON.parse((init as RequestInit).body as string)]);
  const deliverButton = (name: RegExp) => screen.getByRole("button", { name });

  it("charges what is owed and delivers in one step", async () => {
    await open(FINISHED);
    fireEvent.click(screen.getByRole("button", { name: "Entregar…" }));
    const card = screen.getByRole("form", { name: "Entregar MP-0142" });
    within(card).getByText(/Cobrado 59,00\s€ de 149,00\s€/);
    screen.getByText("Estado de entrada: Rayas en el marco");
    // The button says what is missing, in order.
    expect(deliverButton(/^Elige la forma de pago$/).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByLabelText("Efectivo"));
    expect(deliverButton(/^Marca los accesorios devueltos$/).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByLabelText("Funda"));
    fireEvent.click(deliverButton(/^Cobrar 90,00\s€ y entregar$/));
    await act(async () => {});
    expect(posts()).toEqual([
      [
        "/api/service-orders/o1/payments",
        { id: expect.stringMatching(/^[0-9a-f-]{36}$/), kind: "charge", amount: 90, method: "cash" },
      ],
    ]);
    expect(patches()).toEqual([["/api/service-orders/o1", { status: "entregado" }]]);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("hands over with money owed, the reason optional", async () => {
    await open({ ...FINISHED, accessories: null });
    fireEvent.click(screen.getByRole("button", { name: "Entregar…" }));
    fireEvent.click(screen.getByLabelText("Entregar con saldo pendiente"));
    screen.getByText(/Quedará «Debe 90,00\s€» en la orden y en el Panel/);
    expect(deliverButton(/^Entregar con 90,00\s€ pendientes$/).getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(screen.getByLabelText("Cliente de confianza"));
    fireEvent.change(screen.getByLabelText("Otro motivo"), { target: { value: " Pagará mañana " } });
    expect((screen.getByLabelText("Cliente de confianza") as HTMLInputElement).checked).toBe(false);
    fireEvent.click(deliverButton(/^Entregar con 90,00\s€ pendientes$/));
    await act(async () => {});
    expect(posts()).toEqual([]);
    expect(patches()).toEqual([["/api/service-orders/o1", { status: "entregado", owedReason: "Pagará mañana" }]]);
  });

  it("lists the accessories one by one to tick them when handing back", () => {
    expect(accessoryList("Funda, cargador y caja · SIM; tarjeta SD")).toEqual(["Funda", "cargador", "caja", "SIM", "tarjeta SD"]);
    expect(accessoryList(null)).toEqual([]);
  });

  it("sends a usual reason picked from the chips", async () => {
    await open({ ...FINISHED, accessories: null });
    fireEvent.click(screen.getByRole("button", { name: "Entregar…" }));
    fireEvent.click(screen.getByLabelText("Entregar con saldo pendiente"));
    fireEvent.click(screen.getByLabelText("Lo paga la tienda"));
    fireEvent.click(deliverButton(/pendientes$/));
    await act(async () => {});
    expect(patches()).toEqual([["/api/service-orders/o1", { status: "entregado", owedReason: "Lo paga la tienda" }]]);
  });

  it("delivers a paid order with nothing to hand back in one click", async () => {
    await open({ ...FINISHED, balance: "0.00", amountPaid: "149.00", accessories: null });
    fireEvent.click(screen.getByRole("button", { name: "Entregar…" }));
    screen.getByText("Pagado del todo.");
    expect(screen.queryByText("Devolver al cliente")).toBeNull();
    fireEvent.click(deliverButton(/^Entregar$/));
    await act(async () => {});
    expect(patches()).toEqual([["/api/service-orders/o1", { status: "entregado" }]]);
  });

  it("does not charge twice when the delivery is retried", async () => {
    await open({ ...FINISHED, accessories: null });
    fireEvent.click(screen.getByRole("button", { name: "Entregar…" }));
    fireEvent.click(screen.getByLabelText("Tarjeta"));
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError("Failed to fetch");
    });
    fireEvent.click(deliverButton(/y entregar$/));
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain("No cobres otra vez");
    fireEvent.click(deliverButton(/y entregar$/));
    await act(async () => {});
    const [first, second] = posts().map(([, body]) => body.id);
    expect(second).toBe(first);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("delivers an order still in progress straight away, finishing it too", async () => {
    role = "SUPER_ADMIN";
    await open({ balance: "0.00", amountPaid: "149.00", accessories: null });
    more();
    fireEvent.click(screen.getByRole("button", { name: "Entregar…" }));
    screen.getByText("También queda como finalizada");
    fireEvent.click(deliverButton(/^Entregar$/));
    await act(async () => {});
    expect(patches()).toEqual([["/api/service-orders/o1", { status: "entregado" }]]);
  });

  it("finishes and goes on to the delivery in one step", async () => {
    role = "SUPER_ADMIN";
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Finalizar…" }));
    // Only offered once nothing is missing.
    expect(screen.queryByRole("button", { name: "Finalizar y entregar…" })).toBeNull();
    fireEvent.click(screen.getByLabelText("Reparado"));
    ensureWork();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Finalizar y entregar…" }));
    });
    expect(patches()[0][1]).toMatchObject({ status: "finalizado", workDone: "Trabajo hecho" });
    // The delivery form follows, with its payment.
    screen.getByRole("form", { name: "Entregar MP-0142" });
  });

  it("shows why the server refused the change", async () => {
    await open({ status: "pendiente_piezas" });
    fetchMock.mockImplementationOnce(
      async () => new Response(JSON.stringify({ message: "El equipo aún no ha vuelto a la tienda" }), { status: 400 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Pieza recibida" }));
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain("El equipo aún no ha vuelto a la tienda");
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("offers no next step on a delivered or cancelled order", async () => {
    await open({ status: "entregado" });
    expect(screen.queryByRole("region", { name: "Siguiente paso" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Entregar…" })).toBeNull();
    cleanup();
    await open({ status: "cancelado" });
    screen.getByText("Cancelada · solo lectura");
    expect(screen.queryByRole("button", { name: "Cobrar" })).toBeNull();
  });
});

describe("OrderPanel charge", () => {
  const posts = () =>
    fetchMock.mock.calls
      .filter(([url, init]) => String(url).endsWith("/payments") && (init as RequestInit | undefined)?.method === "POST")
      .map(([, init]) => JSON.parse((init as RequestInit).body as string));

  it("charges what is pending with the chosen method", async () => {
    await open();
    charge();
    expect((screen.getByLabelText("Importe") as HTMLInputElement).value).toBe("90,00");
    expect(screen.getByRole("button", { name: /^Cobrar 90,00\s€$/ }).hasAttribute("disabled")).toBe(true);
    screen.getByText("Elige la forma de pago.");
    fireEvent.click(screen.getByLabelText("Tarjeta"));
    fireEvent.click(screen.getByRole("button", { name: /^Cobrar 90,00\s€$/ }));
    await act(async () => {});
    const [body] = posts();
    expect(body).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), kind: "charge", amount: 90, method: "card", note: null });
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("form", { name: "Registrar cobro" })).toBeNull();
  });

  it("refuses more than is owed and links to the order's page to change the price", async () => {
    await open();
    charge();
    fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "95" } });
    expect(screen.getByRole("button", { name: /^Cobrar 95,00\s€$/ }).hasAttribute("disabled")).toBe(true);
    const link = screen.getByRole("link", { name: "Cambiar el precio" });
    expect(link.getAttribute("href")).toBe("/ordenes/o1?editar=servicios");
  });

  it("offers half the pending amount and works out the change in cash", async () => {
    await open();
    charge();
    fireEvent.click(screen.getByRole("button", { name: /^50 % · 45,00\s€$/ }));
    expect((screen.getByLabelText("Importe") as HTMLInputElement).value).toBe("45,00");
    fireEvent.click(screen.getByLabelText("Efectivo"));
    fireEvent.change(screen.getByLabelText("Entrega el cliente · opcional"), { target: { value: "50" } });
    screen.getByText(/^Cambio: 5,00\s€$/);
  });

  it("retries a lost charge with the same id, so it is never recorded twice", async () => {
    await open();
    charge();
    fireEvent.click(screen.getByLabelText("Efectivo"));
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError("Failed to fetch");
    });
    fireEvent.click(screen.getByRole("button", { name: /^Cobrar 90,00\s€$/ }));
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain("No cobres otra vez en el datáfono");
    fireEvent.click(screen.getByRole("button", { name: /^Cobrar 90,00\s€$/ }));
    await act(async () => {});
    const [first, second] = posts();
    expect(second.id).toBe(first.id);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("closes the form with Esc and leaves the panel open", async () => {
    await open();
    charge();
    fireEvent.keyDown(screen.getByLabelText("Importe"), { key: "Escape" });
    expect(screen.queryByLabelText("Importe")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("says when the order is already paid", async () => {
    await open({ balance: "0.00", amountPaid: "149.00", paymentStatus: "paid" });
    expect(screen.queryByRole("button", { name: "Cobrar" })).toBeNull();
    tab(/^Pagos/);
    expect(screen.getByRole("button", { name: "Registrar cobro" }).hasAttribute("disabled")).toBe(true);
    screen.getByText("Esta orden ya está pagada.");
  });
});

describe("OrderPanel parts used", () => {
  const startFinish = async () => {
    // The workshop finishes (Daniel, 2026-12-10).
    role = "SUPER_ADMIN";
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Finalizar…" }));
    await act(async () => {});
    fireEvent.click(screen.getByLabelText("Reparado"));
    ensureWork();
  };

  it("is a card of its own, with what the customer reported in view", async () => {
    await startFinish();
    // Design R5 B·5.1: «Finalizar MP-0142» with the client, device and money.
    const card = screen.getByRole("form", { name: "Finalizar MP-0142" });
    within(card).getByRole("heading", { name: "Finalizar MP-0142" });
    within(card).getByText("Avería declarada: Pantalla");
    within(card).getByText("· 0 de 6");
    fireEvent.click(within(card).getByLabelText("Carga"));
    within(card).getByText("· 1 de 6");
    fireEvent.click(within(card).getByRole("button", { name: "Marcar todas" }));
    within(card).getByText("· 6 de 6");
  });

  it("a partner adds the parts used and they leave stock with the finish", async () => {
    role = "SUPER_ADMIN";
    await startFinish();
    fireEvent.change(screen.getByLabelText("Buscar pieza del inventario"), { target: { value: "pantalla ip" } });
    fireEvent.click(screen.getByRole("option", { name: /Pantalla iPhone 13 · SCR-IP13 · stock 3/ }));
    fireEvent.change(screen.getByLabelText("Cantidad de Pantalla iPhone 13"), { target: { value: "2" } });
    screen.getByText(/stock 3 → 1/);
    fireEvent.click(screen.getByRole("button", { name: "Finalizar orden" }));
    await act(async () => {});
    expect(patches()[0][1]).toMatchObject({ status: "finalizado", parts: [{ inventoryId: "i1", quantity: 2 }] });
  });

  it("warns about a part out of stock and still finishes (stock goes negative)", async () => {
    role = "SUPER_ADMIN";
    await startFinish();
    fireEvent.change(screen.getByLabelText("Buscar pieza del inventario"), { target: { value: "BAT" } });
    fireEvent.click(screen.getByRole("option", { name: /Batería Galaxy A54/ }));
    screen.getByText(/sin stock · quedará en −1/);
    screen.getByText(/el stock quedará en negativo en Inventario/);
    const finish = screen.getByRole("button", { name: "Finalizar orden" });
    expect(finish.getAttribute("aria-disabled")).toBeNull();
    fireEvent.click(finish);
    await act(async () => {});
    expect(patches()[0][1]).toMatchObject({ status: "finalizado", parts: [{ inventoryId: "i2", quantity: 1 }] });
  });
});

describe("OrderPanel part orders", () => {
  const LINE = {
    id: "po1",
    inventoryId: "i2",
    partName: "Batería Galaxy A54",
    provider: "RecambiosNorte",
    quantity: 1,
    expectedAt: "2026-10-30",
    receivedAt: null,
    waitingDays: 4,
    late: true,
  };
  const STOCK = [{ ...INVENTORY[1], provider: "RecambiosNorte" }];
  const posted = (end: string) =>
    fetchMock.mock.calls
      .filter(([url, init]) => String(url).endsWith(end) && (init as RequestInit | undefined)?.method === "POST")
      .map(([, init]) => ((init as RequestInit).body ? JSON.parse((init as RequestInit).body as string) : null));

  it("lets only the owner delete an order, after confirming, and closes the panel", async () => {
    render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
    await act(async () => {});
    more();
    expect(screen.queryByRole("button", { name: "Eliminar orden…" })).toBeNull();
    cleanup();

    role = "SUPER_ADMIN";
    let refuse = true;
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return refuse
          ? new Response(JSON.stringify({ message: "Tiene 30,00 € cobrados: devuélvelos antes de eliminarla, o cancélala" }), {
              status: 400,
            })
          : new Response(null, { status: 204 });
      }
      return base(url);
    });
    render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
    await act(async () => {});
    more();
    fireEvent.click(screen.getByRole("button", { name: "Eliminar orden…" }));
    // With money kept it says why not, and the way out, before asking the server.
    const blocked = screen.getByRole("group", { name: "Eliminar MP-0142" });
    within(blocked).getByText("No se puede eliminar ahora.");
    expect(blocked.textContent).toMatch(/Tiene 59,00\s€ cobrados/);
    expect(within(blocked).queryByRole("button", { name: "Eliminar orden" })).toBeNull();
    fireEvent.click(within(blocked).getByRole("button", { name: "Devolver cobro…" }));
    expect(screen.getByRole("tab", { name: "Pagos 2" }).getAttribute("aria-selected")).toBe("true");
    cleanup();

    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/payments")) return new Response("[]");
      if (init?.method === "DELETE") {
        return refuse
          ? new Response(JSON.stringify({ message: "Está en la factura de 2026-11 de su tienda: reabre esa factura antes de eliminarla" }), {
              status: 400,
            })
          : new Response(null, { status: 204 });
      }
      return base(url);
    });
    render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
    await act(async () => {});
    more();
    fireEvent.click(screen.getByRole("button", { name: "Eliminar orden…" }));
    expect(screen.getByText(/irá a la Papelera/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Eliminar orden" }));
    });
    expect(screen.getByRole("alert").textContent).toMatch(/factura de 2026-11/);
    expect(onClose).not.toHaveBeenCalled();

    refuse = false;
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Eliminar orden" }));
    });
    const del = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "DELETE");
    expect(del?.[0]).toBe("/api/service-orders/o1");
    expect(onChanged).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("orders a stock part from an order in progress, with its supplier", async () => {
    role = "SUPER_ADMIN";
    serve({
      "/api/part-orders?orderId=o1": new Response("[]"),
      "/api/inventory": new Response(JSON.stringify(STOCK)),
      "/api/part-orders": new Response(JSON.stringify(LINE), { status: 201 }),
    });
    render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
    await act(async () => {});
    // A button on the panel, not inside «⋯» (Daniel, 2026-12-01).
    fireEvent.click(screen.getByRole("button", { name: "Pedir pieza…" }));
    await act(async () => {});
    const create = () => screen.getByRole("button", { name: "Crear pedido y pasar a Pendiente de piezas" });
    expect(create().hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Pieza que falta"), { target: { value: "a54" } });
    fireEvent.click(screen.getByRole("button", { name: "Batería Galaxy A54 · stock 0" }));
    expect((screen.getByLabelText("Proveedor") as HTMLInputElement).value).toBe("RecambiosNorte");
    fireEvent.change(screen.getByLabelText("Llegada prevista"), { target: { value: "03/11/2099" } });
    await act(async () => {
      fireEvent.click(create());
    });
    expect(posted("/api/part-orders")).toEqual([
      { orderId: "o1", inventoryId: "i2", provider: "RecambiosNorte", quantity: 1, expectedAt: "2099-11-03" },
    ]);
    expect(onChanged).toHaveBeenCalled();
  });

  it("orders a part that is not kept in stock by its name", async () => {
    role = "SUPER_ADMIN";
    serve({
      "/api/part-orders?orderId=o1": new Response("[]"),
      "/api/inventory": new Response(JSON.stringify(STOCK)),
      "/api/part-orders": new Response(JSON.stringify(LINE), { status: 201 }),
    });
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Pedir pieza…" }));
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("Pieza que falta"), { target: { value: "Flex home iPad 9" } });
    screen.getByText("No está en el inventario: se pedirá como «Flex home iPad 9», sin sumar stock.");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Crear pedido y pasar a Pendiente de piezas" }));
    });
    expect(posted("/api/part-orders")[0]).toMatchObject({ partName: "Flex home iPad 9", provider: null, expectedAt: null });
  });

  it("suggests the parts of the device's model and finds the real one on the supplier's web", async () => {
    role = "SUPER_ADMIN";
    const stock = [
      { ...INVENTORY[0], model: "iPhone 13", provider: "RPhone B2B", supplierRef: "RP-13SCR" },
      { ...INVENTORY[1], model: "Galaxy A54" },
    ];
    const products = [
      { name: "Pantalla OLED iPhone 13 (Service Pack)", ref: "RP-13OLED", price: "89.50", url: "https://proveedor.example/p/1", imageUrl: null },
      { name: "Pantalla iPhone 13 Incell", ref: "RP-13SCR", price: "39.00", url: "https://proveedor.example/p/2", imageUrl: null },
    ];
    const supplier = { id: "s1", name: "RPhone B2B", active: true, connection: {}, credentialsUpdatedAt: "2026-12-01T00:00:00Z" };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/part-orders?orderId=o1") return new Response("[]");
      if (url === "/api/inventory") return new Response(JSON.stringify(stock));
      if (url === "/api/suppliers") return new Response(JSON.stringify([supplier]));
      if (url.startsWith("/api/suppliers/s1/lookup")) return new Response(JSON.stringify({ products }));
      if (url === "/api/part-orders" && init?.method === "POST") return new Response(JSON.stringify(LINE), { status: 201 });
      if (url.endsWith("/payments")) return new Response(JSON.stringify(PAYMENTS));
      if (url.endsWith("/sticky-notes")) return new Response(JSON.stringify(NOTES));
      return new Response(JSON.stringify(ORDER));
    });
    render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Pedir pieza…" }));
    await act(async () => {});
    // Only the stock parts of this iPhone 13.
    const forModel = screen.getByRole("group", { name: "En stock para iPhone 13" });
    expect(within(forModel).getAllByRole("button").map((b) => b.textContent)).toEqual(["Pantalla iPhone 13 · stock 3"]);

    fireEvent.click(screen.getByRole("button", { name: "Buscar la pieza en la web del proveedor" }));
    await act(async () => {});
    const box = screen.getByLabelText("Buscar en RPhone B2B") as HTMLInputElement;
    expect(box.value).toBe("Apple iPhone 13");
    fireEvent.change(box, { target: { value: "pantalla iphone 13" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    });
    const lookups = fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes("/lookup"));
    expect(lookups).toEqual(["/api/suppliers/s1/lookup?ref=pantalla%20iphone%2013"]);

    // A reference the inventory already has is that stock part.
    fireEvent.click(screen.getAllByRole("button", { name: "Usar" })[1]);
    screen.getByRole("button", { name: "Quitar Pantalla iPhone 13" });
    fireEvent.click(screen.getByRole("button", { name: "Quitar Pantalla iPhone 13" }));

    // Any other is ordered by name, with its reference and page.
    fireEvent.click(screen.getByRole("button", { name: "Buscar la pieza en la web del proveedor" }));
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Usar" })[0]);
    expect(screen.getByRole("link", { name: "Ver en su web" }).getAttribute("href")).toBe("https://proveedor.example/p/1");
    expect((screen.getByLabelText("Proveedor") as HTMLInputElement).value).toBe("RPhone B2B");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Crear pedido y pasar a Pendiente de piezas" }));
    });
    expect(posted("/api/part-orders")).toEqual([
      {
        orderId: "o1",
        partName: "Pantalla OLED iPhone 13 (Service Pack)",
        supplierRef: "RP-13OLED",
        supplierUrl: "https://proveedor.example/p/1",
        provider: "RPhone B2B",
        quantity: 1,
        expectedAt: null,
      },
    ]);
  });

  it("shows the supplier's reference and page of each part ordered", async () => {
    role = "SUPER_ADMIN";
    serve({
      "/api/service-orders/o1": new Response(JSON.stringify({ ...ORDER, status: "pendiente_piezas" })),
      "/api/part-orders?orderId=o1": new Response(
        JSON.stringify([{ ...LINE, supplierRef: "RP-A54", supplierUrl: "https://proveedor.example/p/9" }]),
      ),
    });
    render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
    await act(async () => {});
    screen.getByText(/ref\. RP-A54/);
    expect(screen.getByRole("link", { name: "Ver en su web" }).getAttribute("href")).toBe("https://proveedor.example/p/9");
  });

  it("receives the part, then offers to go back to work", async () => {
    role = "SUPER_ADMIN";
    serve({
      "/api/service-orders/o1": new Response(JSON.stringify({ ...ORDER, status: "pendiente_piezas" })),
      "/api/part-orders?orderId=o1": new Response(JSON.stringify([LINE])),
      "/api/part-orders/po1/receive": new Response(JSON.stringify({ ...LINE, receivedAt: "2026-10-31T10:00:00Z" })),
    });
    render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
    await act(async () => {});
    screen.getByText(/RecambiosNorte · llegaba 30\/10 · retrasada/);
    expect(screen.queryByRole("button", { name: "Pieza recibida" })).toBeNull();
    screen.getByRole("button", { name: "Pedir otra pieza…" });

    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/part-orders?orderId=o1")
        return new Response(JSON.stringify([{ ...LINE, receivedAt: "2026-10-31T10:00:00Z", late: false }]));
      if (url.endsWith("/receive")) return new Response(JSON.stringify(LINE));
      if (url === "/api/service-orders/o1") return new Response(JSON.stringify({ ...ORDER, status: "pendiente_piezas" }));
      return new Response("[]");
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Marcar recibida" }));
    });
    expect(posted("/po1/receive")).toEqual([null]);
    screen.getByText(/RecambiosNorte · recibida 31\/10/);
    screen.getByText("Pieza recibida: la reparación puede seguir.");
    fireEvent.click(screen.getByRole("button", { name: "Volver a En progreso" }));
    await act(async () => {});
    expect(patches()).toEqual([["/api/service-orders/o1", { status: "en_progreso" }]]);
  });

  it("keeps the plain step for a store, which has no stock", async () => {
    await open({ status: "pendiente_piezas" });
    screen.getByRole("button", { name: "Pieza recibida" });
    more();
    expect(screen.queryByRole("button", { name: "Pedir otra pieza…" })).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/part-orders"))).toBe(false);
  });
});

describe("OrderPanel cancel", () => {
  const bodies = (verb: string) =>
    fetchMock.mock.calls
      .filter(([, init]) => (init as RequestInit | undefined)?.method === verb)
      .map(([url, init]) => [url, JSON.parse((init as RequestInit).body as string)]);
  const start = async (order?: Partial<OrderDetail>) => {
    await open(order);
    more();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar orden…" }));
  };
  const submit = () => screen.getByRole("button", { name: "Cancelar orden" });

  it("asks for a reason and hands the money back the way it was paid", async () => {
    await start();
    // Design R5 A·07: the card is «Cancelar MP-0142» and its button says what is missing.
    screen.getByRole("form", { name: "Cancelar MP-0142" });
    const wanting = screen.getByRole("button", { name: "Escribe el motivo" });
    expect(wanting.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(wanting);
    await act(async () => {});
    expect(bodies("POST")).toEqual([]);
    expect((screen.getByLabelText("Tarjeta") as HTMLInputElement).checked).toBe(true);
    fireEvent.change(screen.getByLabelText("Motivo de la cancelación"), { target: { value: " Pedido duplicado " } });
    fireEvent.click(submit());
    await act(async () => {});
    expect(bodies("POST")).toEqual([
      [
        "/api/service-orders/o1/payments",
        {
          id: expect.stringMatching(/^[0-9a-f-]{36}$/),
          kind: "refund",
          amount: 59,
          method: "card",
          note: "Cancelación: Pedido duplicado",
        },
      ],
    ]);
    expect(bodies("PATCH")).toEqual([
      ["/api/service-orders/o1", { status: "cancelado", cancelReason: "Pedido duplicado" }],
    ]);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("keeps the money as the client's credit", async () => {
    await start();
    fireEvent.click(screen.getByLabelText("A cuenta de Lucía para su próxima orden"));
    fireEvent.change(screen.getByLabelText("Motivo de la cancelación"), { target: { value: "Desiste" } });
    fireEvent.click(submit());
    await act(async () => {});
    expect(bodies("POST")[0][1]).toMatchObject({ kind: "refund", amount: 59, method: "credit" });
  });

  it("keeps the money as the diagnosis without a refund", async () => {
    await start();
    fireEvent.click(screen.getByLabelText("Retener como diagnóstico"));
    fireEvent.change(screen.getByLabelText("Motivo de la cancelación"), { target: { value: "No acepta presupuesto" } });
    fireEvent.click(submit());
    await act(async () => {});
    expect(bodies("POST")).toEqual([]);
    expect(bodies("PATCH")).toHaveLength(1);
  });

  it("only asks for the reason when nothing was charged", async () => {
    await start({ amountPaid: "0.00", balance: "149.00" });
    expect(screen.queryByText(/^Cobrado \d/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Motivo de la cancelación"), { target: { value: "Error" } });
    fireEvent.click(submit());
    await act(async () => {});
    expect(bodies("POST")).toEqual([]);
    expect(bodies("PATCH")).toEqual([["/api/service-orders/o1", { status: "cancelado", cancelReason: "Error" }]]);
  });

  it("is not offered once the order is delivered", async () => {
    await open({ status: "entregado" });
    expect(screen.queryByRole("button", { name: "Cancelar orden…" })).toBeNull();
  });

  it("refunds by the method of the last money charge", () => {
    const pay = (method: OrderPayment["method"], day: number, kind: OrderPayment["kind"] = "charge") =>
      ({ id: `${day}`, kind, method, amount: "1", note: null, createdAt: `2026-10-${day}T10:00:00Z`, createdBy: null }) as OrderPayment;
    expect(lastMethod([pay("cash", 10), pay("card", 12), pay("credit", 14), pay("transfer", 15, "refund")])).toBe("card");
    expect(lastMethod([])).toBeNull();
  });
});

describe("order helpers", () => {
  it("counts days in the shop, or days uncollected once finished", () => {
    const now = Date.parse("2026-11-08T10:00:00Z");
    expect(shopDays(ORDER, now)).toBe(10);
    expect(shopDays({ ...ORDER, status: "finalizado", finishedAt: "2026-11-05T10:00:00Z" }, now)).toBe(3);
    expect(shopDays({ ...ORDER, status: "entregado" }, now)).toBeNull();
  });

  it("puts important notes first, then the newest", () => {
    const note = (id: number, type: OrderNote["type"], day: number): OrderNote => ({
      id,
      content: "",
      type,
      createdAt: `2026-10-${day}T10:00:00Z`,
      createdBy: null,
    });
    expect(sortNotes([note(1, "normal", 20), note(2, "important", 10), note(3, "normal", 25)]).map((n) => n.id)).toEqual([2, 3, 1]);
  });

  it("adds Spain's prefix to a national number for WhatsApp", () => {
    expect(whatsappHref("+44 7700 900123")).toBe("https://wa.me/447700900123");
  });

  describe("notices to the client", () => {
    const TEMPLATES = [
      { trigger: "received", name: "Recibido", when: "", body: "Hola {nombre}, recibido.", isBase: true, updatedAt: null, updatedBy: null },
      {
        trigger: "ready",
        name: "Listo para recoger",
        when: "",
        body: "Hola {nombre}, tu {modelo} ({orden}) está listo.[si saldo] Quedan {saldo}.[/si] {tienda}",
        isBase: true,
        updatedAt: null,
        updatedBy: null,
      },
      { trigger: "cancelled", name: "Cancelado", when: "", body: "Hola {nombre}, {orden} cancelada. {tienda}", isBase: true, updatedAt: null, updatedBy: null },
    ];
    const NOTICE = {
      id: "n1",
      trigger: "received",
      name: "Recibido",
      channel: "whatsapp",
      body: "Hola Lucía, recibido.",
      sentAt: "2026-10-29T10:00:00Z",
      sentBy: { fullName: "Ana Rojo" },
    };
    const extra = (order: Partial<OrderDetail> = {}) => {
      const base = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === "/api/service-orders/o1") return new Response(JSON.stringify({ ...ORDER, storeId: "st1", ...order }));
        if (url.endsWith("/notices") && init?.method === "POST") return new Response(JSON.stringify(NOTICE), { status: 201 });
        if (url.endsWith("/notices")) return new Response(JSON.stringify([NOTICE]));
        if (url.startsWith("/api/message-templates")) return new Response(JSON.stringify(TEMPLATES));
        if (url === "/api/stores/st1") return new Response(JSON.stringify({ id: "st1", name: "Kemova Medina" }));
        return base(url, init);
      });
    };

    it("suggests «Listo para recoger» on a finished order, opens WhatsApp and keeps it on the order", async () => {
      const openWindow = vi.fn();
      vi.stubGlobal("open", openWindow);
      extra({ status: "finalizado", finishedAt: new Date().toISOString() });
      render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
      await act(async () => {});
      fireEvent.click(screen.getByRole("button", { name: "Avisar al cliente" }));
      await act(async () => {});
      expect(fetchMock.mock.calls.map((c) => c[0])).toContain("/api/message-templates?storeId=st1");
      expect(screen.getByRole("radio", { name: /Listo para recoger · sugerida/ })).toHaveProperty("checked", true);
      const text = screen.getByLabelText("Texto que se envía") as HTMLTextAreaElement;
      expect(text.value).toMatch(/^Hola Lucía, tu iPhone 13 \(MP-0142\) está listo\. Quedan 90,00\s€\. Kemova Medina$/);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Abrir WhatsApp" }));
      });
      expect(openWindow).toHaveBeenCalledWith(
        `https://wa.me/34612345678?text=${encodeURIComponent(text.value)}`,
        "_blank",
        "noopener",
      );
      const post = fetchMock.mock.calls.find(([u, i]) => u === "/api/service-orders/o1/notices" && (i as RequestInit)?.method === "POST");
      expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({ trigger: "ready", body: text.value });
      expect(screen.getByRole("status").textContent).toBe("Aviso «Listo para recoger» apuntado en el historial.");
      expect(onChanged).toHaveBeenCalled();
    });

    it("opens WhatsApp with the text for the order's status, without noting it", async () => {
      extra({ status: "cancelado" });
      render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
      await act(async () => {});
      expect(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toBe(
        `https://wa.me/34612345678?text=${encodeURIComponent("Hola Lucía, MP-0142 cancelada. Kemova Medina")}`,
      );
      expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/notices") && (i as RequestInit)?.method === "POST")).toBe(false);
    });

    it("shows each notice sent in the history, with who sent it and the text", async () => {
      extra();
      render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
      await act(async () => {});
      tab("Historial");
      const entry = screen.getByText("Aviso «Recibido» por WhatsApp").closest("li");
      expect(entry?.textContent).toMatch(/Ana Rojo · 29\/10\/2026 \d\d:00/);
      expect(screen.getByText("Ver texto").closest("details")?.textContent).toContain("Hola Lucía, recibido.");
    });

    it("cannot send a notice without a phone and points to adding one", async () => {
      extra({ client: { ...ORDER.client, phoneNumber: null } });
      render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
      await act(async () => {});
      tab(NOTES_TAB);
      expect(screen.getByRole("button", { name: "Enviar aviso" })).toHaveProperty("disabled", true);
      screen.getByText("El cliente no tiene teléfono");
      expect(screen.getByRole("link", { name: "Añadir" }).getAttribute("href")).toBe("/clientes?cliente=c1");
    });
  });
});

it("says which order a warranty claim comes from", async () => {
  await open({ warrantyOfId: "o0", warrantyOf: { id: "o0", code: "MP-0098" } });
  expect(screen.getByText(/^Garantía de/).textContent).toBe("Garantía de MP-0098");
  expect(screen.getByRole("link", { name: "MP-0098" }).getAttribute("href")).toBe("/ordenes?orden=o0");
});

describe("OrderPanel · garantía no procede", () => {
  const claim = { warrantyOfId: "o0", warrantyOf: { id: "o0", code: "MP-0098" } };

  it("is only offered on a warranty claim", async () => {
    await open();
    more();
    expect(screen.queryByRole("button", { name: "Garantía no procede…" })).toBeNull();
  });

  it("marks the claim as not covered with a reason", async () => {
    await open(claim);
    more();
    fireEvent.click(screen.getByRole("button", { name: "Garantía no procede…" }));
    const submit = screen.getByRole("button", { name: "Marcar «no procede»" });
    expect(submit.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Por qué no procede la garantía"), {
      target: { value: " Golpe en la pantalla nueva " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Marcar «no procede»" }));
    await act(async () => {});
    expect(patches()).toEqual([["/api/service-orders/o1", { warrantyRejectedReason: "Golpe en la pantalla nueva" }]]);
  });

  it("shows why it does not apply and can undo it", async () => {
    await open({ ...claim, warrantyRejectedReason: "Golpe" });
    expect(screen.getByText(/^Garantía de/).textContent).toBe("Garantía de MP-0098 · no procede: Golpe");
    more();
    fireEvent.click(screen.getByRole("button", { name: "La garantía sí procede" }));
    await act(async () => {});
    expect(patches()).toEqual([["/api/service-orders/o1", { warrantyRejectedReason: null }]]);
  });
});

describe("OrderPanel · devolver cobro", () => {
  const charge = (id: string, amount: string, extra: Partial<OrderPayment> = {}): OrderPayment => ({
    id,
    kind: "charge",
    amount,
    method: "card",
    note: null,
    createdAt: "2026-10-29T09:58:00Z",
    createdBy: null,
    refunded: "0.00",
    dayClosed: false,
    ...extra,
  });
  // A fresh response each time: the panel reloads the payments after a refund.
  const withPayments = (payments: OrderPayment[]) => {
    serve();
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url === "/api/service-orders/o1/payments" && init?.method !== "POST"
        ? new Response(JSON.stringify(payments))
        : base(url, init),
    );
  };
  const refunds = () =>
    fetchMock.mock.calls
      .filter(([url, init]) => String(url).endsWith("/payments") && (init as RequestInit | undefined)?.method === "POST")
      .map(([, init]) => JSON.parse((init as RequestInit).body as string));
  const norm = (s: string | null) => (s ?? "").replace(/\s/g, " ");

  it("is not offered with nothing left to give back", async () => {
    withPayments([charge("p1", "59.00", { refunded: "59.00" })]);
    await open();
    tab(/^Pagos/);
    expect(screen.queryByRole("button", { name: "Devolver cobro…" })).toBeNull();
  });

  it("gives back the charge with a reason and shows the result in place", async () => {
    withPayments([charge("p1", "59.00")]);
    await open();
    tab(/^Pagos/);
    fireEvent.click(screen.getByRole("button", { name: "Devolver cobro…" }));
    expect((screen.getByLabelText("Importe a devolver") as HTMLInputElement).value).toBe("59,00");
    expect((screen.getByLabelText("Tarjeta") as HTMLInputElement).checked).toBe(true);
    const submit = screen.getByRole("button", { name: /^Devolver 59,00\s€$/ });
    expect(submit.hasAttribute("disabled")).toBe(true);
    screen.getByText("Escribe el motivo.");

    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "  Funda no disponible " } });
    fireEvent.click(screen.getByRole("button", { name: /^Devolver 59,00\s€$/ }));
    await act(async () => {});
    expect(refunds()).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        kind: "refund",
        amount: 59,
        method: "card",
        note: "Funda no disponible",
        refundOf: "p1",
      },
    ]);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(norm(screen.getByRole("status", { name: "Devolución registrada" }).textContent)).toContain(
      "Devueltos 59,00 € por tarjeta · pendiente 149,00 €",
    );
    fireEvent.click(screen.getByRole("button", { name: "Hecho" }));
    expect(screen.queryByRole("status", { name: "Devolución registrada" })).toBeNull();
  });

  it("chooses among several charges, the last one first, up to what is left", async () => {
    withPayments([charge("p1", "59.00", { method: "cash" }), charge("p2", "40.00", { refunded: "10.00" })]);
    await open();
    tab(/^Pagos/);
    fireEvent.click(screen.getByRole("button", { name: "Devolver cobro…" }));
    const [first, second] = screen.getAllByRole("radio", { name: /€/ }) as HTMLInputElement[];
    expect(second.checked).toBe(true);
    expect(norm(second.parentElement!.textContent)).toContain("quedan 30,00 €");
    expect((screen.getByLabelText("Importe a devolver") as HTMLInputElement).value).toBe("30,00");

    fireEvent.click(first);
    expect((screen.getByLabelText("Importe a devolver") as HTMLInputElement).value).toBe("59,00");
    expect((screen.getByLabelText("Efectivo") as HTMLInputElement).checked).toBe(true);
    fireEvent.change(screen.getByLabelText("Importe a devolver"), { target: { value: "60" } });
    screen.getByText(/^Máximo 59,00\s€\.$/);
  });

  it("gives saldo a favor back to the saldo, with no method to choose", async () => {
    withPayments([charge("p1", "20.00", { method: "credit" })]);
    await open();
    tab(/^Pagos/);
    fireEvent.click(screen.getByRole("button", { name: "Devolver cobro…" }));
    screen.getByText("Se pagó con saldo a favor: vuelve al saldo del cliente.");
    expect(screen.queryByLabelText("Tarjeta")).toBeNull();
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Error" } });
    fireEvent.click(screen.getByRole("button", { name: /^Devolver 20,00\s€$/ }));
    await act(async () => {});
    expect(refunds()[0]).toMatchObject({ method: "credit", refundOf: "p1" });
  });

  it("a store account cannot give back a charge of a closed cash day", async () => {
    withPayments([charge("p1", "59.00", { dayClosed: true })]);
    await open();
    tab(/^Pagos/);
    fireEvent.click(screen.getByRole("button", { name: "Devolver cobro…" }));
    screen.getByText("Este cobro es de un día de caja ya cerrado: lo devuelve el administrador.");
    expect(screen.getByRole("button", { name: "Devolver" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByLabelText("Motivo")).toBeNull();
  });

  it("a partner gives back a charge of any day", async () => {
    role = "SUPER_ADMIN";
    withPayments([charge("p1", "59.00", { dayClosed: true })]);
    await open();
    tab(/^Pagos/);
    fireEvent.click(screen.getByRole("button", { name: "Devolver cobro…" }));
    expect(screen.queryByText(/día de caja ya cerrado/)).toBeNull();
    screen.getByLabelText("Motivo");
  });

  it("retries a lost refund with the same id and says not to hand the money yet", async () => {
    withPayments([charge("p1", "59.00")]);
    await open();
    tab(/^Pagos/);
    fireEvent.click(screen.getByRole("button", { name: "Devolver cobro…" }));
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Funda" } });
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError("Failed to fetch");
    });
    fireEvent.click(screen.getByRole("button", { name: /^Devolver 59,00\s€$/ }));
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toBe(
      "No se ha registrado la devolución. No devuelvas el dinero todavía: reintenta.",
    );
    fireEvent.click(screen.getByRole("button", { name: /^Devolver 59,00\s€$/ }));
    await act(async () => {});
    const [a, b] = refunds();
    expect(b.id).toBe(a.id);
  });

  it("offers a quote for a device in the workshop, or links the one it has", async () => {
    expect(canQuote({ status: "en_progreso", quote: null })).toBe(true);
    expect(canQuote({ status: "finalizado", quote: null })).toBe(false);
    expect(canQuote({ status: "pendiente_cliente", quote: { id: "q1", code: "MP-P0031", status: "sent" } })).toBe(false);

    serve();
    render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
    await act(async () => {});
    more();
    expect(screen.getByRole("link", { name: "Hacer presupuesto" }).getAttribute("href")).toBe(
      "/presupuestos?presupuesto=nuevo&orden=o1",
    );
    cleanup();

    serve({ "/api/service-orders/o1": new Response(JSON.stringify({ ...ORDER, quote: { id: "q1", code: "MP-P0031", status: "sent" } })) });
    render(<OrderPanel id="o1" code="MP-0142" fullHref="/serviceOrders/o1" onClose={onClose} onChanged={onChanged} />);
    await act(async () => {});
    more();
    expect(screen.queryByRole("link", { name: "Hacer presupuesto" })).toBeNull();
    expect(screen.getByRole("link", { name: "Presupuesto MP-P0031" }).getAttribute("href")).toBe("/presupuestos?presupuesto=q1");
  });
});
