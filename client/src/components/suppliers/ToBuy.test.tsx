import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ToBuyPage } from "./ToBuyPage";
import { groupByProvider, listText, type PartToBuy } from "./toBuy";
import { partState } from "@/components/orders/PartOrderSection";

vi.mock("next/navigation", () => ({ usePathname: () => "/proveedores/por-comprar" }));
let role: "SUPER_ADMIN" | "STORE_ADMIN" = "SUPER_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "me", role, storeId: null } }) }));

const part = (id: string, extra: Partial<PartToBuy> = {}): PartToBuy => ({
  id,
  orderId: `o-${id}`,
  orderCode: `MP-000${id}`,
  inventoryId: null,
  partName: `Pieza ${id}`,
  provider: "RPhone B2B",
  supplierRef: null,
  supplierUrl: null,
  quantity: 1,
  expectedAt: null,
  purchasedAt: null,
  receivedAt: null,
  waitingDays: 0,
  late: false,
  ...extra,
});
const PARTS = [
  part("1", { partName: "Pantalla OLED iPhone 13", supplierRef: "RP-13OLED", supplierUrl: "https://proveedor.example/p/1" }),
  part("2", { partName: "Flex de carga Redmi 9", quantity: 2 }),
  part("3", { partName: "Tapa trasera", provider: null }),
  part("4", { partName: "Batería A54", provider: "Antiguo" }),
];

const fetchMock = vi.fn();
const writeText = vi.fn();
beforeEach(() => {
  role = "SUPER_ADMIN";
  fetchMock.mockReset();
  writeText.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? new Response(JSON.stringify({ ...PARTS[0], purchasedAt: "2026-12-03T10:00:00Z" }))
      : new Response(JSON.stringify(url.includes("toBuy=true") ? PARTS : [])),
  );
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Por comprar", () => {
  it("groups the parts by supplier, without supplier last", async () => {
    render(<ToBuyPage />);
    await act(async () => {});
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Antiguo · 1",
      "RPhone B2B · 2",
      "Sin proveedor · 1",
    ]);
    const rphone = screen.getByRole("region", { name: "RPhone B2B" });
    expect(within(rphone).getByRole("link", { name: "Ver en su web" }).getAttribute("href")).toBe("https://proveedor.example/p/1");
    expect(within(rphone).getByRole("link", { name: "MP-0001" }).getAttribute("href")).toBe("/serviceOrders/o-1");
    within(rphone).getByText("2 × Flex de carga Redmi 9");
    expect(screen.getByRole("link", { name: /Por comprar/ }).getAttribute("aria-current")).toBe("page");
  });

  it("copies a supplier's list as plain text", async () => {
    render(<ToBuyPage />);
    await act(async () => {});
    const rphone = screen.getByRole("region", { name: "RPhone B2B" });
    await act(async () => {
      fireEvent.click(within(rphone).getByRole("button", { name: "Copiar lista" }));
    });
    expect(writeText).toHaveBeenCalledWith(
      [
        "Comprar en RPhone B2B (3 piezas):",
        "- 1 × Pantalla OLED iPhone 13 · ref. RP-13OLED · https://proveedor.example/p/1 · orden MP-0001",
        "- 2 × Flex de carga Redmi 9 · orden MP-0002",
      ].join("\n"),
    );
    within(rphone).getByText(/Copiada/);
  });

  it("«Comprada» takes the part off the list", async () => {
    render(<ToBuyPage />);
    await act(async () => {});
    const rphone = screen.getByRole("region", { name: "RPhone B2B" });
    await act(async () => {
      fireEvent.click(within(rphone).getAllByRole("button", { name: "Comprada" })[0]);
    });
    const post = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === "POST")!;
    expect(post[0]).toBe("/api/part-orders/1/purchased");
    expect(JSON.parse((post[1] as RequestInit).body as string)).toEqual({ purchased: true });
    expect(screen.queryByText("Pantalla OLED iPhone 13")).toBeNull();
  });

  it("says when nothing is left to buy, and keeps stores out", async () => {
    fetchMock.mockImplementation(async () => new Response("[]"));
    render(<ToBuyPage />);
    await act(async () => {});
    screen.getByText("No queda ninguna pieza por comprar.");
    cleanup();
    role = "STORE_ADMIN";
    fetchMock.mockClear();
    render(<ToBuyPage />);
    screen.getByText(/Las piezas las compra el administrador/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("the order shows a part bought and on its way", () => {
    expect(partState(part("5", { purchasedAt: "2026-12-03T10:00:00Z" }))).toBe("RPhone B2B · comprada 03/12");
    expect(partState(part("5", { purchasedAt: "2026-12-03T10:00:00Z", expectedAt: "2026-12-05" }))).toBe(
      "RPhone B2B · llega 05/12",
    );
  });

  it("knows a single part", () => {
    expect(listText(groupByProvider([part("9")])[0]).split("\n")[0]).toBe("Comprar en RPhone B2B (1 pieza):");
  });
});
