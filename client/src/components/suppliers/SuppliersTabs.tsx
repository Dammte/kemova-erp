import Link from "next/link";
import styles from "./Suppliers.module.css";

/**
 * Design R3 3.6: one «Proveedores» section. «Pedidos» first (daily use: what
 * was bought and what is still to arrive), «Por comprar» (the parts the
 * repairs wait for, to buy by hand), then the suppliers' directory.
 */
export function SuppliersTabs({
  current,
  pending,
  toBuy,
  suppliers,
}: {
  current: "pedidos" | "por-comprar" | "directorio";
  /** Orders waiting to be received, when known. */
  pending?: number;
  /** Parts ordered for repairs and not bought yet, when known. */
  toBuy?: number;
  /** Suppliers in the directory, when known. */
  suppliers?: number;
}) {
  const tab = (key: typeof current, href: string, label: string, count?: number) => (
    <Link href={href} className={styles.tab} aria-current={current === key ? "page" : undefined}>
      {label}
      {count !== undefined && count > 0 && <span className={styles.tabCount}>{count}</span>}
    </Link>
  );
  return (
    <nav className={styles.tabs} aria-label="Proveedores">
      {tab("pedidos", "/proveedores/pedidos", "Pedidos", pending)}
      {tab("por-comprar", "/proveedores/por-comprar", "Por comprar", toBuy)}
      {tab("directorio", "/proveedores", "Proveedores", suppliers)}
    </nav>
  );
}
