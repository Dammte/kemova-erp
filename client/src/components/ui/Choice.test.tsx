import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SegmentedControl, SelectCards, SelectChips, SelectTiles } from "./Choice";

const OPTIONS = [
  { value: "a", label: "Uno" },
  { value: "b", label: "Dos", tone: "danger" as const },
];
afterEach(cleanup);

describe("Choice (design R4)", () => {
  it("is a named group of real radios, the chosen one checked", () => {
    render(<SegmentedControl label="Prioridad" options={OPTIONS} value="b" onChange={() => {}} />);
    const group = screen.getByRole("group", { name: "Prioridad" });
    expect(group).toBeTruthy();
    expect((screen.getByRole("radio", { name: "Dos" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("radio", { name: "Uno" }) as HTMLInputElement).checked).toBe(false);
  });

  it("chooses on change, and reports a pick only for a mouse click, not the arrows", () => {
    const onChange = vi.fn();
    const onPick = vi.fn();
    render(<SelectCards label="Equipos" options={OPTIONS} value={null} onChange={onChange} onPick={onPick} />);
    const radio = screen.getByRole("radio", { name: "Uno" });
    // The arrow keys fire a click with detail 0 on the radio they reach.
    fireEvent.click(radio, { detail: 0 });
    expect(onChange).toHaveBeenCalledWith("a");
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Dos" }), { detail: 1 });
    expect(onPick).toHaveBeenCalledWith("b");
  });

  it("gives every tile a check mark for when it is chosen, hidden from screen readers", () => {
    render(<SelectTiles label="Tipo" options={OPTIONS} value="a" onChange={() => {}} />);
    const check = screen.getByText("Uno").closest("label")?.querySelector("[aria-hidden] svg");
    expect(check).toBeTruthy();
  });

  it("ticks several chips as real checkboxes", () => {
    const onToggle = vi.fn();
    render(<SelectChips label="Síntomas" options={OPTIONS} values={["b"]} onToggle={onToggle} />);
    expect(screen.getByRole("group", { name: "Síntomas" })).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Dos" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Uno" }));
    expect(onToggle).toHaveBeenCalledWith("a");
  });
});
