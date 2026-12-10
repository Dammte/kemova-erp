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
  DatePicker,
  TimeField,
  isoDay,
  parseDayText,
  parseTimeText,
} from "./DateTime";

afterEach(cleanup);

describe("parsing", () => {
  it("reads days as dd/mm/aaaa and refuses days that do not exist", () => {
    expect(parseDayText("07/12/2026")).toBe("2026-12-07");
    expect(parseDayText("7-12-26")).toBe("2026-12-07");
    expect(parseDayText("31/02/2026")).toBeNull();
    expect(parseDayText("2026-12-07")).toBeNull();
  });

  it("reads hours in 24 h", () => {
    expect(
      ["1730", "17.30", "17:30", "9:30", "930", ""].map(parseTimeText),
    ).toEqual(["17:30", "17:30", "17:30", "09:30", "09:30", ""]);
    expect(parseTimeText("25:00")).toBeNull();
    expect(parseTimeText("17:3")).toBeNull();
  });
});

function Day({
  onChange,
  min,
}: {
  onChange: (v: string) => void;
  min?: string;
}) {
  const [value, setValue] = useState("");
  return (
    <DatePicker
      label="Día"
      quick
      min={min}
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange(v);
      }}
    />
  );
}

describe("DatePicker", () => {
  it("takes a typed day, says the weekday and warns about a wrong one", () => {
    const onChange = vi.fn();
    render(<Day onChange={onChange} />);
    const input = screen.getByLabelText("Día");
    fireEvent.change(input, { target: { value: "12/12/2026" } });
    expect(onChange).toHaveBeenLastCalledWith("2026-12-12");
    screen.getByText("Sáb");
    fireEvent.change(input, { target: { value: "32/12/2026" } });
    screen.getByText("Escribe la fecha como 07/12/2026.");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(input, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("sets today with a chip and picks in the calendar, Monday first, past days off", () => {
    const onChange = vi.fn();
    const today = new Date();
    render(<Day onChange={onChange} min={isoDay(today)} />);
    fireEvent.click(screen.getByRole("button", { name: "Hoy" }));
    expect(onChange).toHaveBeenLastCalledWith(isoDay(today));
    expect(
      screen.getByRole("button", { name: "Hoy" }).getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Abrir calendario" }));
    const cal = screen.getByRole("dialog", { name: "Calendario" });
    fireEvent.click(within(cal).getByRole("button", { name: "Mes siguiente" }));
    const next = new Date(today.getFullYear(), today.getMonth() + 1, 15);
    fireEvent.click(
      within(cal).getByRole("button", { name: new RegExp(`^\\S+ 15 de `) }),
    );
    expect(onChange).toHaveBeenLastCalledWith(isoDay(next));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Abrir calendario" }));
    fireEvent.click(screen.getByRole("button", { name: "Mes anterior" }));
    fireEvent.click(screen.getByRole("button", { name: "Mes anterior" }));
    const past = screen.getByRole("button", {
      name: new RegExp(`^\\S+ 1 de `),
    });
    expect(past.hasAttribute("disabled")).toBe(true);
  });
});

describe("TimeField", () => {
  it("writes the hour as 17:30, offers usual hours and «Todo el día»", () => {
    const onChange = vi.fn();
    function Hour() {
      const [value, setValue] = useState("");
      return (
        <TimeField
          label="Hora"
          allDay
          quick={["10:00", "17:30"]}
          value={value}
          onChange={(v) => {
            setValue(v);
            onChange(v);
          }}
        />
      );
    }
    render(<Hour />);
    const input = screen.getByLabelText("Hora");
    fireEvent.change(input, { target: { value: "1730" } });
    expect(onChange).toHaveBeenLastCalledWith("17:30");
    fireEvent.blur(input);
    expect((input as HTMLInputElement).value).toBe("17:30");
    expect(
      screen
        .getByRole("button", { name: "17:30" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.change(input, { target: { value: "2560" } });
    screen.getByText("Escribe la hora en 24 h, por ejemplo 17:30.");
    fireEvent.click(screen.getByRole("button", { name: "Todo el día" }));
    expect(onChange).toHaveBeenLastCalledWith("");
    expect((input as HTMLInputElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "10:00" }));
    expect(onChange).toHaveBeenLastCalledWith("10:00");
  });
});
