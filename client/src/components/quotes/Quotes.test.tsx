import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QuotesPage } from "./QuotesPage";
import { QuoteDocument } from "./QuoteDocument";
import { rejectNotice, renewNotice } from "./QuoteActions";
import {
  daysLeft,
  formatDay,
  linesTotal,
  orderText,
  quoteWhatsappText,
  validityText,
  whatsappLink, type QuoteDetail, type QuoteListPage } from "./quotes";

const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
  usePathname: () => "/presupuestos",
  useSearchParams: () => new URLSearchParams(search),
}));

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const LIST: QuoteListPage = {
  rows: [
    {
      id: "q1",
      code: "MP-P0031",
      status: "sent",
      clientName: "Aitor Etxeberria",
      clientPhone: "688 450 117",
      device: "Apple MacBook Air M1",
      total: "435.00",
      validUntil: "2026-11-27",
      createdAt: "2026-10-28T10:00:00Z",
    },
  ],
  total: 1,
  page: 1,
  pageSize: 50,
  counts: { all: 1, draft: 0, sent: 1, accepted: 0, rejected: 0, expired: 0 },
};

const DETAIL: QuoteDetail = {
  id: "q1",
  code: "MP-P0031",
  storeId: "st1",
  status: "sent",
  clientId: null,
  clientName: "Aitor Etxeberria",
  clientPhone: "688 450 117",
  brand: "Apple",
  model: "MacBook Air M1",
  fault: "Daño por líquido",
  total: "435.00",
  diagnosticFee: "20.00",
  validUntil: "2026-11-27",
  sentAt: "2026-10-28T10:05:00Z",
  decidedAt: null,
  createdAt: "2026-10-28T10:00:00Z",
  createdBy: { fullName: "Daniel" },
  order: null,
  lines: [
    { id: "l1", serviceId: null, description: "Reparación de placa base", quality: null, unitPrice: "380.00" },
    { id: "l2", serviceId: "s1", description: "Limpieza por líquido", quality: "original", unitPrice: "55.00" },
  ],
};

beforeEach(() => {
  search = "";
  replace.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("quote helpers", () => {
  it("counts the days left in Spain and words the validity", () => {
    expect(daysLeft("2026-11-27", "2026-10-29")).toBe(29);
    expect(formatDay("2026-11-27")).toBe("27/11/2026");
    expect(validityText({ status: "sent", validUntil: "2026-11-27" }, "2026-10-29")).toBe(
      "Válido hasta 27/11/2026 · 29 días",
    );
    expect(validityText({ status: "sent", validUntil: "2026-11-27" }, "2026-11-27")).toContain("último día");
    expect(validityText({ status: "expired", validUntil: "2026-10-01" })).toBe("Caducó el 01/10/2026");
  });

  it("writes the WhatsApp message and links Spanish numbers with +34", () => {
    const text = quoteWhatsappText(DETAIL);
    expect(text).toBe(
      "Hola Aitor, te enviamos el presupuesto MP-P0031 para tu MacBook Air M1: 435,00\u00a0€. " +
        "Válido hasta el 27/11/2026. Responde «Acepto» para empezar la reparación.\nKemova",
    );
    expect(whatsappLink("688 450 117", "hola")).toBe("https://wa.me/34688450117?text=hola");
    expect(whatsappLink("+351 912 345 678", "x")).toBe("https://wa.me/351912345678?text=x");
    expect(whatsappLink("0033 6 12 34 56 78", "x")).toBe("https://wa.me/33612345678?text=x");
    expect(whatsappLink("12345", "x")).toBeNull();
  });

  it("says which prices moved on renewal", () => {
    expect(renewNotice([])).toContain("no han cambiado");
    expect(renewNotice([{ description: "Batería", before: "100.00", after: "120.00" }])).toMatch(
      /Batería: 100,00\s€ → 120,00\s€/,
    );
  });

  it("says what the quote's order is to it and what rejecting does to it", () => {
    const order = { id: "o1", code: "MP-0144" };
    expect(orderText({ status: "sent", order: null })).toBeNull();
    expect(orderText({ status: "sent", order })).toBe("Para la orden MP-0144, que espera la respuesta del cliente.");
    expect(orderText({ status: "rejected", order })).toBe("Rechazado: la orden MP-0144 se devuelve sin reparar.");
    expect(rejectNotice(null, 20)).toBe("Marcado como rechazado.");
    expect(rejectNotice("MP-0144", 0)).toBe("Rechazado. La orden MP-0144 queda finalizada sin reparar, lista para devolver.");
    expect(rejectNotice("MP-0144", 20)).toMatch(/lista para devolver\. Cobra el diagnóstico \(20,00\s€\) al devolverlo\.$/);
  });

  it("adds the lines in cents", () => {
    expect(linesTotal([{ unitPrice: 0.1 }, { unitPrice: 0.2 }, { unitPrice: null }])).toBe(0.3);
  });
});

describe("QuotesPage", () => {
  it("lists the quotes with their counts and opens one beside the list", async () => {
    search = "presupuesto=q1";
    fetchMock.mockImplementation(async (url: string) => (url.endsWith("/quotes/q1") ? json(DETAIL) : json(LIST)));
    render(<QuotesPage />);
    await act(async () => {});

    expect(screen.getByRole("tab", { name: /Enviado\s*1/ })).toBeTruthy();
    const list = screen.getByRole("region", { name: "Lista de presupuestos" });
    expect(within(list).getByText("Aitor Etxeberria")).toBeTruthy();

    const detail = screen.getByRole("article", { name: "Presupuesto MP-P0031" });
    expect(within(detail).getByText("Reparación de placa base")).toBeTruthy();
    expect(within(detail).getByText("Original")).toBeTruthy();
    expect(within(detail).getByText(/Si no se acepta, se cobra el diagnóstico \(20,00\s€\)/)).toBeTruthy();
    expect(within(detail).getByRole("link", { name: /convertir en orden/ }).getAttribute("href")).toBe(
      "/ordenes/nueva?presupuesto=q1",
    );
    expect(within(detail).getByRole("link", { name: "Imprimir" }).getAttribute("href")).toBe(
      "/presupuestos/q1/imprimir",
    );
    expect(within(detail).getByRole("button", { name: "Descargar PDF" })).toBeTruthy();
    // Only a draft can be edited.
    expect(within(detail).queryByRole("button", { name: "Editar" })).toBeNull();

    fireEvent.click(within(list).getByRole("button", { name: /MP-P0031/ }));
    expect(replace).toHaveBeenCalledWith("/presupuestos?presupuesto=q1", { scroll: false });
  });

  it("says how to start when there are none", async () => {
    fetchMock.mockImplementation(async () =>
      json({ ...LIST, rows: [], total: 0, counts: { ...LIST.counts, all: 0, sent: 0 } }),
    );
    render(<QuotesPage />);
    await act(async () => {});
    expect(screen.getByText("Aún no hay presupuestos")).toBeTruthy();
  });

  it("creates a draft from a rate and a free line", async () => {
    vi.useFakeTimers();
    search = "presupuesto=nuevo";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/services/rates"))
        return json([
          { id: "s9", name: "Batería Galaxy A54", price: "55.00", quality: "compatible", model: null },
        ]);
      if (init?.method === "POST") return json({ ...DETAIL, id: "q7", status: "draft" }, 201);
      return json(LIST);
    });
    render(<QuotesPage />);
    await act(async () => {});
    const form = screen.getByRole("form", { name: "Nuevo presupuesto" });
    const create = () => within(form).getByRole("button", { name: "Crear borrador" }) as HTMLButtonElement;
    expect(create().disabled).toBe(true);
    expect(create().getAttribute("aria-describedby")).toBeTruthy();

    fireEvent.change(within(form).getByLabelText(/^Nombre/), { target: { value: "Lucía" } });
    fireEvent.change(within(form).getByLabelText(/^Teléfono/), { target: { value: "612 345 678" } });
    fireEvent.change(within(form).getByLabelText(/^Modelo/), { target: { value: "Galaxy A54" } });
    fireEvent.change(within(form).getByLabelText("Añadir tarifa"), { target: { value: "bateria a54" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    fireEvent.click(within(form).getByRole("button", { name: /Batería Galaxy A54/ }));
    fireEvent.click(within(form).getByRole("button", { name: "Línea libre" }));
    fireEvent.change(within(form).getByLabelText("Concepto 2"), { target: { value: "Protector" } });
    fireEvent.change(within(form).getByLabelText("Importe 2"), { target: { value: "9,90" } });
    expect(within(form).getByRole("combobox", { name: "Calidad 1" }).textContent).toContain("Compatible");
    fireEvent.click(within(form).getByRole("combobox", { name: "Calidad 2" }));
    fireEvent.click(screen.getByRole("option", { name: "Original" }));
    expect(within(form).getByLabelText("Total del presupuesto").textContent).toMatch(/64,90\s€/);

    await act(async () => {
      fireEvent.click(create());
    });
    const post = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "POST");
    expect(post?.[0]).toBe("/api/quotes");
    expect(JSON.parse((post?.[1] as RequestInit).body as string)).toEqual({
      clientId: null,
      clientName: "Lucía",
      clientPhone: "612 345 678",
      brand: null,
      model: "Galaxy A54",
      fault: null,
      diagnosticFee: null,
      lines: [
        { serviceId: "s9", description: "Batería Galaxy A54", quality: "compatible", qualityNote: null, unitPrice: 55 },
        { serviceId: null, description: "Protector", quality: "original", qualityNote: null, unitPrice: 9.9 },
      ],
    });
    expect(replace).toHaveBeenCalledWith("/presupuestos?presupuesto=q7", { scroll: false });
    vi.useRealTimers();
  });

  const posts = () =>
    fetchMock.mock.calls
      .filter((c) => ["POST", "DELETE"].includes((c[1] as RequestInit | undefined)?.method ?? ""))
      .map((c) => `${(c[1] as RequestInit).method} ${c[0]}`);

  it("sends a draft by WhatsApp and marks it as sent", async () => {
    search = "presupuesto=q1";
    const draft = { ...DETAIL, status: "draft" as const };
    const openWindow = vi.fn();
    vi.stubGlobal("open", openWindow);
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ ...DETAIL, status: "sent" });
      return url.endsWith("/quotes/q1") ? json(draft) : json(LIST);
    });
    render(<QuotesPage />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Enviar por WhatsApp" }));
    });
    expect(openWindow.mock.calls[0][0]).toMatch(/^https:\/\/wa\.me\/34688450117\?text=Hola%20Aitor/);
    expect(posts()).toEqual(["POST /api/quotes/q1/send"]);
    expect(screen.getByRole("status").textContent).toBe("Marcado como enviado.");
  });

  it("renews an expired quote, and deletes only after confirming", async () => {
    search = "presupuesto=q1";
    const expired = { ...DETAIL, status: "expired" as const };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST")
        return json({ quote: { ...DETAIL, status: "draft" }, changes: [{ description: "Limpieza", before: "50.00", after: "55.00" }] });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      return url.endsWith("/quotes/q1") ? json(expired) : json(LIST);
    });
    render(<QuotesPage />);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: /WhatsApp/ })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Renovar 30 días" }));
    });
    expect(posts()).toEqual(["POST /api/quotes/q1/renew"]);
    expect(screen.getByRole("status").textContent).toContain("Limpieza");

    fireEvent.click(screen.getByRole("button", { name: "Borrar" }));
    expect(posts()).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    });
    expect(posts()).toContain("DELETE /api/quotes/q1");
    expect(replace).toHaveBeenLastCalledWith("/presupuestos", { scroll: false });
  });

  it("offers nothing to change on an accepted quote", async () => {
    search = "presupuesto=q1";
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/quotes/q1")
        ? json({ ...DETAIL, status: "accepted", order: { id: "o1", code: "MP-0144" } })
        : json(LIST),
    );
    render(<QuotesPage />);
    await act(async () => {});
    expect(screen.getByText(/Aceptado: es la orden MP-0144\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver orden" }).getAttribute("href")).toBe("/ordenes?orden=o1");
    expect(screen.queryByRole("button", { name: "Borrar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rechazado" })).toBeNull();
  });

  it("prints the quote with its lines, validity and diagnostic, and no signature", () => {
    const store = {
      id: "st1",
      name: "Kemova Medina",
      city: "Medina de Pomar",
      address: "C/ Mayor 1",
      phone: "947 000 000",
      email: null,
      legalName: null,
      taxId: null,
      warrantyDays: 90,
    };
    render(<QuoteDocument quote={DETAIL} store={store} />);
    const doc = screen.getByRole("article", { name: "Documento MP-P0031" });
    expect(doc.textContent).toContain("Limpieza por líquido (original)");
    expect(doc.textContent).toMatch(/Total435,00\s€/);
    expect(doc.textContent).toContain("Válido hasta el 27/11/2026.");
    expect(doc.textContent).toMatch(/se cobra el diagnóstico \(20,00\s€\)/);
    expect(doc.textContent).toContain("Garantía de la reparación: 90 días");
    expect(doc.textContent).not.toMatch(/firma/i);
  });

  it("starts a new quote with the rate chosen in Tarifas", async () => {
    search = "presupuesto=nuevo&servicio=s9";
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/services/s9")
        ? json({ id: "s9", name: "Batería Galaxy A54", price: "55.00", quality: "original" })
        : json(LIST),
    );
    render(<QuotesPage />);
    await act(async () => {});
    const form = screen.getByRole("form", { name: "Nuevo presupuesto" });
    expect((within(form).getByLabelText("Concepto 1") as HTMLInputElement).value).toBe("Batería Galaxy A54");
    expect(within(form).getByLabelText("Total del presupuesto").textContent).toMatch(/55,00\s€/);
  });

  it("makes a quote for an order with its client and device, and sends the order id", async () => {
    search = "presupuesto=nuevo&orden=o7";
    const ORDER = {
      id: "o7",
      code: "MP-0150",
      client: { id: "c7", firstName: "Aitor", lastName: "Etxeberria", phoneNumber: "688 450 117" },
      device: { brand: "Apple", model: "MacBook Air M1" },
      reportedFaults: ["liquid_damage"],
      faultNotes: "Café en el teclado",
    };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ ...DETAIL, status: "draft", order: { id: "o7", code: "MP-0150" } }, 201);
      if (url.endsWith("/service-orders/o7")) return json(ORDER);
      return json(LIST);
    });
    render(<QuotesPage />);
    await act(async () => {});
    const form = screen.getByRole("form", { name: "Presupuesto de la orden MP-0150" });
    within(form).getByText("Aitor Etxeberria");
    // The order's client cannot be swapped from its quote.
    expect(within(form).queryByRole("button", { name: "Cambiar" })).toBeNull();
    expect((within(form).getByLabelText(/^Modelo/) as HTMLInputElement).value).toBe("MacBook Air M1");
    expect((within(form).getByLabelText("Avería") as HTMLInputElement).value).toContain("Café en el teclado");
    within(form).getByText(/La orden pasa a «Pendiente cliente»/);
    fireEvent.click(within(form).getByRole("button", { name: "Línea libre" }));
    fireEvent.change(within(form).getByLabelText("Concepto 1"), { target: { value: "Placa base" } });
    fireEvent.change(within(form).getByLabelText("Importe 1"), { target: { value: "380" } });
    await act(async () => {
      fireEvent.submit(form);
    });
    const post = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "POST");
    expect(post?.[0]).toBe("/api/quotes");
    const sent = JSON.parse(String((post?.[1] as RequestInit).body));
    expect(sent).toMatchObject({ orderId: "o7", clientName: "Aitor Etxeberria" });
    expect(sent).not.toHaveProperty("clientId");
  });

  it("finds a registered client as in the intake and links it", async () => {
    vi.useFakeTimers();
    search = "presupuesto=nuevo";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/clients/search"))
        return json([
          { id: "c3", firstName: "Marta", lastName: "Sanz", phoneNumber: "611 222 333" },
          { id: "c4", firstName: "Mario", lastName: null, phoneNumber: null },
        ]);
      if (init?.method === "POST") return json({ ...DETAIL, id: "q8", status: "draft" }, 201);
      return json(LIST);
    });
    render(<QuotesPage />);
    await act(async () => {});
    const form = screen.getByRole("form", { name: "Nuevo presupuesto" });
    fireEvent.change(within(form).getByLabelText(/^Buscar cliente/), { target: { value: "mar" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/clients/search?q=mar"))).toBe(true);

    // Without a phone, the quote asks for one to be sent.
    fireEvent.click(within(form).getByRole("option", { name: /Mario/ }).querySelector("button")!);
    within(form).getByLabelText(/^Teléfono para enviar/);
    fireEvent.click(within(form).getByRole("button", { name: "Cambiar" }));

    fireEvent.change(within(form).getByLabelText(/^Buscar cliente/), { target: { value: "marta" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    fireEvent.click(within(form).getByRole("option", { name: /Marta Sanz/ }).querySelector("button")!);
    within(form).getByText("Marta Sanz");
    expect(within(form).queryByLabelText(/^Teléfono para enviar/)).toBeNull();
    fireEvent.change(within(form).getByLabelText(/^Modelo/), { target: { value: "iPhone 12" } });
    fireEvent.click(within(form).getByRole("button", { name: "Línea libre" }));
    fireEvent.change(within(form).getByLabelText("Concepto 1"), { target: { value: "Batería" } });
    fireEvent.change(within(form).getByLabelText("Importe 1"), { target: { value: "59" } });
    await act(async () => {
      fireEvent.submit(form);
    });
    const post = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "POST");
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toMatchObject({
      clientId: "c3",
      clientName: "Marta Sanz",
      clientPhone: "611 222 333",
    });
    vi.useRealTimers();
  });

  it("answers a quote made for an order here, not at intake", async () => {
    search = "presupuesto=q1";
    const forOrder = { ...DETAIL, order: { id: "o7", code: "MP-0150" } };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ ...forOrder, status: url.endsWith("/accept") ? "accepted" : "rejected" });
      return url.endsWith("/quotes/q1") ? json(forOrder) : json(LIST);
    });
    render(<QuotesPage />);
    await act(async () => {});
    screen.getByText(/Para la orden MP-0150, que espera la respuesta del cliente\./);
    expect(screen.queryByRole("link", { name: /convertir en orden/ })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Aceptado" }));
    });
    expect(posts()).toEqual(["POST /api/quotes/q1/accept"]);
    expect(screen.getByRole("status").textContent).toBe("Aceptado. La orden MP-0150 vuelve a «En progreso» con este precio.");
  });

  it("leads to the order to charge the diagnostic once a quote for an order is turned down", async () => {
    search = "presupuesto=q1";
    const rejected = { ...DETAIL, status: "rejected" as const, order: { id: "o7", code: "MP-0150" } };
    fetchMock.mockImplementation(async (url: string) => (url.endsWith("/quotes/q1") ? json(rejected) : json(LIST)));
    render(<QuotesPage />);
    await act(async () => {});
    expect(screen.getByRole("link", { name: /^Cobrar diagnóstico 20,00\s€$/ }).getAttribute("href")).toBe("/ordenes?orden=o7");
    cleanup();

    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/quotes/q1") ? json({ ...rejected, diagnosticFee: null }) : json(LIST),
    );
    render(<QuotesPage />);
    await act(async () => {});
    expect(screen.queryByRole("link", { name: /Cobrar diagnóstico/ })).toBeNull();
  });
});
