import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { B2bBlock, b2bSummary } from "./B2bBlock";
import type { OrderDetail } from "./orderDetail";

let role = "SUPER_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "me", role, storeId: null } }) }));

const line = (over: object) => ({
  id: "l1",
  kind: "service",
  serviceId: "s1",
  description: "Pantalla",
  unitPrice: "99.00",
  quantity: 1,
  b2bUnitPrice: "54.00",
  ...over,
});
const order = (over: object = {}) =>
  ({
    id: "o1",
    pricingModel: "b2b",
    totalPrice: "99.00",
    kemovaAmount: null,
    lines: [line({})],
    ...over,
  }) as unknown as OrderDetail;

const fetchMock = vi.fn();
beforeEach(() => {
  role = "SUPER_ADMIN";
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("b2bSummary", () => {
  it("adds VAT to each line's B2B price and gives the store what is left", () => {
    // 54 × 1.21 = 65.34; the store charged 99.
    expect(b2bSummary(order())).toMatchObject({ kemova: 6534, margin: 3366, complete: true, frozen: false });
  });

  it("takes the frozen amount once the order is finished, and says when a line has no price", () => {
    const o = order({ kemovaAmount: "72.60", lines: [line({}), line({ id: "l2", b2bUnitPrice: null })] });
    expect(b2bSummary(o)).toMatchObject({ kemova: 7260, frozen: true, complete: false });
  });
});

describe("B2bBlock", () => {
  it("shows a commission order nothing", () => {
    render(<B2bBlock order={order({ pricingModel: "commission" })} />);
    expect(screen.queryByRole("region", { name: "Precio B2B" })).toBeNull();
  });

  it("tells the store what Kemova invoices and what it keeps, without letting it edit", () => {
    role = "STORE_ADMIN";
    render(<B2bBlock order={order()} />);
    const block = screen.getByRole("region", { name: "Precio B2B" });
    expect(block.textContent).toMatch(/54,00\s€ sin IVA/);
    expect(block.textContent).toMatch(/Kemova facturaría 65,34\s€ \(IVA incluido\)\. Tu margen: 33,66\s€\./);
    expect(within(block).queryByRole("button", { name: "Guardar" })).toBeNull();
  });

  it("lets the owner give a line its B2B price", async () => {
    const onChanged = vi.fn();
    render(<B2bBlock order={order({ lines: [line({ b2bUnitPrice: null, description: "Flex" })] })} onChanged={onChanged} />);
    const block = screen.getByRole("region", { name: "Precio B2B" });
    expect(block.textContent).toContain("Las líneas sin precio B2B se facturan restando la comisión de respaldo");
    fireEvent.change(within(block).getByRole("textbox", { name: /^Precio B2B de Flex/ }), { target: { value: "60" } });
    await act(async () => {
      fireEvent.click(within(block).getByRole("button", { name: "Guardar" }));
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/service-orders/o1/lines/l1/b2b"),
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ b2bUnitPrice: 60 }) }),
    );
    expect(onChanged).toHaveBeenCalled();
  });
});
