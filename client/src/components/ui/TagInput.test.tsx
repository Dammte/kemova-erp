import { afterEach, describe, expect, it } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TagInput, splitTags } from "./TagInput";

afterEach(cleanup);

function Field({ start = "" }: { start?: string }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <TagInput label="Accesorios" quick={["Funda", "Cargador"]} value={value} onChange={setValue} />
      <output>{value}</output>
    </>
  );
}
const stored = () => document.querySelector("output")!.textContent;
const tags = () => within(screen.getByRole("list", { name: "Accesorios: añadidas" })).queryAllByRole("listitem").map((t) => t.textContent);

describe("TagInput (design R4)", () => {
  it("reads and writes one comma-separated text", () => {
    expect(splitTags(" Funda, ,Cargador ")).toEqual(["Funda", "Cargador"]);
  });

  it("adds with Enter or a comma, without repeats, and Backspace removes the last", () => {
    render(<Field start="Funda" />);
    const input = screen.getByRole("textbox", { name: "Accesorios" });
    fireEvent.change(input, { target: { value: "Caja" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.change(input, { target: { value: "funda, Tarjeta SIM" } });
    expect(tags()).toEqual(["Funda", "Caja", "Tarjeta SIM"]);
    expect(stored()).toBe("Funda, Caja, Tarjeta SIM");
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(stored()).toBe("Funda, Caja");
    fireEvent.click(screen.getByRole("button", { name: "Quitar «Funda»" }));
    expect(stored()).toBe("Caja");
  });

  it("offers the quick ones not added yet", () => {
    render(<Field start="Funda" />);
    expect(screen.queryByRole("button", { name: "Funda" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cargador" }));
    expect(stored()).toBe("Funda, Cargador");
    expect(screen.getByText("todas añadidas")).toBeTruthy();
  });
});
