import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ActionCard, ActionSection } from "./ActionCard";

afterEach(cleanup);

function show(missing: string | null) {
  const onSubmit = vi.fn();
  const onBack = vi.fn();
  render(
    <ActionCard
      title="Entregar MP-0001"
      summary="Lucía Fernández · iPhone 13"
      effect="También queda como finalizada"
      submitLabel="Entregar"
      missing={missing}
      onSubmit={onSubmit}
      onBack={onBack}
    >
      <ActionSection title="Forma de pago" invalid={Boolean(missing)}>
        <input aria-label="Nota" />
      </ActionSection>
    </ActionCard>,
  );
  return {
    onSubmit,
    onBack,
    card: screen.getByRole("form", { name: "Entregar MP-0001" }),
  };
}

describe("ActionCard (design R5 A·07)", () => {
  it("names the card with its verb and code and shows the summary and the effect", () => {
    show(null);
    screen.getByText("Lucía Fernández · iPhone 13");
    screen.getByText("También queda como finalizada");
    screen.getByRole("heading", { name: "Forma de pago" });
  });

  it("puts what is missing on the button and does not submit", () => {
    const { onSubmit } = show("Elige la forma de pago");
    const button = screen.getByRole("button", {
      name: "Elige la forma de pago",
    });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(document.querySelector("section[data-invalid]")).toBeTruthy();
  });

  it("submits with the button or Ctrl+Intro, and Esc or «Volver» go back", () => {
    const { onSubmit, onBack, card } = show(null);
    fireEvent.click(screen.getByRole("button", { name: "Entregar" }));
    fireEvent.keyDown(card, { key: "Enter", ctrlKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(card, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});
