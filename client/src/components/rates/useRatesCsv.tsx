"use client";

import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import type { PageAction } from "@/components/ui";
import { downloadRates } from "./rateImport";

/**
 * «Exportar CSV» and «Importar CSV…» in the header of Tarifas (design R5
 * E·5.11). Only the owner gets them, like the import and export API.
 */
export function useRatesCsv(): { actions: PageAction[]; error: string | null } {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (user?.role !== "SUPER_ADMIN") return { actions: [], error: null };
  const exportCsv = async () => {
    setBusy(true);
    setError(null);
    try {
      await downloadRates();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return {
    error,
    actions: [
      {
        label: busy ? "Exportando…" : "Exportar CSV",
        icon: <Download size={16} aria-hidden />,
        onClick: () => void exportCsv(),
        disabled: busy,
      },
      { label: "Importar CSV…", icon: <Upload size={16} aria-hidden />, href: "/tarifas/importar" },
    ],
  };
}
