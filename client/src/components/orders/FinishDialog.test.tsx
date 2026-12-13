import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FinishDialog } from "./FinishDialog";

let role: "SUPER_ADMIN" | "STORE_ADMIN" = "STORE_ADMIN";
vi.mock("@/components/auth/AuthProvider", () => ({ useAuth: () => ({ user: { id: "u1", role } }) }));

const ROW = { id: "o1", code: "MP-0142", clientName: "Lucía Fernández", device: "Apple iPhone 13" };
const STOCK = [{ id: "i1", sku: "SCR-IP13", name: "Pantalla iPhone 13", stock: 3 }];

const fetchMock = vi.fn();
let patchStatus = 200;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const onClose = vi.fn();
const onFinished = vi.fn();
const onOpen = vi.fn();

beforeEach(() => {
  role = "STORE_ADMIN";
  patchStatus = 200;
  for (const f of [onClose, onFinished, onOpen]) f.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/inventory") return json(STOCK);
    if (url === "/api/service-orders/o1" && init?.method === "PATCH")
      return patchStatus === 200 ? json({ id: "o1" }) : json({ message: "La orden está cancelada" }, patchStatus);
    if (url === "/api/service-orders/o1") return json({ id: "o1", workDone: null });
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = async () => {
  render(<FinishDialog row={ROW} onClose={onClose} onFinished={onFinished} onOpen={onOpen} />);
  await act(async () => {});
};
const writeWork = (text: string) => {
  fireEvent.change(screen.getByLabelText(/Trabajo realizado/), { target: { value: text } });
};
const patches = () =>
  fetchMock.mock.calls
    .filter(([, i]) => (i as RequestInit | undefined)?.method === "PATCH")
    .map(([, i]) => JSON.parse((i as RequestInit).body as string));
const finish = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Finalizar orden" }));
  });
};

describe("«Finalizar» from the list", () => {
  it("finishes with nothing to fill in (Daniel, 2026-12-13: no result, no tests)", async () => {
    await show();
    screen.getByRole("dialog", { name: "Finalizar MP-0142" });
    screen.getByText("Lucía Fernández · Apple iPhone 13");
    expect(screen.queryByLabelText("Reparado")).toBeNull();
    expect(screen.queryByText("Pruebas hechas")).toBeNull();
    // The receipt option only appears once there is work to print.
    expect(screen.queryByRole("switch", { name: "Mostrar en el ticket de entrega" })).toBeNull();
    await finish();
    expect(patches()).toEqual([{ status: "finalizado", workDone: null, workDoneOnReceipt: false }]);
    expect(onFinished).toHaveBeenCalledOnce();
    screen.getByRole("dialog", { name: "MP-0142 finalizada" });
    fireEvent.click(screen.getByRole("button", { name: "Abrir la orden" }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("keeps the work off the ticket unless asked", async () => {
    await show();
    writeWork(" Pantalla cambiada ");
    const onTicket = screen.getByRole("switch", { name: "Mostrar en el ticket de entrega" });
    expect(onTicket.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(onTicket);
    await finish();
    expect(patches()).toEqual([{ status: "finalizado", workDone: "Pantalla cambiada", workDoneOnReceipt: true }]);
  });

  it("starts from the work already written when the order was reopened", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === "/api/service-orders/o1"
        ? json({ id: "o1", workDone: "Batería cambiada", workDoneOnReceipt: true })
        : json({}, 404),
    );
    await show();
    expect((screen.getByLabelText(/Trabajo realizado/) as HTMLTextAreaElement).value).toBe("Batería cambiada");
    expect(
      screen.getByRole("switch", { name: "Mostrar en el ticket de entrega" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("a store does not see stock; a partner takes the parts used out of it", async () => {
    await show();
    expect(screen.queryByLabelText("Buscar pieza del inventario")).toBeNull();
    cleanup();

    role = "SUPER_ADMIN";
    await show();
    fireEvent.change(screen.getByLabelText("Buscar pieza del inventario"), { target: { value: "pantalla" } });
    fireEvent.click(screen.getByRole("option", { name: /Pantalla iPhone 13 · SCR-IP13 · stock 3/ }));
    await finish();
    expect(patches()[0]).toMatchObject({ parts: [{ inventoryId: "i1", quantity: 1 }] });
  });

  it("says why the server refused, and stays open", async () => {
    patchStatus = 400;
    await show();
    await finish();
    expect(screen.getByRole("alert").textContent).toBe("La orden está cancelada");
    expect(onFinished).not.toHaveBeenCalled();
    screen.getByRole("dialog", { name: "Finalizar MP-0142" });
  });

  it("Ctrl+Intro confirms and Esc closes", async () => {
    await show();
    writeWork("Pantalla cambiada");
    const work = screen.getByLabelText(/Trabajo realizado/);
    await act(async () => {
      fireEvent.keyDown(work, { key: "Enter", ctrlKey: true });
    });
    expect(patches()).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
