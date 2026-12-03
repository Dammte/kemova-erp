import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { SessionUser } from "./AuthProvider";
import { PartnersOnly } from "./PartnersOnly";

let user: SessionUser | null = null;
vi.mock("./AuthProvider", () => ({ useAuth: () => ({ user }) }));

const base: SessionUser = {
  id: "u1",
  email: "ana@kemova.es",
  fullName: "Ana Rojo",
  role: "SUPER_ADMIN",
  storeId: null,
  mustChangePassword: false,
};

afterEach(cleanup);

describe("PartnersOnly", () => {
  it("shows the section to the partners", () => {
    user = base;
    render(<PartnersOnly what="Dinero">Caja del día</PartnersOnly>);
    screen.getByText("Caja del día");
  });

  it("tells a store it has no access and sends it back to the Panel", () => {
    user = { ...base, role: "STORE_ADMIN", storeId: "s2" };
    render(<PartnersOnly what="Dinero">Caja del día</PartnersOnly>);
    expect(screen.queryByText("Caja del día")).toBeNull();
    screen.getByText("Sin permiso.");
    expect(screen.getByRole("link", { name: "Volver al Panel" }).getAttribute("href")).toBe("/panel");
  });
});
