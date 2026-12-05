import { describe, expect, it } from "vitest";
import { isActive, navFor } from "./nav";

const labels = (items: { label: string }[]) => items.map((i) => i.label);

describe("navFor", () => {
  it("the partners see stock and settings", () => {
    const nav = navFor("SUPER_ADMIN", true);
    expect(labels(nav.main)).toEqual([
      "Panel",
      "Órdenes",
      "Envíos",
      "Presupuestos",
      "Tarifas",
      "Clientes",
      "Inventario",
      "Proveedores",
      "Dinero",
      "Facturación",
    ]);
    expect(labels(nav.settings)).toEqual([
      "Catálogo",
      "Plantillas",
      "Usuarios",
      "Tienda",
      "Papelera",
      "Copia de seguridad",
    ]);
  });

  it("a store sees no stock, no Envíos and no Dinero; its settings are its notice texts and its Excel", () => {
    const nav = navFor("STORE_ADMIN", true);
    expect(labels(nav.main)).toEqual([
      "Panel",
      "Órdenes",
      "Presupuestos",
      "Tarifas",
      "Clientes",
    ]);
    expect(labels(nav.settings)).toEqual(["Plantillas", "Exportar datos"]);
  });
});

describe("Envíos", () => {
  it("is in the menu only when there are partner stores", () => {
    expect(labels(navFor("SUPER_ADMIN").main)).not.toContain("Envíos");
    expect(labels(navFor("SUPER_ADMIN", true).main)).toContain("Envíos");
  });
});

describe("isActive", () => {
  it("matches the section and its pages, not lookalikes", () => {
    expect(isActive("/clients", "/clients")).toBe(true);
    expect(isActive("/clients", "/clients/42")).toBe(true);
    expect(isActive("/serviceOrders", "/serviceOrders/newServiceOrder")).toBe(
      true,
    );
    expect(isActive("/services", "/serviceOrders")).toBe(false);
    expect(isActive("/clients", "/clientsx")).toBe(false);
  });

  it("Proveedores stays lit on both its tabs", () => {
    expect(isActive("/proveedores/pedidos", "/proveedores/pedidos")).toBe(true);
    expect(isActive("/proveedores/pedidos", "/proveedores")).toBe(true);
    expect(isActive("/inventario", "/proveedores")).toBe(false);
  });

  it("Órdenes stays lit on the older order screens", () => {
    expect(isActive("/ordenes", "/ordenes")).toBe(true);
    expect(isActive("/ordenes", "/serviceOrders/42")).toBe(true);
    expect(isActive("/ordenes", "/services")).toBe(false);
  });

  it("Tarifas stays lit on the old «Servicios» address", () => {
    expect(isActive("/tarifas", "/tarifas")).toBe(true);
    expect(isActive("/tarifas", "/servicios")).toBe(true);
    expect(isActive("/tarifas", "/services")).toBe(true);
  });

  it("Clientes stays lit on the older client screens", () => {
    expect(isActive("/clientes", "/clientes")).toBe(true);
    expect(isActive("/clientes", "/clients/42")).toBe(true);
  });

  it("Inventario stays lit on the older part screens", () => {
    expect(isActive("/inventario", "/inventory/add-part")).toBe(true);
  });
});
