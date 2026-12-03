import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { apiFetch, noteSessionEnds } from "@/lib/api";
import { SessionWatch, WARN_MS } from "./SessionWatch";

const NOW = Date.parse("2026-12-03T10:00:00Z");
const ends = (at: number) => new Headers({ "X-Session-Ends": new Date(at).toISOString() });
const answer = (status: number, endsAt?: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: endsAt ? ends(endsAt) : undefined });

const fetchMock = vi.fn();
const onLeave = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "setTimeout", "Date"] });
  vi.setSystemTime(NOW);
  fetchMock.mockReset();
  onLeave.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const show = (endsAt: number) => {
  noteSessionEnds(answer(200, endsAt));
  render(<SessionWatch email="ana@kemova.test" onLeave={onLeave} />);
};

describe("SessionWatch", () => {
  it("says nothing while the session has more than five minutes left", () => {
    show(NOW + WARN_MS + 60_000);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("warns five minutes before, and «Seguir conectado» moves the idle limit", async () => {
    show(NOW + WARN_MS + 1000);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole("alertdialog").textContent).toBe("Tu sesión caduca en 4:59.Seguir conectado");
    fetchMock.mockResolvedValueOnce(answer(200, NOW + 24 * 3600_000));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Seguir conectado" }));
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/me", expect.anything());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("asks only for the password when the 30-day limit cannot move", async () => {
    show(NOW + 60_000);
    fetchMock.mockResolvedValueOnce(answer(200, NOW + 60_000));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Seguir conectado" }));
    });
    screen.getByRole("dialog", { name: "Tu sesión ha caducado" });
  });

  it("once ended, signs in again with the password without leaving the page", async () => {
    show(NOW - 1000);
    const dialog = screen.getByRole("dialog", { name: "Tu sesión ha caducado" });
    expect(dialog.textContent).toContain("ana@kemova.test");
    fetchMock.mockResolvedValueOnce(answer(401));
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "mala" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Seguir" }));
    });
    screen.getByText("La contraseña no es correcta.");

    fetchMock.mockResolvedValueOnce(answer(200)).mockResolvedValueOnce(answer(200, NOW + 24 * 3600_000));
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "buena" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Seguir" }));
    });
    expect(fetchMock.mock.calls[1]).toEqual([
      "/api/auth/login",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ email: "ana@kemova.test", password: "buena" }) }),
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("repeats the call that found the session ended, once signed in again", async () => {
    show(NOW + 24 * 3600_000);
    fetchMock
      .mockResolvedValueOnce(answer(401)) // the save, session gone
      .mockResolvedValueOnce(answer(200)) // login
      .mockResolvedValueOnce(answer(200, NOW + 24 * 3600_000)) // me
      .mockResolvedValueOnce(answer(200, NOW + 24 * 3600_000, { id: "o1" })); // the save again
    let saved: Response | undefined;
    await act(async () => {
      void apiFetch("/api/service-orders/o1", { method: "PATCH", body: "{}" }).then((r) => (saved = r));
    });
    screen.getByRole("dialog", { name: "Tu sesión ha caducado" });
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "buena" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Seguir" }));
    });
    expect(saved?.status).toBe(200);
    expect(fetchMock.mock.calls[3][0]).toBe("/api/service-orders/o1");
  });

  it("«Salir» goes to the login", async () => {
    show(NOW - 1000);
    fireEvent.click(screen.getByRole("button", { name: "Salir" }));
    expect(onLeave).toHaveBeenCalled();
  });
});
