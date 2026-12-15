import { describe, expect, it } from "vitest";
import { supplierSearchUrl } from "./SupplierLookup";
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
