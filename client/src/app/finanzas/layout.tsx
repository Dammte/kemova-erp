"use client";

import type { ReactNode } from "react";
import { PartnersOnly } from "@/components/auth/PartnersOnly";

// The business's costs and profit: the owner's alone (Daniel, 2026-12-06).
export default function FinanzasLayout({ children }: { children: ReactNode }) {
  return <PartnersOnly what="Finanzas">{children}</PartnersOnly>;
}
