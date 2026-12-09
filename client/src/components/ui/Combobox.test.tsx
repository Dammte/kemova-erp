import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import {
  Combobox,
  matches,
  type ComboboxGroup,
  type ComboboxItem,
} from "./Combobox";

afterEach(cleanup);

const PARTS: (ComboboxItem & { stock: number })[] = [
  {
    id: "a",
    label: "Pantalla iPhone 13",
    mono: "PT2210",
    right: "stock 1",
    stock: 1,
  },
  {
    id: "b",
    label: "Batería iPhone 13",
    mono: "BT1300",
    right: "sin stock",
    rightTone: "warning",
    stock: 0,
  },
  {
    id: "c",
    label: "Pantalla Galaxy A54",
    mono: "PA54",
    right: "stock 2",
    stock: 2,
  },
];

const groups = (q: string): ComboboxGroup[] =>
  q.trim()
    ? [
        {
          label: "Coincidencias",
          items: PARTS.filter((p) => matches(`${p.label} ${p.mono}`, q)),
        },
      ]
    : [{ label: "En stock", items: PARTS.filter((p) => p.stock > 0) }];

function show(props: Partial<Parameters<typeof Combobox>[0]> = {}) {
  const onSelect = vi.fn();
  render(
    <Combobox
      label="Repuestos"
      groups={groups}
      onSelect={onSelect}
      {...props}
    />,
  );
  return {
    onSelect,
    input: screen.getByRole("combobox", {
      name: "Repuestos",
    }) as HTMLInputElement,
  };
}
const options = () =>
  screen.queryAllByRole("option").map((o) => o.getAttribute("aria-label"));

describe("Combobox (design R5 A·06)", () => {
  it("matches every word ignoring accents and case", () => {
    expect(matches("Batería iPhone 13 BT1300", "bateria ip")).toBe(true);
    expect(matches("Batería iPhone 13", "bateria a54")).toBe(false);
  });

  it("suggests on focus and filters by group while typing", () => {
    const { input } = show();
    expect(options()).toEqual([]);
    fireEvent.focus(input);
    expect(screen.getByRole("group", { name: "En stock" })).toBeTruthy();
    expect(options()).toEqual([
      "Pantalla iPhone 13 · PT2210 · stock 1",
      "Pantalla Galaxy A54 · PA54 · stock 2",
    ]);
    fireEvent.change(input, { target: { value: "bateria" } });
    expect(options()).toEqual(["Batería iPhone 13 · BT1300 · sin stock"]);
    expect(screen.getByRole("option").querySelector("mark")!.textContent).toBe(
      "Batería",
    );
  });

  it("moves with the arrows, picks with Intro and closes with Esc", () => {
    const { input, onSelect } = show();
    fireEvent.change(input, { target: { value: "pantalla" } });
    expect(input.getAttribute("aria-activedescendant")).toContain("-o-a");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1].getAttribute("aria-selected")).toBe(
      "true",
    );
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "c" }));
    // Single choice: the list closes after picking.
    expect(options()).toEqual([]);
    fireEvent.change(input, { target: { value: "pan" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(options()).toEqual([]);
  });

  it("in multi mode empties the field and stays open to add more", () => {
    const { input, onSelect } = show({ multi: true });
    fireEvent.change(input, { target: { value: "galaxy" } });
    fireEvent.click(
      screen.getByRole("option", { name: /Pantalla Galaxy A54/ }),
    );
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "c" }));
    expect(input.value).toBe("");
    expect(options().length).toBe(2);
  });

  it("says when nothing matches and offers the action with what was typed", () => {
    const run = vi.fn();
    const { input } = show({
      noResults: {
        text: (q) => `No hay «${q}» en el inventario.`,
        action: { label: () => "Pedir pieza…", run },
      },
    });
    fireEvent.change(input, { target: { value: "xyz" } });
    screen.getByText("No hay «xyz» en el inventario.");
    fireEvent.click(screen.getByRole("button", { name: "Pedir pieza…" }));
    expect(run).toHaveBeenCalledWith("xyz");
    expect(within(document.body).getByText("0 resultados")).toBeTruthy();
  });
});
