import type { ReactNode } from "react";

// What Kemova invoices the partner stores: the owner prepares it (Daniel,
// 2026-12-06); each store reads only its own invoices (2026-12-28), which the
// API scopes to the store.
export default function FacturacionLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
