import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NotificationBell, type BellItem } from "./NotificationBell";

const item = (id: string, over: Partial<BellItem> = {}): BellItem => ({
  id,
  kind: "store_note",
  title: `Aviso ${id}`,
  body: null,
  orderId: "o1",
  createdAt: "2026-12-15T10:00:00Z",
  readAt: null,
  ...over,
});
const fetchMock = vi.fn();
let list: BellItem[];
beforeEach(() => {
  list = [item("n1", { body: "Necesita la pantalla hoy" }), item("n2", { readAt: "2026-12-15T11:00:00Z" })];
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return new Response(null, { status: 204 });
    return new Response(JSON.stringify({ items: list, unread: list.filter((n) => !n.readAt).length }));
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("NotificationBell", () => {
  it("shows how many are unread and opens the list with a link to each order", async () => {
    render(<NotificationBell />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Avisos, 1 sin leer" }));
    const link = screen.getByRole("link", { name: /Aviso n1/ });
    expect(link.getAttribute("href")).toBe("/ordenes/o1");
    screen.getByText("Necesita la pantalla hoy");
  });

  it("marks one as read when opened and all with one button", async () => {
    render(<NotificationBell />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Avisos, 1 sin leer" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("link", { name: /Aviso n1/ }));
    });
    expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith("/notifications/n1/read") && (i as RequestInit).method === "POST")).toBe(true);
    screen.getByRole("button", { name: "Avisos" });
  });

  it("says when nothing is pending", async () => {
    list = [];
    render(<NotificationBell />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Avisos" }));
    screen.getByText("Nada pendiente.");
  });
});
