import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PaymentDialog } from "./PaymentDialog";
import type { OrderDetail } from "./orderDetail";

vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({ user: { id: "u1", role: "SUPER_ADMIN" } }),
}));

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

const fetchMock = vi.fn();
let order = ORDER;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  order = ORDER;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") return json({ id: "o1" });
    if (init?.method === "POST") {
      order = { ...ORDER, amountPaid: "149.00", balance: "0.00", paymentStatus: "paid" };
      return json({ id: "p9" }, 201);
    }
    if (url.endsWith("/payments")) return json([]);
    if (url.endsWith("/sticky-notes") || url.endsWith("/notices")) return json([]);
    return json(order);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROW = { id: "o1", code: "MP-0142", clientName: "Lucía Fernández", device: "Apple iPhone 13", balance: 90 };

describe("PaymentDialog (design R4)", () => {
  it("leads with the pending amount and a bar of what is charged", async () => {
    render(<PaymentDialog row={ROW} onClose={() => {}} onChanged={() => {}} />);
    await act(async () => {});
    expect(screen.getByRole("progressbar", { name: "Cobrado" }).getAttribute("aria-valuenow")).toBe("40");
    expect(screen.getByText(/^Cobrado 59,00\s€ · 40 % · Total 149,00\s€$/)).toBeTruthy();
  });

  it("charges with a method tile and then says what was charged in the same window", async () => {
    const onClose = vi.fn();
    render(<PaymentDialog row={ROW} onClose={onClose} onChanged={() => {}} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: "Bizum" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Cobrar 90,00\s€$/ }));
    });
    await act(async () => {});
    const post = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "POST")!;
    expect(JSON.parse(String((post[1] as RequestInit).body))).toMatchObject({ kind: "charge", amount: 90, method: "bizum" });
    expect(screen.getByRole("status").textContent).toMatch(/Cobrados 90,00\s€ · Bizum/);
    expect(screen.getByText(/pendiente 0,00\s€/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Imprimir resguardo" }).getAttribute("href")).toBe("/ordenes/o1/resguardo");
    fireEvent.click(screen.getByRole("button", { name: "Hecho" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("changes the order's total from the list (Daniel, 2026-12-15)", async () => {
    const onChanged = vi.fn();
    render(<PaymentDialog row={ROW} onClose={() => {}} onChanged={onChanged} />);
    await act(async () => {});
    const field = screen.getByLabelText(/^Total de la orden/);
    // The field is there from the start; «Guardar total» appears once it changes.
    expect(screen.queryByRole("button", { name: "Guardar total" })).toBeNull();
    // Below what is already charged it is refused.
    fireEvent.change(field, { target: { value: "50" } });
    expect(screen.getAllByText(/no puede ser menor/).length).toBeGreaterThan(0);
    fireEvent.change(field, { target: { value: "140" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar total" }));
    });
    const patch = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PATCH")!;
    expect(String(patch[0])).toMatch(/\/service-orders\/o1$/);
    expect(JSON.parse(String((patch[1] as RequestInit).body))).toMatchObject({ totalPrice: 140 });
    expect(onChanged).toHaveBeenCalled();
  });
});
