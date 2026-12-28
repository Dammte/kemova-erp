import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { StoreInvoices, invoiceBreakdown } from "./StoreInvoices";

const invoice = {
  id: "r1",
  period: "2026-11",
  odooRef: "INV/2026/00012",
  registeredAt: "2026-12-02T10:00:00.000Z",
  orders: 1,
  total: "99.00",
  lines: [
    {
      orderCode: "VC-0007",
      finishedAt: "2026-11-15T11:00:00.000Z",
      device: "Galaxy A54",
      price: "119.00",
      commissionAmount: "20.00",
      toKenova: "99.00",
      adjustment: null,
    },
  ],
};

const fetchMock = vi.fn();
vi.mock("@/lib/api", () => ({
  API_URL: "/api",
  apiFetch: (...a: unknown[]) => fetchMock(...a),
}));

beforeEach(() => fetchMock.mockReset());
afterEach(cleanup);

describe("StoreInvoices", () => {
  it("lists the store's invoices with base, VAT and total", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => [invoice] });
    render(<StoreInvoices storeId="s1" />);
    const list = await screen.findByRole("list", { name: "Facturas emitidas" });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/stores/s1/invoices");
    within(list).getByText(/INV\/2026\/00012/);
    within(list).getByText("VC-0007");
    within(list).getByText(/Base/);
    expect(within(list).getByText(/Total/).textContent).toMatch(/99,00/);
  });

  it("says so when nothing has been invoiced", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => [] });
    render(<StoreInvoices storeId="s1" />);
    await screen.findByText(/Todavía no hay facturas/);
  });

  it("shows an error when it cannot load", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    render(<StoreInvoices storeId="s1" />);
    await screen.findByRole("alert");
  });
});

describe("invoiceBreakdown", () => {
  it("splits a total with 21 % VAT into base and VAT", () => {
    expect(invoiceBreakdown(invoice)).toEqual({ base: 81.82, vat: 17.18, total: 99 });
  });
});
