"use client";

import { PartnersOnly } from "@/components/auth/PartnersOnly";
import { RateImportPage } from "@/components/rates/RateImportPage";

/** «Importar CSV…» from Tarifas: the owner's alone, like the import API. */
export default function ImportarTarifasRoute() {
  return (
    <PartnersOnly what="Importar tarifas">
      <RateImportPage />
    </PartnersOnly>
  );
}
