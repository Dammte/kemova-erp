"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAuth } from "./AuthProvider";
import styles from "./PartnersOnly.module.css";

/**
 * A section kept for the partners (SUPER_ADMIN): a store that opens its
 * address, by link or by hand, gets a plain «Sin permiso» instead. The API
 * guards what matters; this only keeps the screen out of the way.
 */
export function PartnersOnly({ what, children }: { what: string; children: ReactNode }) {
  const { user } = useAuth();
  if (user && user.role !== "SUPER_ADMIN") {
    return (
      <div className={styles.page}>
        <div className={styles.empty}>
          <p>
            <strong>Sin permiso.</strong> {what} lo gestiona el administrador. Lo tuyo lo sigues desde el Panel.
          </p>
          <Link href="/panel" className={styles.link}>
            Volver al Panel
          </Link>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}
