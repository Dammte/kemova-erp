import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { QuickFilters, ViewSwitch } from "./Filters";

afterEach(cleanup);

describe("QuickFilters", () => {
  it("shows counts, dims the empty ones and offers «Limpiar» only with some on", () => {
    const onToggle = vi.fn();
    const onClear = vi.fn();
    const filters = [
      { id: "urgent", label: "Urgentes", count: 2 },
      { id: "debt", label: "Con saldo", count: 0 },
    ] as const;
    const { rerender } = render(
      <QuickFilters
        label="Vistas"
        filters={filters}
        active={[]}
        onToggle={onToggle}
        onClear={onClear}
      />,
    );
    const group = within(screen.getByRole("group", { name: "Vistas" }));
    expect(group.queryByRole("button", { name: "Limpiar" })).toBeNull();
    const empty = group.getByRole("button", { name: /Con saldo/ });
    expect(empty.hasAttribute("data-empty")).toBe(true);
    fireEvent.click(empty);
    expect(onToggle).toHaveBeenCalledWith("debt");

    rerender(
      <QuickFilters
        label="Vistas"
        filters={filters}
        active={["urgent", "debt"]}
        onToggle={onToggle}
        onClear={onClear}
      />,
    );
    expect(group.getAllByRole("button", { pressed: true })).toHaveLength(2);
    fireEvent.click(group.getByRole("button", { name: "Limpiar" }));
    expect(onClear).toHaveBeenCalled();
  });
});

describe("ViewSwitch", () => {
  it("marks the current view, as links or as buttons", () => {
    const onChange = vi.fn();
    render(
      <ViewSwitch
        label="Vista"
        current="dia"
        onChange={onChange}
        options={[
          { id: "dia", label: "Día" },
          { id: "semana", label: "Semana" },
        ]}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Día" }).getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Semana" }));
    expect(onChange).toHaveBeenCalledWith("semana");
    cleanup();
    render(
      <ViewSwitch
        label="Vista de tarifas"
        current="lista"
        options={[
          { id: "matriz", label: "Matriz", href: "/tarifas" },
          { id: "lista", label: "Lista", href: "/tarifas?vista=lista" },
        ]}
      />,
    );
    expect(
      screen.getByRole("link", { name: "Lista" }).getAttribute("aria-current"),
    ).toBe("page");
  });
});
