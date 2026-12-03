"use client";

import { BILLING_LABEL, type BillingPeriod } from "@/components/stores/stores";
import { formatEur } from "@/lib/format";
import type { CommissionMonth } from "./Commissions";
import { VAT_PCT, euros, invoiceDrafts } from "./invoiceDraftModel";
import styles from "./Shipments.module.css";

interface Props {
  data: CommissionMonth;
  period: BillingPeriod;
  /** The store's fiscal data, from Configuración › Tienda. */
  legalName: string | null;
  taxId: string | null;
}

/**
 * Facturación, PR 2: what Kemova would invoice the partner store for the
 * month, to type into Odoo. Only a draft: Odoo numbers and issues the legal
 * invoice, never the ERP.
 */
export function InvoiceDraft({ data, period, legalName, taxId }: Props) {
  const drafts = invoiceDrafts(data, period);
  if (drafts.length === 0) return null;
  const many = drafts.length > 1;
  return (
    <details className={styles.settlement}>
      <summary className={styles.draftSummary}>
        Borrador de factura{many ? `s (${drafts.length})` : ""} para{" "}
        {data.store.name}
      </summary>
      <p className={styles.sub}>
        {BILLING_LABEL[period]} · {legalName ?? data.store.name}
        {taxId ? ` · ${taxId}` : " · falta el NIF en Configuración › Tienda"}.
        Precio cobrado menos la comisión de la tienda, IVA {VAT_PCT} % incluido
        (por confirmar con la gestoría). El número y la factura legal los pone
        Odoo.
      </p>
      {drafts.map((d) => (
        <div key={d.lines[0].orderId} className={styles.tableWrap}>
          <table
            className={styles.table}
            aria-label={
              many ? `Factura de ${d.lines[0].orderCode}` : "Factura del mes"
            }
          >
            <thead>
              <tr>
                <th scope="col">Concepto</th>
                <th scope="col" className={styles.num}>
                  Base
                </th>
                <th scope="col" className={styles.num}>
                  IVA {VAT_PCT} %
                </th>
                <th scope="col" className={styles.num}>
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.orderId}>
                  <td>{l.concept}</td>
                  <td className={styles.num}>{formatEur(euros(l.base))}</td>
                  <td className={styles.num}>{formatEur(euros(l.vat))}</td>
                  <td className={styles.num}>{formatEur(euros(l.total))}</td>
                </tr>
              ))}
            </tbody>
            {d.lines.length > 1 && (
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <td className={styles.num}>{formatEur(euros(d.base))}</td>
                  <td className={styles.num}>{formatEur(euros(d.vat))}</td>
                  <td className={styles.num}>
                    <strong>{formatEur(euros(d.total))}</strong>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ))}
    </details>
  );
}
