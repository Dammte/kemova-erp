import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { IntakeForm } from "./IntakeForm";
import { draftKey, saveDraft } from "./intakeDraft";
import { SEARCH_DELAY_MS } from "./ClientPicker";
import { RATES_DELAY_MS, ratesOfModel } from "./modelRates";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
let role: "SUPER_ADMIN" | "STORE_ADMIN" = "STORE_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "u1", role } }) }));

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const LUCIA = { id: "c1", firstName: "Lucía", lastName: "Fernández", phoneNumber: "612345678", dniType: null, dni: null };
const SERVICES = [
  { id: "s1", name: "Diagnóstico", price: "20.00" },
  { id: "s2", name: "Cambio de pantalla iPhone 13", price: "149.00" },
  { id: "s3", name: "Cambio de pantalla Galaxy A54", price: "119.00" },
];
const IPHONE = { id: "d1", type: "movil", brand: "Apple", model: "iPhone 13", imei: "356789104521337", createdAt: "2026-10-01T10:00:00Z" };

beforeEach(() => {
  role = "STORE_ADMIN";
  window.localStorage.clear();
  vi.useFakeTimers();
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const create = () => screen.getByRole("button", { name: "Crear orden" });
const posted = () => {
  const call = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "POST");
  return call && { url: call[0] as string, body: JSON.parse((call[1] as RequestInit).body as string) };
};

async function search(text: string) {
  fireEvent.change(screen.getByRole("combobox"), { target: { value: text } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS);
  });
}

describe("IntakeForm", () => {
  it("says what is missing and blocks creating until it is there", () => {
    render(<IntakeForm />);
    const summary = within(screen.getByRole("complementary", { name: "Resumen" }));
    expect(summary.getByRole("button", { name: "Cliente" })).toBeTruthy();
    expect(summary.getByRole("button", { name: "Avería (elige un síntoma)" })).toBeTruthy();
    expect((create() as HTMLButtonElement).disabled).toBe(true);
  });

  it("marks a complete block and keeps the rarely used details folded (design R3 3.5)", () => {
    render(<IntakeForm />);
    const fault = screen.getByRole("heading", { name: /^Avería/ });
    expect(fault.textContent).not.toContain("completo");
    fireEvent.click(screen.getByLabelText("Pantalla"));
    expect(fault.textContent).toContain("completo");
    const summary = within(screen.getByRole("complementary", { name: "Resumen" }));
    expect(summary.getByText("Avería").nextElementSibling?.textContent).toBe("Pantalla");

    const details = screen.getByText("Más detalles").closest("details")!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("estado físico, accesorios y observaciones");
    // Priority is out of «Más detalles», on the fault, and starts at «Media».
    const priority = screen.getByRole("group", { name: "Prioridad" });
    expect(details.contains(priority)).toBe(false);
    expect(within(priority).getByLabelText("Media")).toHaveProperty("checked", true);
  });

  it("goes step by step on the phone, with what was chosen as chips (design R3 3.5)", () => {
    render(<IntakeForm />);
    const steps = within(screen.getByRole("navigation", { name: "Pasos" }));
    expect(screen.getByText("1 de 5")).toBeTruthy();
    expect(steps.getByRole("button", { name: "Cliente" }).getAttribute("aria-current")).toBe("step");
    expect(screen.queryByRole("button", { name: "Atrás" })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "Siguiente: Equipo" }));
    fireEvent.click(screen.getByRole("button", { name: "Siguiente: Avería" }));
    expect(screen.getByText("3 de 5")).toBeTruthy();
    expect(steps.getByRole("button", { name: "Avería" }).getAttribute("aria-current")).toBe("step");
    fireEvent.click(screen.getByLabelText("Pantalla"));
    fireEvent.click(screen.getByRole("button", { name: "Siguiente: Precio" }));
    // The fault chosen in the step before shows on top and goes back to it.
    fireEvent.click(within(screen.getByRole("list", { name: "Elegido" })).getByRole("button", { name: "Pantalla" }));
    expect(screen.getByText("3 de 5")).toBeTruthy();

    fireEvent.click(steps.getByRole("button", { name: "Revisar" }));
    expect(screen.queryByRole("button", { name: /^Siguiente/ })).toBeNull();
    // «Revisar» ends in «Crear orden», blocked while something is missing.
    const last = screen.getAllByRole("button", { name: "Crear orden" });
    expect(last).toHaveLength(2);
    expect(last.every((b) => (b as HTMLButtonElement).disabled)).toBe(true);

    // A «Falta» line takes the phone back to the step of that field.
    const summary = within(screen.getByRole("complementary", { name: "Resumen" }));
    fireEvent.click(summary.getByRole("button", { name: "Cliente" }));
    expect(screen.getByText("1 de 5")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Siguiente: Equipo" }));
    fireEvent.click(screen.getByRole("button", { name: "Atrás" }));
    expect(steps.getByRole("button", { name: "Cliente" }).getAttribute("aria-current")).toBe("step");
  });

  it("creates an order for a returning client's device in a few taps", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/clients/search")) return json([LUCIA]);
      if (url.includes("/devices/client/c1")) return json([IPHONE]);
      if (url.includes("/services")) return json(SERVICES);
      if (init?.method === "POST") return json({ id: "o9" }, 201);
      return json({});
    });
    render(<IntakeForm />);
    await search("lucía");
    fireEvent.click(screen.getByRole("button", { name: /Lucía Fernández/ }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: /Apple iPhone 13/ }));
    fireEvent.click(screen.getByLabelText("Batería"));
    fireEvent.click(screen.getByRole("button", { name: "Funda" }));

    expect(screen.getByText("Todo listo para crear la orden.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(create());
    });
    expect(posted()).toEqual({
      url: "/api/service-orders/intake",
      body: {
        clientId: "c1",
        deviceId: "d1",
        order: {
          status: "en_progreso",
          priority: "medium",
          reportedFaults: ["battery"],
          faultNotes: null,
          physicalCondition: null,
          accessories: "Funda",
        },
      },
    });
    expect(push).toHaveBeenCalledWith("/ordenes?orden=o9&creada=1");
  });

  it("starts the order «Pendiente cliente» with the day the client comes (Daniel, 2026-12-06)", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/clients/search")) return json([LUCIA]);
      if (url.includes("/devices/client/c1")) return json([IPHONE]);
      if (url.includes("/services")) return json(SERVICES);
      if (init?.method === "POST") return json({ id: "o9" }, 201);
      return json({});
    });
    render(<IntakeForm />);
    await search("lucía");
    fireEvent.click(screen.getByRole("button", { name: /Lucía Fernández/ }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: /Apple iPhone 13/ }));
    fireEvent.click(screen.getByLabelText("Batería"));

    const start = screen.getByRole("group", { name: "Estado al crear" });
    expect(within(start).getByLabelText("En progreso")).toHaveProperty("checked", true);
    expect(screen.queryByLabelText("Día")).toBeNull();
    fireEvent.click(within(start).getByLabelText("Pendiente cliente"));
    // An hour without the day would be lost: it asks for the day.
    fireEvent.change(screen.getByLabelText(/^Hora/), { target: { value: "17:30" } });
    expect(create().getAttribute("aria-disabled") === "true" || create().hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Día"), { target: { value: "12/12/2099" } });
    fireEvent.change(screen.getByLabelText("Nota de la cita"), { target: { value: "Deja el móvil por la tarde" } });
    // Design R5 B·5.5: the summary and the line under «Crear orden» follow the choice.
    const summary = screen.getByRole("complementary", { name: "Resumen" });
    expect(within(summary).getByText("Estado").nextSibling?.textContent).toBe("Pendiente cliente · cita Sáb 12/12 · 17:30");
    within(summary).getByText(/^Ctrl \+ Intro · entra en «Pendiente cliente» con cita Sáb 12\/12 · 17:30 · después se abre el resguardo$/);
    screen.getByRole("button", { name: "Quitar cita" });
    await act(async () => {
      fireEvent.click(create());
    });
    expect(posted()?.body.order).toMatchObject({
      status: "pendiente_cliente",
      appointmentAt: new Date(2099, 11, 12, 17, 30).toISOString(),
      appointmentNote: "Deja el móvil por la tarde",
    });
  });

  it("starts a new client from the search and opens the device form", async () => {
    fetchMock.mockImplementation(async () => json([]));
    render(<IntakeForm />);
    await search("Ana 612 345 678");
    expect(screen.getByText("Ningún cliente coincide con «Ana 612 345 678».")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });

    expect((screen.getByLabelText(/^Nombre y apellidos/) as HTMLInputElement).value).toBe("Ana");
    expect(screen.queryByLabelText(/^Apellidos/)).toBeNull();
    expect(screen.getByLabelText("Tipo de documento")).toBeTruthy();
    expect((screen.getByLabelText(/^Teléfono/) as HTMLInputElement).value).toBe("612 345 678");
    expect(screen.getByLabelText(/^Modelo/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Marca/)).toBeNull();
    expect(screen.getByRole("button", { name: "Equipo: modelo" })).toBeTruthy();
  });

  it("keeps the data and offers a retry when the server refuses", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/clients/search")) return json([LUCIA]);
      if (url.includes("/devices/client/c1")) return json([IPHONE]);
      if (url.includes("/services")) return json(SERVICES);
      if (init?.method === "POST") return json({ message: "Dispositivo no encontrado" }, 404);
      return json({});
    });
    render(<IntakeForm />);
    await search("lucía");
    fireEvent.click(screen.getByRole("button", { name: /Lucía Fernández/ }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: /Apple iPhone 13/ }));
    fireEvent.click(screen.getByLabelText("Pantalla"));
    await act(async () => {
      fireEvent.click(create());
    });
    expect(screen.getByRole("alert").textContent).toContain("Dispositivo no encontrado");
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Pantalla") as HTMLInputElement).checked).toBe(true);
  });

  it("offers the price list's rates of the chosen model, and a tap adds one with its price", async () => {
    const rate = (id: string, name: string, model: string, price: string, quality: string | null = null) => ({
      id,
      name,
      category: null,
      price,
      estimatedTime: null,
      quality,
      model: { id: `m-${model}`, name: model, brand: "Apple" },
      stock: null,
    });
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/clients/search")) return json([LUCIA]);
      if (url.includes("/devices/client/c1")) return json([IPHONE]);
      if (url.includes("/services/rates?q=iPhone%2013"))
        return json([
          rate("r1", "Batería iPhone 13", "iPhone 13", "59.00", "compatible"),
          rate("r2", "Pantalla iPhone 13 Pro", "iPhone 13 Pro", "199.00"),
        ]);
      return json({});
    });
    render(<IntakeForm />);
    await search("lucía");
    fireEvent.click(screen.getByRole("button", { name: /Lucía Fernández/ }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: /Apple iPhone 13/ }));
    fireEvent.click(screen.getByLabelText("Batería"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RATES_DELAY_MS);
    });
    // The declared symptom picks the recommended rate (Daniel, 2026-12-15).
    const rates = screen.getByRole("group", { name: "Tarifa recomendada de iPhone 13" });
    // Only this model: «iPhone 13 Pro» is another one.
    const chips = within(rates).getAllByRole("button");
    expect(chips.map((c) => c.textContent)).toEqual([expect.stringMatching(/^Batería iPhone 13 · compatible59,00\s€$/)]);
    fireEvent.click(chips[0]);
    fireEvent.click(chips[0]);
    const added = screen.getByRole("list", { name: "Servicios añadidos" });
    expect(within(added).getAllByRole("listitem")).toHaveLength(1);
    expect(added.textContent).toMatch(/Batería iPhone 13 \(compatible\)59,00\s€/);
    expect(chips[0].getAttribute("aria-pressed")).toBe("true");
  });

  it("writes the services by hand or with a tap, takes a deposit and sends the money", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/clients/search")) return json([LUCIA]);
      if (url.includes("/devices/client/c1")) return json([IPHONE]);
      if (url.includes("/services")) return json(SERVICES);
      if (init?.method === "POST") return json({ id: "o9" }, 201);
      return json({});
    });
    render(<IntakeForm />);
    await search("lucía");
    fireEvent.click(screen.getByRole("button", { name: /Lucía Fernández/ }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: /Apple iPhone 13/ }));
    fireEvent.click(screen.getByLabelText("Pantalla"));

    // The row to write a service is always there.
    const entry = screen.getByLabelText("Servicio") as HTMLInputElement;
    expect(entry.value).toBe("");
    // The symptom puts its suggestion first, marked, below the row.
    const chips = screen.getByRole("group", { name: "Sugerencias" }).querySelectorAll("button");
    expect(chips[0].textContent).toBe("Cambio de pantalla");
    expect(chips[0].title).toBe("Sugerido por la avería");
    // A suggestion only writes the text; «Añadir» puts it on the list.
    fireEvent.click(screen.getByRole("button", { name: "Cambio de pantalla" }));
    expect(entry.value).toBe("Cambio de pantalla");
    expect(screen.getByRole("button", { name: "Pulsa «Añadir» para incluir «Cambio de pantalla»" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "129" } });
    fireEvent.click(screen.getByRole("button", { name: "Añadir" }));
    expect(entry.value).toBe("");
    // Anything else is written as it is said; Enter adds it too.
    fireEvent.change(entry, { target: { value: "Protector de cristal" } });
    fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "20" } });
    fireEvent.keyDown(entry, { key: "Enter" });
    // An amount that cannot be read is not added as 0; an empty one is 0 €.
    fireEvent.change(entry, { target: { value: "Funda" } });
    fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Añadir" }));
    expect(entry.value).toBe("Funda");
    fireEvent.change(screen.getByLabelText("Importe"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Añadir" }));
    expect(screen.getByRole("list", { name: "Servicios añadidos" }).textContent).toMatch(/Funda0,00\s€/);
    // A mistake is removed from the list with one tap.
    fireEvent.click(screen.getByRole("button", { name: "Quitar Funda" }));
    const added = screen.getByRole("list", { name: "Servicios añadidos" });
    expect(added.textContent).toContain("Cambio de pantalla");
    expect(added.textContent).toContain("Protector de cristal");
    expect(added.textContent).not.toContain("Funda");

    // The total is the sum, but it can be changed: the difference is an «Ajuste».
    const totalField = screen.getByLabelText("Total de la orden") as HTMLInputElement;
    expect(totalField.value).toBe("149,00");
    fireEvent.change(totalField, { target: { value: "140" } });
    expect(totalField.closest("label, div")?.parentElement?.textContent).toMatch(/Puedes cambiarlo\./);
    expect(totalField.closest("label, div")?.parentElement?.textContent).not.toMatch(/descuento|ajuste/i);
    expect(within(screen.getByRole("complementary", { name: "Resumen" })).getByText("Total").nextElementSibling?.textContent).toMatch(/140,00\s€/);

    fireEvent.change(screen.getByLabelText(/^Anticipo/), { target: { value: "200" } });
    expect(screen.getByText(/El anticipo no puede superar el total/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Anticipo mayor que el total" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/^Anticipo/), { target: { value: "59" } });
    expect(screen.getByRole("button", { name: "Forma de pago del anticipo" })).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Tarjeta"));
    expect(within(screen.getByRole("complementary", { name: "Resumen" })).getByText("Pendiente").nextElementSibling?.textContent).toMatch(/81,00\s€/);

    await act(async () => {
      fireEvent.click(create());
    });
    expect(posted()?.body.order).toMatchObject({
      lines: [
        { description: "Cambio de pantalla", unitPrice: 129 },
        { description: "Protector de cristal", unitPrice: 20 },
      ],
      totalPrice: 140,
      amountPaid: 59,
      paymentMethod: "card",
    });
  });

  it("keeps an unfinished order in this browser and offers it back", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/clients/search")) return json([LUCIA]);
      if (url.includes("/devices/client/c1")) return json([IPHONE]);
      if (url.includes("/services")) return json(SERVICES);
      if (init?.method === "POST") return json({ id: "o9" }, 201);
      return json({});
    });
    render(<IntakeForm />);
    await search("lucía");
    fireEvent.click(screen.getByRole("button", { name: /Lucía Fernández/ }));
    await act(async () => {});
    fireEvent.click(screen.getByLabelText("Batería"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(JSON.parse(window.localStorage.getItem(draftKey("u1"))!).state.faults).toEqual(["battery"]);
    // The page is closed half way and opened again.
    cleanup();
    render(<IntakeForm />);
    await act(async () => {});
    const offer = screen.getByRole("region", { name: "Orden sin terminar" });
    expect(offer.textContent).toContain("Tienes una orden sin terminar de hace un momento (Lucía Fernández · Batería)");
    await act(async () => {
      fireEvent.click(within(offer).getByRole("button", { name: "Continuar" }));
    });
    expect(screen.queryByRole("region", { name: "Orden sin terminar" })).toBeNull();
    expect((screen.getByLabelText("Batería") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /Apple iPhone 13/ }));
    await act(async () => {
      fireEvent.click(create());
    });
    expect(posted()?.body.clientId).toBe("c1");
    // Created: nothing is left to offer.
    expect(window.localStorage.getItem(draftKey("u1"))).toBeNull();
  });

  it("never keeps the unlock PIN, and «Descartar» forgets the draft", async () => {
    fetchMock.mockImplementation(async () => json([]));
    saveDraft(window.localStorage, "u1", {
      client: null,
      device: { type: "movil", brand: "Apple", model: "iPhone 13", imei: "", unlock: "code", code: "1234", pattern: "" },
      faults: [],
      faultNotes: "",
      physicalCondition: "",
      accessories: "",
      priority: "medium",
      observations: "",
      lines: [],
      draft: { description: "", price: null },
      deposit: null,
      method: null,
      waivesQuote: false,
    });
    expect(window.localStorage.getItem(draftKey("u1"))).not.toContain("1234");
    render(<IntakeForm />);
    await act(async () => {});
    const offer = screen.getByRole("region", { name: "Orden sin terminar" });
    expect(offer.textContent).toContain("El PIN o patrón de desbloqueo no se guarda.");
    fireEvent.click(within(offer).getByRole("button", { name: "Descartar" }));
    expect(screen.queryByRole("region", { name: "Orden sin terminar" })).toBeNull();
    expect(window.localStorage.getItem(draftKey("u1"))).toBeNull();
  });

  it("adds a written service when the user moves on without pressing «Añadir»", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/services")) return json(SERVICES);
      return json({});
    });
    render(<IntakeForm />);
    await act(async () => {});
    const entry = screen.getByLabelText("Servicio") as HTMLInputElement;
    const price = screen.getByLabelText("Importe");
    fireEvent.change(entry, { target: { value: "Cambio de batería" } });
    fireEvent.change(price, { target: { value: "59" } });
    // Going from the service to its amount keeps it in the row.
    fireEvent.blur(entry, { relatedTarget: price });
    expect(screen.queryByRole("list", { name: "Servicios añadidos" })).toBeNull();
    // Leaving the row puts it on the list and says so.
    fireEvent.blur(price, { relatedTarget: screen.getByLabelText(/^Anticipo/) });
    expect(screen.getByRole("list", { name: "Servicios añadidos" }).textContent).toMatch(/Cambio de batería59,00\s€/);
    expect(screen.getByRole("status").textContent).toBe("«Cambio de batería» se ha añadido a la lista.");
    expect(entry.value).toBe("");
    // An amount that cannot be read is not added as 0.
    fireEvent.change(entry, { target: { value: "Funda" } });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.change(price, { target: { value: "abc" } });
    fireEvent.blur(price, { relatedTarget: null });
    expect(entry.value).toBe("Funda");
    expect(screen.getByRole("list", { name: "Servicios añadidos" }).textContent).not.toContain("Funda");
  });

  it("warns about an open order with the same IMEI without blocking", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/clients/search")) return json([LUCIA]);
      if (url.includes("/devices/client/c1")) return json([IPHONE]);
      if (url.includes("/by-imei"))
        return json({
          openOrders: [{ id: "o1", code: "MP-0098", status: "en_progreso", createdAt: "2026-10-12T10:00:00Z" }],
          deliveries: [],
        });
      return json([]);
    });
    render(<IntakeForm />);
    await search("lucía");
    fireEvent.click(screen.getByRole("button", { name: /Lucía Fernández/ }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: /Apple iPhone 13/ }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(fetchMock.mock.calls.map((c) => c[0])).toContain("/api/service-orders/by-imei?imei=356789104521337");
    expect(screen.getByRole("status").textContent).toContain("Tiene abierta la orden MP-0098 (En progreso, 12/10/2026)");
    expect(screen.getByRole("link", { name: "MP-0098" }).getAttribute("href")).toBe("/ordenes?orden=o1");

    fireEvent.click(screen.getByRole("button", { name: "Es otro caso, seguir con el alta" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  describe("warranty detected at intake", () => {
    const delivery = (code: string, daysAgo: number, extra: object = {}) => ({
      id: `id-${code}`,
      code,
      daysAgo,
      withinWarranty: daysAgo <= 90,
      inTrash: false,
      summary: "Batería · 59,00 €",
      ...extra,
    });
    async function intakeWith(deliveries: object[]) {
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.includes("/clients/search")) return json([LUCIA]);
        if (url.includes("/devices/client/c1")) return json([IPHONE]);
        if (url.includes("/by-imei")) return json({ openOrders: [], deliveries });
        if (init?.method === "POST") return json({ id: "o9" }, 201);
        return json([]);
      });
      render(<IntakeForm />);
      await search("lucía");
      fireEvent.click(screen.getByRole("button", { name: /Lucía Fernández/ }));
      await act(async () => {});
      fireEvent.click(screen.getByRole("radio", { name: /Apple iPhone 13/ }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
    }

    it("opens the order as a warranty claim of the latest delivery", async () => {
      await intakeWith([delivery("MP-0098", 18), delivery("MP-0071", 140)]);
      expect(screen.getByRole("status").textContent).toContain(
        "Este equipo se entregó hace 18 días en MP-0098 (Batería · 59,00 €). Está dentro del plazo de garantía.",
      );
      expect(screen.queryByText(/MP-0071/)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Abrir como garantía de MP-0098" }));
      expect(screen.getByRole("status").textContent).toContain("Garantía de MP-0098");

      fireEvent.click(screen.getByLabelText("Pantalla"));
      fireEvent.click(create());
      await act(async () => {});
      expect(posted()!.body.order.warrantyOfId).toBe("id-MP-0098");
    });

    it("can drop the claim and shows every delivery on request", async () => {
      await intakeWith([delivery("MP-0098", 18), delivery("MP-0071", 140)]);
      fireEvent.click(screen.getByRole("button", { name: "Ver las 2 entregas" }));
      screen.getByText(/hace 140 días/);
      fireEvent.click(screen.getByRole("button", { name: "Abrir como garantía de MP-0098" }));
      fireEvent.click(screen.getByRole("button", { name: "Quitar, es otra avería" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
      fireEvent.click(screen.getByRole("button", { name: "Es otra avería, seguir con el alta" }));
      expect(screen.queryByRole("status")).toBeNull();
      fireEvent.click(screen.getByLabelText("Pantalla"));
      fireEvent.click(create());
      await act(async () => {});
      expect(posted()!.body.order.warrantyOfId).toBeUndefined();
    });

    it("out of the period, only a partner can open it anyway", async () => {
      await intakeWith([delivery("MP-0071", 140)]);
      expect(screen.getByRole("status").textContent).toContain(
        "Este equipo se entregó hace 140 días (MP-0071, Batería · 59,00 €). Está fuera del plazo de garantía.",
      );
      expect(screen.queryByRole("button", { name: "Abrir garantía igualmente" })).toBeNull();
      cleanup();
      role = "SUPER_ADMIN";
      await intakeWith([delivery("MP-0071", 140)]);
      fireEvent.click(screen.getByRole("button", { name: "Abrir garantía igualmente" }));
      expect(screen.getByRole("status").textContent).toContain("Garantía de MP-0071");
    });

    it("an original in the trash has to be restored first", async () => {
      await intakeWith([delivery("MP-0098", 18, { inTrash: true })]);
      expect(screen.getByRole("status").textContent).toContain(
        "La orden MP-0098 está en la Papelera. Restáurala o crea una orden normal.",
      );
      expect(screen.queryByRole("button", { name: /Abrir/ })).toBeNull();
    });
  });

  it("starts with the rate chosen in Tarifas when it comes in the address", async () => {
    window.history.replaceState(null, "", "/ordenes/nueva?servicio=s2");
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/services/s2")) return json(SERVICES[1]);
      if (url.includes("/services")) return json(SERVICES);
      return json([]);
    });
    render(<IntakeForm />);
    await act(async () => {});
    expect(screen.getByRole("list", { name: "Servicios añadidos" }).textContent).toMatch(
      /Cambio de pantalla iPhone 13149,00\s€/,
    );
    window.history.replaceState(null, "", "/");
  });

  it("starts with the client whose card opened it", async () => {
    window.history.replaceState(null, "", "/ordenes/nueva?cliente=c1");
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/clients/c1")) return json({ ...LUCIA, email: "lucia@correo.es", isActive: true });
      if (url.includes("/devices/client/c1")) return json([IPHONE]);
      return json([]);
    });
    render(<IntakeForm />);
    await act(async () => {});
    expect(screen.getByRole("radio", { name: /Apple iPhone 13/ })).toBeTruthy();
    window.history.replaceState(null, "", "/");
  });

  it("starts filled in from an accepted quote and accepts it with the order", async () => {
    window.history.replaceState(null, "", "/ordenes/nueva?presupuesto=q1");
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/quotes/q1"))
        return json({
          id: "q1",
          code: "MP-P0031",
          clientName: "Lucía Fernández",
          clientPhone: "612 345 678",
          brand: "Apple",
          model: "iPhone 13",
          fault: "Pantalla rota",
          total: "160.00",
          lines: [
            { serviceId: "s2", description: "Cambio de pantalla iPhone 13", unitPrice: "149.00" },
            { serviceId: null, description: "Protector", unitPrice: "11.00" },
          ],
        });
      if (url.includes("/clients/search")) return json([LUCIA]);
      if (init?.method === "POST") return json({ id: "o9" }, 201);
      return json([]);
    });
    render(<IntakeForm />);
    await act(async () => {});
    expect(fetchMock.mock.calls.map((c) => c[0])).toContain("/api/clients/search?q=612345678");
    expect(screen.getByRole("status").textContent).toContain("Desde el presupuesto MP-P0031");
    expect(screen.getByRole("list", { name: "Servicios añadidos" }).textContent).toMatch(/Protector11,00\s€/);

    fireEvent.click(screen.getByLabelText("Pantalla"));
    await act(async () => {
      fireEvent.click(create());
    });
    expect(posted()?.body).toMatchObject({
      clientId: "c1",
      device: { brand: "Apple", model: "iPhone 13" },
      order: {
        lines: [
          { description: "Cambio de pantalla iPhone 13", unitPrice: 149 },
          { description: "Protector", unitPrice: 11 },
        ],
        faultNotes: "Pantalla rota",
      },
      quoteId: "q1",
    });
    window.history.replaceState(null, "", "/");
  });

  it("takes the client the quote was linked to, without searching by phone", async () => {
    window.history.replaceState(null, "", "/ordenes/nueva?presupuesto=q2");
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/quotes/q2"))
        return json({
          id: "q2",
          code: "MP-P0032",
          clientId: "c1",
          clientName: "Lucía Fernández",
          clientPhone: "699 000 000",
          brand: "Apple",
          model: "iPhone 13",
          fault: null,
          total: "59.00",
          lines: [{ serviceId: null, description: "Batería", unitPrice: "59.00" }],
        });
      if (url.endsWith("/clients/c1")) return json(LUCIA);
      return json([]);
    });
    render(<IntakeForm />);
    await act(async () => {});
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls).toContain("/api/clients/c1");
    expect(urls.some((u) => u.includes("/clients/search"))).toBe(false);
    expect(screen.getAllByText("Lucía Fernández").length).toBeGreaterThan(0);
    screen.getByRole("button", { name: "Cambiar" });
    window.history.replaceState(null, "", "/");
  });
});

describe("ratesOfModel", () => {
  const r = (name: string, model: string | null, brand: string | null = "Apple") => ({
    id: name,
    name,
    category: null,
    price: "10.00",
    estimatedTime: null,
    quality: null,
    model: model ? { id: model, name: model, brand } : null,
    stock: null,
  });
  it("keeps the same model, whatever the case or spaces, of the same brand", () => {
    const rows = [r("a", "iPhone 13"), r("b", "iPhone 13 Pro"), r("c", "iphone13", null), r("d", "iPhone 13", "Xiaomi"), r("e", null)];
    expect(ratesOfModel(rows, "apple", "IPHONE 13").map((x) => x.id)).toEqual(["a", "c"]);
    expect(ratesOfModel(rows, "", "iPhone 13").map((x) => x.id)).toEqual(["a", "c", "d"]);
  });
  it("carries a store's B2B price, but not the owner's rows (they have a breakdown)", () => {
    const b2b = { net: 54, gross: 65.34, storeMargin: 27.82, storeMarginPct: 52, negative: false };
    const store = { ...r("Cambio de pantalla", "iPhone 13"), b2b };
    const owner = { ...r("Batería", "iPhone 13"), b2b, breakdown: { price: 99 } as never };
    const [a, b] = ratesOfModel([store, owner], "apple", "iPhone 13");
    expect(a.b2b).toEqual(b2b);
    expect(b.b2b).toBeUndefined();
  });
  it("offers the screen, then the battery, then the rest in the server's order", () => {
    const rows = ["Conector de carga", "Batería", "Cámara", "Cambio de pantalla"].map((n) => r(n, "iPhone 13"));
    expect(ratesOfModel(rows, "apple", "iPhone 13").map((x) => x.name)).toEqual([
      "Cambio de pantalla",
      "Batería",
      "Conector de carga",
      "Cámara",
    ]);
  });
});
