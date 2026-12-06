import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocateRepair, type LocatedOrder } from "./LocateRepair";

const FOUND: LocatedOrder = {
  id: "o1",
  code: "VC-0007",
  status: "finalizado",
  location: "to_store",
  label: "Reparación terminada",
  detail: "Tu equipo vuelve a la tienda. Te avisaremos cuando puedas recogerlo.",
  device: "Apple iPhone 13",
  clientName: "Lucía Gómez",
  storeName: "Villarcayo Móvil",
  receivedAt: "2026-12-01T10:00:00Z",
  deliveredAt: null,
};

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function find(code: string) {
  fireEvent.change(screen.getByLabelText("Código de la reparación"), {
    target: { value: code },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
  });
}

describe("Localizar reparación", () => {
  it("finds the repair by its code alone and opens the order", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(FOUND)));
    render(<LocateRepair />);
    await find("vc 7");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/tracking/locate?code=vc%207");
    const result = screen.getByRole("status", { name: "Reparación VC-0007" });
    expect(result.textContent).toContain("Apple iPhone 13 · Lucía Gómez");
    expect(result.textContent).toContain("Enviado a tienda");
    expect(result.textContent).toContain("Reparación terminada.");
    expect(screen.getByRole("link", { name: "Abrir orden" }).getAttribute("href")).toBe("/ordenes?orden=o1");
  });

  it("says so when the code is not one of the store's repairs", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          message: "No hay ninguna reparación con ese código.",
        }),
        { status: 404 },
      ),
    );
    render(<LocateRepair />);
    await find("MP-0001");
    expect(screen.getByRole("alert").textContent).toBe("No hay ninguna reparación con ese código.");
    expect(screen.queryByRole("status")).toBeNull();
  });
});
