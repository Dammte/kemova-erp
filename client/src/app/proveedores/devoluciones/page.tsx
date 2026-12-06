import { Suspense } from "react";
import { SupplierReturnsPage } from "@/components/suppliers/SupplierReturnsPage";

// The filters and the open return are read from the address.
export default function SupplierReturnsRoute() {
  return (
    <Suspense>
      <SupplierReturnsPage />
    </Suspense>
  );
}
