import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { BalanceList, DocChip } from "./Documents";

afterEach(cleanup);

const ITEMS = [
  {
    id: "a",
    name: "RPHONE",
    amount: "120,50 €",
    sub: "pendiente de abonar · 2 devoluciones",
    warn: "1 sin abono hace más de 30 días",
  },
  {
    id: "b",
    name: "Otro proveedor",
    amount: "12,00 €",
    sub: "pendiente de abonar · 1 devolución",
  },
];

describe("DocChip", () => {
  it("carries its tone", () => {
    render(<DocChip tone="done">Abonada</DocChip>);
    expect(screen.getByText("Abonada").dataset.tone).toBe("done");
  });
});

describe("BalanceList", () => {
  it("lists each balance with its amount and warning", () => {
    render(
      <BalanceList
        title="Saldos por proveedor"
        meta="sin abonar"
        items={ITEMS}
      />,
    );
    const region = screen.getByRole("region", { name: "Saldos por proveedor" });
    const rows = within(region).getAllByRole("listitem");
    expect(rows[0].textContent).toBe(
      "RPHONE120,50 €pendiente de abonar · 2 devoluciones1 sin abono hace más de 30 días",
    );
    // Without onPick the rows are plain text, not buttons.
    expect(within(region).queryByRole("button")).toBeNull();
  });

  it("filters by a row and shows them all again on a second tap", () => {
    const pick = vi.fn();
    const { rerender } = render(
      <BalanceList
        title="Saldos"
        items={ITEMS}
        selected={null}
        onPick={pick}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /RPHONE/ }));
    expect(pick).toHaveBeenLastCalledWith("a");
    rerender(
      <BalanceList title="Saldos" items={ITEMS} selected="a" onPick={pick} />,
    );
    const on = screen.getByRole("button", { name: /RPHONE/ });
    expect(on.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(on);
    expect(pick).toHaveBeenLastCalledWith(null);
  });
});
