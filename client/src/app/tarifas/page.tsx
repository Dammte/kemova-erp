import { Suspense } from "react";
import { RatesPage } from "@/components/rates/RatesPage";
import { ServicesPage } from "@/components/services/ServicesPage";

type Search = Promise<Record<string, string | string[] | undefined>>;

/** Tarifas: the matrix, or with ?vista=lista the list of services (see RatesTabs). */
export default async function TarifasPage({ searchParams }: { searchParams: Search }) {
  if ((await searchParams).vista === "lista") {
    // The list reads its filters and the open service from the address.
    return (
      <Suspense>
        <ServicesPage />
      </Suspense>
    );
  }
  return <RatesPage />;
}
