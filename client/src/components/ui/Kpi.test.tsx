import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { KpiGrid, KpiTile } from "./Kpi";

afterEach(cleanup);

describe("KpiTile", () => {
  it("shows the figure with its name and what it means", () => {
    render(
      <KpiGrid label="Resultado del periodo">
        <KpiTile
          label="Beneficio"
          value="1.924,70 €"
          sub="Ingresos − piezas − gastos"
          tone="strong"
        />
      </KpiGrid>,
    );
    const grid = screen.getByRole("region", { name: "Resultado del periodo" });
    expect(grid.textContent).toBe(
      "Beneficio1.924,70 €Ingresos − piezas − gastos",
    );
    expect((grid.firstElementChild as HTMLElement).dataset.tone).toBe("strong");
  });

  it("opens the list behind it when it has a link", () => {
    render(
      <KpiTile
        label="En progreso"
        value={4}
        sub="2 con retraso"
        alert
        href="/ordenes?tab=en_progreso"
      />,
    );
    const link = screen.getByRole("link", { name: /En progreso/ });
    expect(link.getAttribute("href")).toBe("/ordenes?tab=en_progreso");
    expect(screen.getByText("2 con retraso").className).toMatch(/alert/);
  });
});
