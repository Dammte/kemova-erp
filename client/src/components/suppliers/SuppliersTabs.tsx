import { PageTabs } from "@/components/ui";

/**
 * Design R3 3.6: one «Proveedores» section. «Pedidos» first (daily use: what
 * was bought and what is still to arrive), «Por comprar» (the parts the
 * repairs wait for, to buy by hand), «Devoluciones» (parts sent back and what
 * the supplier still owes), then the suppliers' directory.
 */
export function SuppliersTabs({
  current,
  pending,
  toBuy,
  suppliers,
  returns,
}: {
  current: "pedidos" | "por-comprar" | "devoluciones" | "directorio";
  /** Orders waiting to be received, when known. */
  pending?: number;
  /** Parts ordered for repairs and not bought yet, when known. */
  toBuy?: number;
  /** Suppliers in the directory, when known. */
  suppliers?: number;
  /** Returns sent and not credited yet, when known. */
  returns?: number;
}) {
  return (
    <PageTabs
      label="Proveedores"
      current={current}
      tabs={[
        { id: "pedidos", label: "Pedidos", href: "/proveedores/pedidos", count: pending },
        { id: "por-comprar", label: "Por comprar", href: "/proveedores/por-comprar", count: toBuy },
        { id: "devoluciones", label: "Devoluciones", href: "/proveedores/devoluciones", count: returns },
        { id: "directorio", label: "Proveedores", href: "/proveedores", count: suppliers },
      ]}
    />
  );
}
