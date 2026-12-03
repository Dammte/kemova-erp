"use client";

import { useEffect, useState } from "react";
import { FileDown, Share2 } from "lucide-react";
import { Button } from "@/components/ui";
import { API_URL, apiFetch } from "@/lib/api";
import type { ReceiptStore } from "@/components/receipt/receiptModel";
import type { QuoteDetail } from "./quotes";
import { quoteFileName, quotePdf, sendFile } from "./quotePdf";
import styles from "./Quotes.module.css";

/** Whether this browser can hand a PDF to other apps (phones, mostly). */
function canShareFiles(): boolean {
  try {
    const probe = new File([""], "x.pdf", { type: "application/pdf" });
    return typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [probe] });
  } catch {
    return false;
  }
}

/** «Descargar PDF», and «Compartir» where the phone can send the file on. */
export function QuotePdfButton({ quote, store }: { quote: QuoteDetail; store?: ReceiptStore | null }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [share, setShare] = useState(false);
  useEffect(() => setShare(canShareFiles()), []);

  const make = async (viaShare: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      // Without the store the PDF still goes out, just without its header data.
      const shop =
        store !== undefined
          ? store
          : await apiFetch(`${API_URL}/stores/${quote.storeId}`)
              .then((r) => (r.ok ? (r.json() as Promise<ReceiptStore>) : null))
              .catch(() => null);
      await sendFile(await quotePdf(quote, shop), quoteFileName(quote), viaShare);
    } catch {
      setProblem("No se ha podido crear el PDF. Prueba otra vez.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="secondary" size="sm" loading={busy} icon={<FileDown size={16} aria-hidden />} onClick={() => void make(false)}>
        Descargar PDF
      </Button>
      {share && (
        <Button variant="secondary" size="sm" disabledReason={busy ? "Creando el PDF…" : undefined} icon={<Share2 size={16} aria-hidden />} onClick={() => void make(true)}>
          Compartir
        </Button>
      )}
      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
    </>
  );
}
