"use client";

import { useAuth } from "@/components/auth/AuthProvider";
import { BillingPage } from "@/components/billing/BillingPage";
import { StoreBillingPage } from "@/components/billing/StoreBillingPage";

// The owner prepares the invoices; a partner store only reads its own (Daniel, 2026-12-28).
export default function FacturacionRoute() {
  const { user } = useAuth();
  if (!user) return null;
  if (user.role === "STORE_ADMIN") return <StoreBillingPage />;
  return <BillingPage />;
}
