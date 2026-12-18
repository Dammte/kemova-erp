import { describe, expect, it } from "vitest";
import { matchesModel, modelSearchText, supplierSearchUrl } from "./SupplierLookup";
import type { SupplierData } from "@/components/suppliers/suppliers";

const supplier = (path: string | null) =>
  ({ connection: { baseUrl: "https://rphoneb2b.com", detail: { productSearchPath: path } } }) as unknown as SupplierData;

describe("supplierSearchUrl", () => {
  it("opens the shop's own search with what was typed", () => {
    expect(supplierSearchUrl(supplier("/jolisearch?s={ref}"), "pantalla iPhone 13")).toBe(
      "https://rphoneb2b.com/jolisearch?s=pantalla%20iPhone%2013",
    );
  });
  it("falls back to the PrestaShop search and gives nothing without text or connection", () => {
    expect(supplierSearchUrl(supplier(null), "a54")).toBe("https://rphoneb2b.com/jolisearch?s=a54");
    expect(supplierSearchUrl(supplier(null), "  ")).toBeNull();
    expect(supplierSearchUrl({ connection: null } as unknown as SupplierData, "a54")).toBeNull();
  });
});

describe("model filter (Daniel, 2026-12-18)", () => {
  it("searches the model alone, with the brand only when the model is too short", () => {
    expect(modelSearchText("Apple", "iPhone 13")).toBe("iPhone 13");
    expect(modelSearchText("Xiaomi", "A5")).toBe("Xiaomi A5");
  });
  it("keeps products of that model and drops its siblings and other models", () => {
    expect(matchesModel("Pantalla completa Apple iPhone 13 negro", "iPhone 13")).toBe(true);
    expect(matchesModel("Pantalla iPhone 13 Pro Max", "iPhone 13")).toBe(false);
    expect(matchesModel("Batería iPhone 13 mini", "iPhone 13")).toBe(false);
    expect(matchesModel("Pantalla iPhone 13 Pro", "iPhone 13 Pro")).toBe(true);
    expect(matchesModel("Funda Samsung Galaxy A54", "iPhone 13")).toBe(false);
    expect(matchesModel("Pantalla Samsung A54 5G", "Galaxy A54")).toBe(false);
  });
});
