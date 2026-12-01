import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LoginForm, safeNext } from "./LoginForm";

const fetchMock = vi.fn();

function reply(status: number, body: unknown = {}) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) =>
    url.endsWith("/password-reset/available")
      ? reply(200, { available: false })
      : reply(401),
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fill(email: string, password: string) {
  fireEvent.change(screen.getByLabelText("Email o usuario"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Contraseña"), {
    target: { value: password },
  });
}

describe("LoginForm", () => {
  it("says what is missing instead of a silently disabled button", () => {
    render(<LoginForm next={null} />);
    const button = screen.getByRole("button", { name: "Entrar" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Escribe tu email o tu usuario.")).toBeTruthy();
    fill("ana@kemova.es", "");
    expect(screen.getByText("Escribe tu contraseña.")).toBeTruthy();
  });

  it("shows and hides the password", () => {
    render(<LoginForm next={null} />);
    const input = screen.getByLabelText("Contraseña");
    expect(input.getAttribute("type")).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar" }));
    expect(input.getAttribute("type")).toBe("text");
    fireEvent.click(screen.getByRole("button", { name: "Ocultar" }));
    expect(input.getAttribute("type")).toBe("password");
  });

  it("warns when Caps Lock is on", () => {
    render(<LoginForm next={null} />);
    const input = screen.getByLabelText("Contraseña");
    fireEvent.keyDown(input, { key: "A", modifierCapsLock: true });
    expect(screen.getByText("Bloq Mayús está activado.")).toBeTruthy();
    fireEvent.keyUp(input, { key: "CapsLock", modifierCapsLock: false });
    expect(screen.queryByText("Bloq Mayús está activado.")).toBeNull();
  });

  it("a wrong password gets a neutral message and clears the field", async () => {
    render(<LoginForm next={null} />);
    fill("ana@kemova.es", "mala");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /^El usuario o la contraseña no son correctos/,
    );
    expect((screen.getByLabelText("Contraseña") as HTMLInputElement).value).toBe("");
  });

  it("after 5 failures in a row on the same account, says it is locked for 15 minutes", async () => {
    render(<LoginForm next={null} />);
    const attempt = async (login: string) => {
      fill(login, "mala");
      fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Entrar" }).hasAttribute("disabled")).toBe(true));
      return screen.getByRole("alert").textContent;
    };
    for (let i = 0; i < 4; i++) expect(await attempt("Marta")).toMatch(/^El usuario o la contraseña/);
    expect(await attempt(" marta ")).toBe(
      "Demasiados intentos. Espera 15 minutos o pide al administrador que te restablezca la contraseña.",
    );
    // Another account starts again: nothing here tells which accounts exist.
    expect(await attempt("ana")).toMatch(/^El usuario o la contraseña/);
  });

  it("goes to the requested page, or to change the password first", async () => {
    const navigate = vi.fn();
    fetchMock.mockImplementation((url: string) =>
      url.endsWith("/login")
        ? reply(200, { user: { mustChangePassword: false } })
        : reply(200, { available: true }),
    );
    render(<LoginForm next="/clients" navigate={navigate} />);
    expect(await screen.findByText("¿Olvidaste tu contraseña?")).toBeTruthy();
    fill("ana@kemova.es", "buena");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/clients"));

    fetchMock.mockImplementation(() =>
      reply(200, { user: { mustChangePassword: true } }),
    );
    fill("ana@kemova.es", "temporal");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() =>
      expect(navigate).toHaveBeenLastCalledWith("/cuenta/contrasena"),
    );
  });
});

describe("safeNext", () => {
  it("only accepts same-site paths", () => {
    expect(safeNext("/clients")).toBe("/clients");
    expect(safeNext("//evil.example")).toBe("/panel");
    expect(safeNext("https://evil.example")).toBe("/panel");
    expect(safeNext("/login?next=/x")).toBe("/panel");
    expect(safeNext(null)).toBe("/panel");
  });
});
