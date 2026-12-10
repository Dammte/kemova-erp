import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import {
  MonthPicker,
  PeriodPicker,
  addMonths,
  monthLabel,
  monthsRange,
  periodPresets,
  type Period,
} from "./Period";

afterEach(cleanup);

describe("months", () => {
  it("names months and ranges in Spanish, dd/mm/aaaa", () => {
    expect(monthLabel("2026-12")).toBe("Diciembre 2026");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(monthsRange("2026-10", "2026-12")).toBe("01/10/2026 – 31/12/2026");
    expect(monthsRange("2028-02", "2028-02")).toBe("01/02/2028 – 29/02/2028");
  });

  it("offers this month, last month, this quarter and this year", () => {
    expect(periodPresets("2026-11")).toEqual([
      ["Este mes", { from: "2026-11", to: "2026-11" }],
      ["Mes anterior", { from: "2026-10", to: "2026-10" }],
      ["Este trimestre", { from: "2026-10", to: "2026-11" }],
      ["Este año", { from: "2026-01", to: "2026-11" }],
    ]);
  });
});

describe("MonthPicker", () => {
  it("opens the year, leaves future months off and picks one", () => {
    const onChange = vi.fn();
    render(
      <MonthPicker
        label="Mes"
        value="2026-11"
        max="2026-11"
        onChange={onChange}
      />,
    );
    const button = screen.getByRole("button", { name: "Mes Noviembre 2026" });
    fireEvent.click(button);
    const pop = screen.getByRole("dialog", { name: "Elegir mes" });
    expect(
      within(pop)
        .getByRole("button", { name: "Noviembre 2026" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      within(pop)
        .getByRole("button", { name: "Diciembre 2026" })
        .hasAttribute("disabled"),
    ).toBe(true);
    expect(
      within(pop)
        .getByRole("button", { name: "Año siguiente" })
        .hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(within(pop).getByRole("button", { name: "Año anterior" }));
    fireEvent.click(within(pop).getByRole("button", { name: "Marzo 2025" }));
    expect(onChange).toHaveBeenCalledWith("2025-03");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("PeriodPicker", () => {
  function Harness({ onChange }: { onChange: (p: Period) => void }) {
    const [value, setValue] = useState<Period>({
      from: "2026-01",
      to: "2026-11",
    });
    return (
      <PeriodPicker
        value={value}
        max="2026-11"
        onChange={(p) => {
          setValue(p);
          onChange(p);
        }}
      />
    );
  }

  it("says the period and its dates, and picks a preset", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const button = screen.getByRole("button", {
      name: /^Periodo Este año · 01\/01\/2026 – 30\/11\/2026$/,
    });
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("option", { name: /Mes anterior/ }));
    expect(onChange).toHaveBeenLastCalledWith({
      from: "2026-10",
      to: "2026-10",
    });
    screen.getByRole("button", {
      name: /Mes anterior · 01\/10\/2026 – 31\/10\/2026/,
    });
  });

  it("picks a custom range month by month", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: /^Periodo/ }));
    fireEvent.click(screen.getByRole("option", { name: /Personalizado/ }));
    fireEvent.click(screen.getByRole("button", { name: "Marzo 2026" }));
    expect(onChange).toHaveBeenLastCalledWith({
      from: "2026-03",
      to: "2026-11",
    });
    // Then the end: months before the start cannot be chosen.
    expect(
      screen
        .getByRole("button", { name: "Febrero 2026" })
        .hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Junio 2026" }));
    expect(onChange).toHaveBeenLastCalledWith({
      from: "2026-03",
      to: "2026-06",
    });
    screen.getByRole("button", { name: "Periodo 01/03/2026 – 30/06/2026" });
  });
});
