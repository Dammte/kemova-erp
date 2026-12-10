import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { PageTabs } from "./PageTabs";

afterEach(cleanup);

const TABS = [
  { id: "trabajo", label: "Trabajo" },
  { id: "pagos", label: "Pagos", count: 2 },
  { id: "notas", label: "Notas", count: 0 },
  { id: "historial", label: "Historial" },
] as const;

type Tab = (typeof TABS)[number]["id"];

function Harness({ onSelect }: { onSelect: (t: Tab) => void }) {
  const [tab, setTab] = useState<Tab>("trabajo");
  return (
    <PageTabs
      label="Detalle"
      tabs={TABS}
      current={tab}
      onSelect={(t) => {
        setTab(t);
        onSelect(t);
      }}
    />
  );
}

describe("PageTabs", () => {
  it("is a tablist with counts that moves with the arrows and Inicio/Fin", () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    const first = screen.getByRole("tab", { name: "Trabajo" });
    expect(first.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Pagos 2" })).toBeTruthy();
    // A zero count is not shown.
    expect(screen.getByRole("tab", { name: "Notas" }).textContent).toBe(
      "Notas",
    );
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(onSelect).toHaveBeenLastCalledWith("pagos");
    expect(document.activeElement?.textContent).toBe("Pagos2");
    fireEvent.keyDown(first, { key: "End" });
    expect(onSelect).toHaveBeenLastCalledWith("historial");
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(onSelect).toHaveBeenLastCalledWith("trabajo");
    fireEvent.click(screen.getByRole("tab", { name: "Notas" }));
    expect(onSelect).toHaveBeenLastCalledWith("notas");
  });

  it("is a row of links when each tab is a page", () => {
    render(
      <PageTabs
        label="Proveedores"
        current="pedidos"
        tabs={[
          {
            id: "pedidos",
            label: "Pedidos",
            href: "/proveedores/pedidos",
            count: 3,
          },
          { id: "directorio", label: "Proveedores", href: "/proveedores" },
        ]}
      />,
    );
    expect(
      screen.getByRole("navigation", { name: "Proveedores" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Pedidos 3" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      screen
        .getByRole("link", { name: "Proveedores" })
        .getAttribute("aria-current"),
    ).toBeNull();
  });
});
