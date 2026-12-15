import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CommissionBlock } from "./CommissionBlock";
import { amountLine, ruleLabel, type OrderCommission } from "./orderCommission";
import type { OrderDetail } from "./orderDetail";

let role = "SUPER_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "me", role, storeId: null } }) }));

const ORDER = { id: "o1", status: "en_progreso", amountPaid: "100.00" } as unknown as OrderDetail;
const STORE_RULE: OrderCommission = {
  partner: true,
  store: { type: "fixed", value: "20.00" },
  override: null,
  applied: { type: "fixed", value: "20.00" },
  amount: "20.00",
  frozen: false,
  locked: null,
};

const fetchMock = vi.fn();
let current: OrderCommission;
beforeEach(() => {
  role = "SUPER_ADMIN";
  current = STORE_RULE;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(current)));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("order commission texts", () => {
  it("says the rule and what the store keeps", () => {
    expect(ruleLabel({ type: "fixed", value: "20.00" })).toMatch(/^20,00\s€ por orden$/);
    expect(ruleLabel({ type: "percent", value: "12.50" })).toBe("12,5 % de lo cobrado");
    expect(ruleLabel(null)).toBe("Sin comisión");
    expect(amountLine({ ...STORE_RULE, frozen: true })).toMatch(/^La tienda se queda 20,00\s€\.$/);
    expect(amountLine(STORE_RULE)).toMatch(/se quedaría 20,00\s€/);
  });
});

describe("CommissionBlock", () => {
  it("shows the store's commission and gives this order its own", async () => {
    render(<CommissionBlock order={ORDER} />);
    await act(async () => {});
    const block = screen.getByRole("region", { name: "Comisión de la tienda" });
    expect(block.textContent).toMatch(/20,00\s€ por orden · la de la tienda/);

    fireEvent.click(screen.getByRole("button", { name: "Cambiar" }));
    fireEvent.click(screen.getByRole("radio", { name: "Porcentaje" }));
    fireEvent.change(screen.getByLabelText("Porcentaje del precio"), { target: { value: "10" } });
    current = {
      ...STORE_RULE,
      override: { type: "percent", value: "10.00" },
      applied: { type: "percent", value: "10.00" },
      amount: "10.00",
    };
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar comisión" }));
    });
    const patch = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PATCH");
    expect(patch?.[0]).toBe("/api/service-orders/o1/commission");
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toEqual({ type: "percent", value: 10 });
    expect(block.textContent).toMatch(/10 % de lo cobrado · solo esta orden \(la de la tienda: 20,00\s€ por orden\)/);
    expect(screen.getByRole("button", { name: "Usar la de la tienda" })).toBeTruthy();
  });

  it("says why it cannot change once the month is closed", async () => {
    current = { ...STORE_RULE, frozen: true, locked: "La factura de ese mes ya está cerrada para Odoo" };
    render(<CommissionBlock order={ORDER} />);
    await act(async () => {});
    expect(screen.getByText("La factura de ese mes ya está cerrada para Odoo")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cambiar" })).toBeNull();
  });

  it("is not there for a store account nor for the workshop's own orders", async () => {
    current = { ...STORE_RULE, partner: false };
    render(<CommissionBlock order={ORDER} />);
    await act(async () => {});
    expect(screen.queryByRole("region", { name: "Comisión de la tienda" })).toBeNull();
    cleanup();
    role = "STORE_ADMIN";
    current = STORE_RULE;
    fetchMock.mockClear();
    render(<CommissionBlock order={ORDER} />);
    await act(async () => {});
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Comisión de la tienda" })).toBeNull();
  });

  it("marks the order as the store's own work, left out of the accounts (Daniel, 2026-12-15)", async () => {
    render(<CommissionBlock order={ORDER} />);
    await act(async () => {});
    const toggle = screen.getByRole("switch", { name: "Orden interna de la tienda" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await act(async () => {
      fireEvent.click(toggle);
    });
    const patch = fetchMock.mock.calls.find((c) => String(c[0]).endsWith("/internal-use"))!;
    expect((patch[1] as RequestInit).method).toBe("PATCH");
    expect(JSON.parse(String((patch[1] as RequestInit).body))).toEqual({ internalUse: true });
    expect(screen.getByRole("switch", { name: "Orden interna de la tienda" }).getAttribute("aria-checked")).toBe("true");
  });
});
