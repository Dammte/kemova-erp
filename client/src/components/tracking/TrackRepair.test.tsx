import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TrackRepair, type TrackedRepair } from "./TrackRepair";

const fetchMock = vi.fn();
const FOUND: TrackedRepair = {
  code: "MP-0142",
  status: "finalizado",
  label: "Lista para recoger",
  detail: "Puedes pasar a recoger tu equipo en horario de tienda.",
  device: "Apple iPhone 13",
  receivedAt: "2026-12-01T10:00:00Z",
  deliveredAt: null,
  store: { name: "Medina de Pomar", phone: "947 00 00 00", address: null },
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function ask(code: string, phone: string) {
  fireEvent.change(screen.getByLabelText("Código de la reparación"), { target: { value: code } });
  fireEvent.change(screen.getByLabelText("Teléfono"), { target: { value: phone } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Ver estado" }));
  });
}

describe("Localiza mi reparación", () => {
  it("asks with the code and the whole phone, and shows the state for the customer", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(FOUND)));
    render(<TrackRepair />);
    await ask("mp-142", "+34 611 22 33 44");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/tracking");
    expect(JSON.parse(init.body as string)).toEqual({ code: "mp-142", phone: "+34 611 22 33 44" });
    const result = screen.getByRole("status");
    expect(result.textContent).toContain("MP-0142 · Apple iPhone 13");
    expect(result.textContent).toContain("Lista para recoger");
    expect(result.textContent).toContain("01/12/2026");
    expect(screen.getByRole("link", { name: /^Llamar a .* · 947 00 00 00$/ }).getAttribute("href")).toBe("tel:947000000");
    // The form steps aside; «Otra reparación» brings it back empty.
    expect(screen.queryByLabelText("Teléfono")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Otra reparación" }));
    expect((screen.getByLabelText("Teléfono") as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says plainly when nothing matches", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ message: "No encontramos ninguna reparación con esos datos." }), { status: 404 }),
    );
    render(<TrackRepair />);
    await ask("MP-0001", "600000000");
    expect(screen.getByRole("alert").textContent).toContain("No encontramos");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("waits for the whole phone before asking", async () => {
    render(<TrackRepair />);
    await ask("MP-0001", "3344");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
