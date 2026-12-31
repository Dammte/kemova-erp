import { describe, expect, it } from "vitest";
import { isScreenRepair, qualityLabel } from "./qualities";
import { qualityChoices } from "@/components/rates/RateEditor";

describe("screen qualities", () => {
  it("names the first screen quality after the model's screen", () => {
    expect(qualityLabel("oled", "oled")).toBe("Oled");
    expect(qualityLabel("oled")).toBe("Oled");
    expect(qualityLabel("oled", "lcd")).toBe("LCD");
    expect(qualityLabel("original", "lcd")).toBe("Original");
    expect(qualityLabel(null)).toBe("");
  });

  it("recognises the screen repairs, with or without the battery", () => {
    expect(isScreenRepair("Pantalla")).toBe(true);
    expect(isScreenRepair(" pantalla ")).toBe(true);
    expect(isScreenRepair("Pantalla + batería")).toBe(true);
    expect(isScreenRepair("Batería")).toBe(false);
    expect(isScreenRepair(null)).toBe(false);
  });

  it("offers a screen only Oled (or LCD) and Original, and keeps an old one visible", () => {
    expect(qualityChoices("Pantalla", null).map(([, l]) => l)).toEqual(["Sin calidad", "Oled", "Original"]);
    expect(qualityChoices("Pantalla", null, "lcd").map(([, l]) => l)).toEqual(["Sin calidad", "LCD", "Original"]);
    expect(qualityChoices("Pantalla", "compatible").map(([, l]) => l)).toEqual(["Sin calidad", "Oled", "Original", "Compatible (antigua)"]);
    const battery = qualityChoices("Batería", null).map(([q]) => q);
    expect(battery).toContain("compatible");
    expect(battery).toContain("service_pack");
    expect(battery).not.toContain("oled");
  });
});

describe("qualityLabel notice", () => {
  it("reads «Original (remanufacturada)» only on an original rate with a notice", () => {
    expect(qualityLabel("original", null, "remanufacturada")).toBe("Original (remanufacturada)");
    expect(qualityLabel("original", null, "  ")).toBe("Original");
    expect(qualityLabel("original")).toBe("Original");
    expect(qualityLabel("oled", null, "remanufacturada")).toBe("Oled");
  });
});
