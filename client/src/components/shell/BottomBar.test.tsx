import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { SessionUser } from "@/components/auth/AuthProvider";
import BottomBar, { OPEN_SEARCH_EVENT } from "./BottomBar";
import { resetPartnerStores } from "./usePartnerStores";

let user: SessionUser;
let pathname = "/serviceOrders";

vi.mock("@/components/auth/AuthProvider", () => ({
  useAuth: () => ({ user }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const base: SessionUser = {
  id: "u1",
  email: "ana@kemova.es",
  fullName: "Ana Rojo",
  role: "SUPER_ADMIN",
  storeId: null,
  mustChangePassword: false,
};

beforeEach(() => {
  resetPartnerStores();
  user = base;
  pathname = "/serviceOrders";
});
afterEach(cleanup);

const bar = () => screen.getByRole("navigation", { name: "Menú principal" });

describe("BottomBar", () => {
  it("keeps the daily sections, «Nueva», «Buscar» and «Menú» on the bar", () => {
    render(<BottomBar />);
    const items = Array.from(bar().children).map((el) => el.textContent);
    expect(items).toEqual(["Panel", "Órdenes", "Nueva", "Buscar", "Menú"]);
    expect(
      within(bar())
        .getByRole("link", { name: "Órdenes" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      within(bar()).getByRole("link", { name: "Nueva" }).getAttribute("href"),
    ).toBe("/ordenes/nueva");
  });

  it("«Menú» holds the rest; a store's settings are its notice texts and its Excel", () => {
    const { rerender } = render(<BottomBar />);
    fireEvent.click(screen.getByRole("button", { name: "Menú" }));
    const sheet = screen.getByRole("dialog", { name: "Menú" });
    expect(
      within(sheet)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual([
      "Presupuestos",
      "Tarifas",
      "Clientes",
      "Inventario",
      "Proveedores",
      "Dinero",
      "Facturación",
      "Catálogo",
      "Plantillas",
      "Usuarios",
      "Tienda",
      "Papelera",
      "Copia de seguridad",
    ]);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    user = { ...base, role: "STORE_ADMIN", storeId: "s1" };
    rerender(<BottomBar />);
    fireEvent.click(screen.getByRole("button", { name: "Menú" }));
    expect(
      within(screen.getByRole("dialog"))
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual([
      "Presupuestos",
      "Tarifas",
      "Clientes",
      "Plantillas",
      "Exportar datos",
    ]);
  });

  it("the partners find «Envíos» in «Menú» once there is a partner store", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify([
              { isMain: true, isActive: true },
              { isMain: false, isActive: true },
            ]),
          ),
      ),
    );
    render(<BottomBar />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Menú" }));
    expect(
      within(screen.getByRole("dialog")).getAllByRole("link")[0].textContent,
    ).toBe("Envíos");
    vi.unstubAllGlobals();
  });

  it("marks «Menú» when the current section lives in it", () => {
    pathname = "/clients/c1";
    render(<BottomBar />);
    expect(
      screen.getByRole("button", { name: "Menú" }).getAttribute("aria-current"),
    ).toBe("page");
  });

  it("«Buscar» asks the top bar to open the search", () => {
    const listener = vi.fn();
    window.addEventListener(OPEN_SEARCH_EVENT, listener);
    render(<BottomBar />);
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    expect(listener).toHaveBeenCalledOnce();
    window.removeEventListener(OPEN_SEARCH_EVENT, listener);
  });
});
