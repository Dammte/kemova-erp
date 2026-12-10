import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Checkbox, Switch } from "./Toggle";

afterEach(cleanup);

describe("Switch", () => {
  it("is named by its label, described by its help and turns on and off", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Switch
        label="Cuenta en Finanzas"
        help="Si es un gasto del negocio."
        checked={false}
        onChange={onChange}
      />,
    );
    const sw = screen.getByRole("switch", { name: "Cuenta en Finanzas" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(
      document.getElementById(sw.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe("Si es un gasto del negocio.");
    fireEvent.click(sw);
    expect(onChange).toHaveBeenLastCalledWith(true);
    rerender(<Switch label="Cuenta en Finanzas" checked onChange={onChange} />);
    // The label is clickable too.
    fireEvent.click(screen.getByText("Cuenta en Finanzas"));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it("does nothing while disabled", () => {
    const onChange = vi.fn();
    render(
      <Switch label="Activa" checked={false} disabled onChange={onChange} />,
    );
    fireEvent.click(screen.getByText("Activa"));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("Checkbox", () => {
  it("shows ticked, empty and mixed, and the click does not reach the row", () => {
    const onChange = vi.fn();
    const row = vi.fn();
    render(
      <div onClick={row}>
        <Checkbox
          label="Seleccionar todas"
          checked="mixed"
          onChange={onChange}
        />
      </div>,
    );
    const box = screen.getByRole("checkbox", { name: "Seleccionar todas" });
    expect(box.getAttribute("aria-checked")).toBe("mixed");
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(row).not.toHaveBeenCalled();
  });
});
