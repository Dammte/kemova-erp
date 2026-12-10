"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  commissionLabel,
  type CommissionType,
  type StoreData,
} from "@/components/stores/stores";
import { Button, Select } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { InvoiceDraft } from "./InvoiceDraft";
import { Settlement, type CommissionSettlement } from "./Settlement";
import { formatDay } from "./shipments";
import styles from "./Shipments.module.css";

/** GET /api/stores/:id/commissions. */
export interface CommissionMonth {
  month: string;
  store: { id: string; name: string };
  lines: {
    orderId: string;
    orderCode: string;
    /** The day the workshop finished it (Daniel, 2026-12-10). */
    finishedAt: string;
    clientName: string;
    device: string | null;
    /** The order's price, with VAT. */
    price: string;
    commissionType: CommissionType | null;
    commissionValue: string | null;
    commissionAmount: string;
    warranty: boolean;
  }[];
  /** The price of the month's finished orders. */
  collected: string;
  commission: string;
  toKenova: string;
  /** Left pending by the previous settlement (negative: the store paid more). */
  carriedIn: string;
  /** toKenova + carriedIn: what the store has to hand over. */
  due: string;
  settlement: CommissionSettlement | null;
}

type StoreOption = Pick<
  StoreData,
  "id" | "name" | "legalName" | "taxId" | "billingPeriod"
> & {
  isMain: boolean;
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** From this many orders the totals stay pinned while the list scrolls. */
export const MANY_LINES = 100;

/** «Comisiones_Medina de Pomar_2026-10.xlsx». */
export function exportFileName(data: CommissionMonth): string {
  const store = data.store.name.replace(/[\\/:*?"<>|]/g, "").trim();
  return `Comisiones_${store}_${data.month}.xlsx`;
}

/**
 * The sheet rows: one per order, amounts as numbers so they add up in Excel,
 * then the month's totals.
 */
export function exportRows(data: CommissionMonth): (string | number)[][] {
  const money = (v: string) => Math.round(Number(v) * 100) / 100;
  const rows: (string | number)[][] = [
    [
      "Orden",
      "Finalizada",
      "Cliente",
      "Equipo",
      "Precio (€)",
      "Comisión",
      "Importe (€)",
    ],
    ...data.lines.map((l) => [
      l.orderCode,
      formatDay(l.finishedAt),
      l.clientName || "",
      l.device ?? "",
      money(l.price),
      l.warranty
        ? "garantía"
        : commissionLabel(l.commissionType, l.commissionValue),
      money(l.commissionAmount),
    ]),
    [],
    ["Precio de las órdenes", "", "", "", money(data.collected)],
    [
      `Comisión de ${data.store.name}`,
      "",
      "",
      "",
      "",
      "",
      money(data.commission),
    ],
    ["Del mes para Kemova", "", "", "", money(data.toKenova)],
  ];
  if (Number(data.carriedIn) !== 0) {
    rows.push(["Saldo de meses anteriores", "", "", "", money(data.carriedIn)]);
  }
  rows.push(["A entregar a Kemova", "", "", "", money(data.due)]);
  return rows;
}

/** The order count and «Exportar a Excel», above the month's orders. */
function ExportBar({ data }: { data: CommissionMonth }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setProblem(null);
    try {
      // Loaded on demand: the library is large and only this button needs it.
      const XLSX = await import("xlsx");
      const sheet = XLSX.utils.aoa_to_sheet(exportRows(data));
      sheet["!cols"] = [12, 12, 24, 22, 12, 14, 12].map((wch) => ({ wch }));
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        book,
        sheet,
        monthLabel(data.month).slice(0, 31),
      );
      XLSX.writeFile(book, exportFileName(data));
    } catch {
      setProblem("No se ha podido crear el Excel. Reintenta.");
    } finally {
      setBusy(false);
    }
  };
  const n = data.lines.length;
  return (
    <>
      <div className={styles.exportBar}>
        <span className={styles.sub}>
          {n === 1 ? "1 orden finalizada" : `${n} órdenes finalizadas`}
        </span>
        <Button
          variant="secondary"
          loading={busy}
          loadingText="Preparando…"
          onClick={run}
        >
          Exportar a Excel
        </Button>
      </div>
      {problem && (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

/** This month in Madrid, as AAAA-MM. */
export function currentMonth(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
  }).format(now);
}

/** «octubre de 2026». */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("es-ES", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 15)));
}

/** The month before or after, as AAAA-MM. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Design R2 3.14 «Comisiones»: a partner store's month, as it is frozen on
 * each delivered order. The partners pick the store; a store sees its own,
 * read only.
 */
export function Commissions() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const partner = user?.role === "SUPER_ADMIN";
  const askedMonth = params.get("mes");
  const month =
    askedMonth && MONTH.test(askedMonth) ? askedMonth : currentMonth();
  const [stores, setStores] = useState<StoreOption[] | null>(null);
  const [data, setData] = useState<CommissionMonth | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!partner) return;
    let live = true;
    apiFetch(`${API_URL}/stores`)
      .then(async (res) => {
        const all = res.ok ? ((await res.json()) as StoreOption[]) : [];
        if (live) setStores(all.filter((s) => !s.isMain));
      })
      .catch(() => live && setStores([]));
    return () => {
      live = false;
    };
  }, [partner]);

  const storeId = partner
    ? (params.get("tienda") ?? stores?.[0]?.id ?? null)
    : (user?.storeId ?? null);

  useEffect(() => {
    if (!storeId) return;
    let live = true;
    setData(null);
    setProblem(null);
    apiFetch(`${API_URL}/stores/${storeId}/commissions?month=${month}`)
      .then(async (res) => {
        if (!res.ok) {
          const message = await errorMessage(
            res,
            "No se ha podido cargar la comisión.",
          );
          if (live) setProblem(message);
          return;
        }
        const body = (await res.json()) as CommissionMonth;
        if (live) setData(body);
      })
      .catch(() => live && setProblem("No se ha podido cargar la comisión."));
    return () => {
      live = false;
    };
  }, [storeId, month, reload]);

  const go = (next: { tienda?: string; mes?: string }) => {
    const p = new URLSearchParams({ vista: "comisiones" });
    const tienda = next.tienda ?? (partner ? storeId : null);
    if (tienda) p.set("tienda", tienda);
    p.set("mes", next.mes ?? month);
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  };

  const openStore = stores?.find((s) => s.id === storeId) ?? null;
  const noStores = partner && stores !== null && stores.length === 0;

  return (
    <section className={styles.commissions} aria-label="Comisiones">
      <div className={styles.commissionBar}>
        <h1 className={styles.title}>Comisiones</h1>
        {partner && stores && stores.length > 0 && (
          <Select
            label="Tienda"
            className={styles.storePick}
            options={stores.map((s) => ({ value: s.id, label: s.name }))}
            value={storeId}
            onChange={(id) => go({ tienda: id })}
          />
        )}
        <div className={styles.monthPicker} role="group" aria-label="Mes">
          <button
            type="button"
            className={styles.filter}
            aria-label="Mes anterior"
            onClick={() => go({ mes: shiftMonth(month, -1) })}
          >
            ‹
          </button>
          <span className={styles.monthName}>{monthLabel(month)}</span>
          <button
            type="button"
            className={styles.filter}
            aria-label="Mes siguiente"
            onClick={() => go({ mes: shiftMonth(month, 1) })}
          >
            ›
          </button>
        </div>
      </div>

      {noStores ? (
        <div className={styles.empty}>
          <p>
            Aún no hay tiendas aliadas, así que no hay comisiones que liquidar.
          </p>
        </div>
      ) : problem ? (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      ) : !data ? (
        <p className={styles.sub}>Cargando comisión…</p>
      ) : (
        <>
          <dl
            className={`${styles.totals} ${data.lines.length > MANY_LINES ? styles.pinned : ""}`}
          >
            <div>
              <dt>Precio de las órdenes</dt>
              <dd>{formatEur(data.collected)}</dd>
            </div>
            <div>
              <dt>Comisión de {data.store.name}</dt>
              <dd>{formatEur(data.commission)}</dd>
            </div>
            {Number(data.carriedIn) === 0 ? (
              <div className={styles.totalMain}>
                <dt>A entregar a Kemova</dt>
                <dd>{formatEur(data.toKenova)}</dd>
              </div>
            ) : (
              <>
                <div>
                  <dt>Del mes para Kemova</dt>
                  <dd>{formatEur(data.toKenova)}</dd>
                </div>
                <div>
                  <dt>Saldo de meses anteriores</dt>
                  <dd>{formatEur(data.carriedIn)}</dd>
                </div>
                <div className={styles.totalMain}>
                  <dt>A entregar a Kemova</dt>
                  <dd>{formatEur(data.due)}</dd>
                </div>
              </>
            )}
          </dl>

          {storeId && (
            <Settlement
              key={`${storeId}-${month}`}
              storeId={storeId}
              storeName={data.store.name}
              month={month}
              due={data.due}
              settlement={data.settlement}
              partner={partner}
              onChange={() => setReload((n) => n + 1)}
            />
          )}

          {data.lines.length > 0 && <ExportBar data={data} />}

          {data.lines.length === 0 ? (
            <div className={styles.empty}>
              <p>
                Este mes aún no hay órdenes finalizadas, así que no hay
                comisión.
              </p>
            </div>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Orden</th>
                    <th scope="col">Finalizada</th>
                    <th scope="col">Cliente</th>
                    <th scope="col">Equipo</th>
                    <th scope="col" className={styles.num}>
                      Precio
                    </th>
                    <th scope="col">Comisión</th>
                    <th scope="col" className={styles.num}>
                      Importe
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.lines.map((l) => (
                    <tr key={l.orderId}>
                      <td>
                        <Link
                          href={`/ordenes?orden=${l.orderId}`}
                          className={styles.code}
                        >
                          {l.orderCode}
                        </Link>
                      </td>
                      <td>{formatDay(l.finishedAt)}</td>
                      <td>{l.clientName || "—"}</td>
                      <td>{l.device ?? "—"}</td>
                      <td className={styles.num}>{formatEur(l.price)}</td>
                      <td>
                        {l.warranty
                          ? "garantía"
                          : commissionLabel(
                              l.commissionType,
                              l.commissionValue,
                            )}
                      </td>
                      <td className={styles.num}>
                        {formatEur(l.commissionAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {partner && openStore && (
            <InvoiceDraft
              key={`draft-${storeId}-${month}`}
              data={data}
              period={openStore.billingPeriod ?? "monthly"}
              legalName={openStore.legalName}
              taxId={openStore.taxId}
            />
          )}

          <p className={styles.sub}>
            Cada orden cuenta en el mes en que se finaliza, por su precio, la
            haya cobrado la tienda o no. La comisión se congela entonces:
            cambiarla en Configuración › Tienda no altera las ya finalizadas.
          </p>
        </>
      )}
    </section>
  );
}
