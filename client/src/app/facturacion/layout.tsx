"use client";

import type { ReactNode } from "react";
import { PartnersOnly } from "@/components/auth/PartnersOnly";

// What Kemova invoices the partner stores: the owner's alone (Daniel, 2026-12-06).
export default function FacturacionLayout({
  children,
}: {
  children: ReactNode;
}) {
  return <PartnersOnly what="Facturación">{children}</PartnersOnly>;
}
