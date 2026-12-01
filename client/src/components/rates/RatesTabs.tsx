"use client";

import Link from "next/link";
import { useAuth } from "@/components/auth/AuthProvider";
import styles from "./Rates.module.css";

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
  const tabs: [RatesView, string, string][] = [
    ["matriz", "Matriz", "/tarifas"],
    ["lista", "Lista", "/tarifas?vista=lista"],
  ];
  return (
    <nav className={styles.views} aria-label="Vista de tarifas">
      {tabs.map(([view, label, href]) => (
        <Link
          key={view}
          href={href}
          className={styles.view}
          aria-current={view === current ? "page" : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
