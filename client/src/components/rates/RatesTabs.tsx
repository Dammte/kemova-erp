"use client";

import { LayoutGrid, List } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { ViewSwitch } from "@/components/ui";

export type RatesView = "matriz" | "lista";

/**
 * Daniel, 2026-12-01: Tarifas and Servicios were two menu entries over the
 * same prices. One section now, two views: «Matriz» to look a price up by
 * model and repair, «Lista» to create and edit services. Stores only quote,
 * so they only get the matrix.
 */
export function RatesTabs({ current }: { current: RatesView }) {
  const { user } = useAuth();
  if (user?.role !== "SUPER_ADMIN") return null;
  return (
    <ViewSwitch
      label="Vista de tarifas"
      current={current}
      options={[
        { id: "matriz", label: "Matriz", href: "/tarifas", icon: <LayoutGrid size={16} aria-hidden /> },
        { id: "lista", label: "Lista", href: "/tarifas?vista=lista", icon: <List size={16} aria-hidden /> },
      ]}
    />
  );
}
