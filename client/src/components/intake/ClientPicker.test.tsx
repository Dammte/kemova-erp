import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ClientPicker } from "./ClientPicker";
import { EMPTY_CLIENT } from "./intake";

afterEach(cleanup);

describe("ClientPicker · cliente nuevo", () => {
  it("guarda el email dentro de «Datos de facturación», no a la vista", () => {
    render(<ClientPicker value={{ ...EMPTY_CLIENT, name: "Ana Rojo" }} onChange={vi.fn()} />);
    const details = screen.getByText(/Datos de facturación/).closest("details")!;
    const email = screen.getByLabelText("Email");
    expect(details.contains(email)).toBe(true);
    expect(details.open).toBe(false);
  });
});
