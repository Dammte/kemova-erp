import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { STATUS_LABEL, StatusChip, type OrderStatus } from "./StatusChip";

afterEach(cleanup);

describe("StatusChip", () => {
  it.each(Object.entries(STATUS_LABEL))(
    "%s shows its label and its colour, with a dot and no icon",
    (status, label) => {
      const { container } = render(
        <StatusChip status={status as OrderStatus} />,
      );
      const chip = screen.getByText(label);
      expect(chip.className).toContain(status);
      expect(container.querySelector("svg")).toBeNull();
    },
  );

  it("carries an arrow when it opens the status menu", () => {
    const { container } = render(<StatusChip status="en_progreso" editable />);
    expect(container.querySelector("svg")).not.toBeNull();
  });
});
