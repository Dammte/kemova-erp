"use client";

import type { ReactNode } from "react";
import { PartnersOnly } from "@/components/auth/PartnersOnly";

// Hidden from the partner stores for now (Daniel, 2026-12-03).
export default function EnviosLayout({ children }: { children: ReactNode }) {
  return <PartnersOnly what="Envíos y comisiones">{children}</PartnersOnly>;
}
