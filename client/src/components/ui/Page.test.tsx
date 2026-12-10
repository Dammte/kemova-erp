import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Page, PageHeader } from "./Page";

afterEach(cleanup);

describe("Page", () => {
  it("names the region and carries its width", () => {
    render(
      <Page width="read" label="Plantillas">
        <p>Contenido</p>
      </Page>,
    );
    const region = screen.getByRole("region", { name: "Plantillas" });
    expect(region.dataset.width).toBe("read");
  });
});

describe("PageHeader", () => {
  it("puts the title, the subtitle, the selectors and the primary in place", () => {
    render(
      <PageHeader
        title="Finanzas"
        meta="Importes sin IVA"
        controls={<button type="button">Este año</button>}
        primary={<button type="button">+ Gasto suelto</button>}
      />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Finanzas" }),
    ).toBeTruthy();
    expect(screen.getByText("Importes sin IVA")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Este año" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ Gasto suelto" })).toBeTruthy();
    // Without secondary actions there is no «⋯».
    expect(screen.queryByRole("button", { name: "Más acciones" })).toBeNull();
  });

  it("shows the secondary actions inline and again in «⋯»", () => {
    const exportIt = vi.fn();
    render(
      <PageHeader
        title="Finanzas"
        actions={[
          { label: "Exportar Excel", onClick: exportIt },
          { label: "Imprimir", disabled: true },
          { label: "Ver gastos", href: "/finanzas/gastos" },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Exportar Excel" }));
    expect(exportIt).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("link", { name: "Ver gastos" }).getAttribute("href"),
    ).toBe("/finanzas/gastos");

    const more = screen.getByRole("button", { name: "Más acciones" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    const items = screen.getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Exportar Excel",
      "Imprimir",
      "Ver gastos",
    ]);
    // The first item gets the focus; the disabled one is skipped by the arrows.
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[2]);
    fireEvent.keyDown(items[2], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[0]);

    fireEvent.click(items[1]);
    expect(screen.getByRole("menu")).toBeTruthy();

    fireEvent.click(items[0]);
    expect(exportIt).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(more);
  });

  it("closes «⋯» with Esc and with a click outside", () => {
    render(
      <PageHeader
        title="Usuarios"
        actions={[{ label: "Exportar", onClick: () => {} }]}
      />,
    );
    const more = screen.getByRole("button", { name: "Más acciones" });
    fireEvent.click(more);
    fireEvent.keyDown(screen.getByRole("menuitem"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(more);

    fireEvent.keyDown(more, { key: "ArrowDown" });
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
