import { describe, expect, it } from "vitest";
import { netPaid, panelBar, type PanelAction } from "./orderActionsModel";

const all = () => true;
const without =
  (...gone: PanelAction[]) =>
  (a: PanelAction) =>
    !gone.includes(a);

describe("panelBar (design R5 B·5.4)", () => {
  it("gives each status its primary, two secondary actions and the rest under «Más»", () => {
    expect(panelBar("en_progreso", all)).toEqual({
      primary: "finish",
      secondary: ["part", "notify"],
      more: ["deliver", "charge", "links", "warranty", "cancel", "delete"],
    });
    expect(panelBar("pendiente_cliente", all).primary).toBe("notify");
    expect(panelBar("pendiente_piezas", all).primary).toBe("part");
    expect(panelBar("finalizado", all)).toMatchObject({
      primary: "deliver",
      secondary: ["notify", "charge"],
    });
    expect(panelBar("entregado", all)).toMatchObject({
      primary: "print",
      secondary: ["refund", "charge"],
    });
  });

  it("moves up what is next when an action is not available", () => {
    // A store orders no parts and a client without a phone gets no notice.
    expect(panelBar("en_progreso", without("part", "notify"))).toMatchObject({
      primary: "finish",
      secondary: ["deliver", "charge"],
    });
  });

  it("keeps menu-only actions off the bar and «Eliminar orden…» last", () => {
    const bar = panelBar(
      "en_progreso",
      without("part", "notify", "deliver", "charge"),
    );
    expect(bar.secondary).toEqual([]);
    expect(bar.more.at(-1)).toBe("delete");
  });

  it("gives a cancelled order no primary action", () => {
    expect(panelBar("cancelado", all)).toEqual({
      primary: null,
      secondary: ["refund", "reopen"],
      more: ["links", "delete"],
    });
  });

  it("leads with going back to work once every part is in", () => {
    expect(panelBar("pendiente_piezas", all, { partsIn: true }).primary).toBe(
      "resume",
    );
  });
});

describe("netPaid", () => {
  it("is what was charged minus what was given back, in cents", () => {
    expect(
      netPaid([
        { kind: "charge", amount: "79.10" },
        { kind: "refund", amount: "20.05" },
      ]),
    ).toBe(59.05);
    expect(netPaid([])).toBe(0);
  });
});
