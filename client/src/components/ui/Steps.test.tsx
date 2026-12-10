import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Steps } from "./Steps";

const STEPS = [
  { label: "Borrador", when: "01/12/2026" },
  { label: "Enviada", when: "05/12/2026" },
  { label: "Abonada" },
];

afterEach(cleanup);

describe("Steps", () => {
  it("ticks the stages behind and marks the current one", () => {
    render(<Steps label="Etapas" steps={STEPS} current={1} />);
    const items = screen.getAllByRole("listitem");
    expect(items.map((i) => i.dataset.state)).toEqual([
      "done",
      "current",
      "todo",
    ]);
    expect(screen.getByRole("listitem", { current: "step" }).textContent).toBe(
      "2Enviada05/12/2026",
    );
  });

  it("ticks the last stage once it is reached", () => {
    render(<Steps label="Etapas" steps={STEPS} current={2} />);
    expect(screen.getAllByRole("listitem").map((i) => i.dataset.state)).toEqual(
      ["done", "done", "done"],
    );
  });
});
