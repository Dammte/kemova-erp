import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ProfileForm } from "./ProfileForm";

const refresh = vi.fn(async () => {});
vi.mock("./AuthProvider", () => ({
  useAuth: () => ({ user: { id: "u1", fullName: "Ana Rojo", email: "ana@kemova.es", role: "STORE_ADMIN" }, refresh }),
}));
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({}), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sent = () => {
  const call = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "PATCH")!;
  return JSON.parse(String((call[1] as RequestInit).body));
};

describe("ProfileForm (Mi cuenta)", () => {
  it("saves a new name alone, with nothing to confirm", async () => {
    render(<ProfileForm />);
    fireEvent.change(screen.getByLabelText("Nombre y apellidos"), { target: { value: "Ana M. Rojo" } });
    expect(screen.queryByLabelText("Contraseña actual")).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    });
    expect(sent()).toEqual({ fullName: "Ana M. Rojo" });
    expect(refresh).toHaveBeenCalled();
    screen.getByText("Cambios guardados.");
  });

  it("asks for the current password to change the email", async () => {
    render(<ProfileForm />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "nueva@kemova.es" } });
    const save = screen.getByRole("button", { name: "Guardar" });
    expect(save.getAttribute("aria-disabled") === "true" || (save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Contraseña actual"), { target: { value: "secreta" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    });
    expect(sent()).toEqual({ email: "nueva@kemova.es", currentPassword: "secreta" });
  });
});
