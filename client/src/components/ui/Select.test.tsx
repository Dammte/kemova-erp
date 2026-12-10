import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { Select, type SelectOption } from "./Select";

afterEach(cleanup);

const REASONS: SelectOption<string>[] = [
  { value: "unused", label: "Sin usar" },
  { value: "wrong", label: "Equivocada" },
  { value: "faulty", label: "Defectuosa" },
  { value: "other", label: "Otro" },
];

function Harness({
  options = REASONS,
  onChange = () => {},
}: {
  options?: SelectOption<string>[];
  onChange?: (v: string) => void;
}) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <Select
      label="Motivo"
      options={options}
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange(v);
      }}
    />
  );
}

describe("Select", () => {
  it("opens a list, picks with a click and shows the choice", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const box = screen.getByRole("combobox", { name: "Motivo" });
    expect(box.textContent).toBe("Elige…");
    fireEvent.click(box);
    expect(box.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: "Defectuosa" }));
    expect(onChange).toHaveBeenCalledWith("faulty");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(box.textContent).toBe("Defectuosa");
    fireEvent.click(box);
    expect(
      screen
        .getByRole("option", { name: "Defectuosa" })
        .getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("moves with the arrows, Inicio/Fin and a letter, picks with Intro and closes with Esc", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const box = screen.getByRole("combobox", { name: "Motivo" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    const active = () =>
      document.getElementById(box.getAttribute("aria-activedescendant") ?? "")
        ?.textContent;
    expect(active()).toBe("Sin usar");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(active()).toBe("Equivocada");
    fireEvent.keyDown(box, { key: "End" });
    expect(active()).toBe("Otro");
    fireEvent.keyDown(box, { key: "Home" });
    fireEvent.keyDown(box, { key: "d" });
    expect(active()).toBe("Defectuosa");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("wrong");
  });

  it("adds a search with more than 8 options", () => {
    const many = Array.from({ length: 11 }, (_, i) => ({
      value: `p${i}`,
      label: i === 7 ? "RecambiosNorte" : `Proveedor ${i}`,
    }));
    const onChange = vi.fn();
    render(<Harness options={many} onChange={onChange} />);
    fireEvent.click(screen.getByRole("combobox", { name: "Motivo" }));
    const search = screen.getByLabelText("Buscar en la lista");
    fireEvent.change(search, { target: { value: "norte" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "RecambiosNorte",
    ]);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("p7");
    fireEvent.click(screen.getByRole("combobox", { name: "Motivo" }));
    fireEvent.change(screen.getByLabelText("Buscar en la lista"), {
      target: { value: "zzz" },
    });
    screen.getByText("Nada con «zzz».");
  });

  it("closes when clicking elsewhere", () => {
    render(
      <>
        <Harness />
        <p>fuera</p>
      </>,
    );
    fireEvent.click(screen.getByRole("combobox", { name: "Motivo" }));
    fireEvent.pointerDown(screen.getByText("fuera"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
