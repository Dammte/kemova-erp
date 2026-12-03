"use client";

import type { ReactNode } from "react";
import { PartnersOnly } from "@/components/auth/PartnersOnly";

// The till is for the partners (Daniel, 2026-12-03); stores use the Panel.
export default function DineroLayout({ children }: { children: ReactNode }) {
  return <PartnersOnly what="Dinero">{children}</PartnersOnly>;
}
