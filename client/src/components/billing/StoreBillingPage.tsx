"use client";

import { useAuth } from "@/components/auth/AuthProvider";
import { Page, PageHeader } from "@/components/ui";
import { StoreInvoices } from "./StoreInvoices";

/** «Facturación» of a partner store: the invoices Kemova has issued to it. */
export function StoreBillingPage() {
  const { user } = useAuth();
  return (
    <Page>
      <PageHeader title="Facturación" />
      {user?.storeId ? <StoreInvoices storeId={user.storeId} /> : null}
    </Page>
  );
}
