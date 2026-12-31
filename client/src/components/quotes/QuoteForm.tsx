"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, MoneyInput, Select, TextField } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import { formatEur } from "@/lib/format";
import { FAULT_LABEL } from "@/components/orders/orderListModel";
import type { OrderDetail } from "@/components/orders/orderDetail";
import { QUALITIES, qualityLabel } from "@/lib/qualities";
import { linesTotal, QUALITY_LABEL, type Quality, type QuoteDetail } from "./quotes";
import { QuoteClient, type QuoteClientValue } from "./QuoteClient";
import styles from "./Quotes.module.css";

const QUALITY_OPTIONS = [{ value: "", label: "—" }, ...QUALITIES.map((q) => ({ value: q, label: QUALITY_LABEL[q] }))];

interface DraftLine {
  key: number;
  serviceId: string | null;
  description: string;
  quality: Quality | null;
  qualityNote?: string | null;
  unitPrice: number | null;
}

/** GET /api/services/rates: what the line search offers. */
export interface Rate {
  id: string;
  name: string;
  price: string;
  quality: Quality | null;
  qualityNote?: string | null;
  model: { name: string; brand: string | null } | null;
}

const RATE_DELAY_MS = 250;
let nextKey = 1;
const line = (l: Omit<DraftLine, "key">): DraftLine => ({ key: nextKey++, ...l });

/** Finds a rate by repair and model and adds it as a line at its current price. */
export function RateSearch({ onPick }: { onPick: (rate: Rate) => void }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Rate[]>([]);
  const typed = q.trim();

  useEffect(() => {
    if (typed.length < 2) {
      setFound([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      apiFetch(`${API_URL}/services/rates?q=${encodeURIComponent(typed)}`, { signal: controller.signal })
        .then(async (res) => (res.ok ? setFound((await res.json()) as Rate[]) : setFound([])))
        .catch(() => undefined);
    }, RATE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [typed]);

  return (
    <div className={styles.rateSearch}>
      <TextField
        label="Añadir tarifa"
        type="search"
        autoComplete="off"
        placeholder="batería a54, pantalla 12 pro…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {found.length > 0 && (
        <ul className={styles.rates} aria-label="Tarifas encontradas">
          {found.slice(0, 8).map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className={styles.rate}
                onClick={() => {
                  onPick(r);
                  setQ("");
                }}
              >
                <span>
                  {r.name}
                  {r.quality && <span className={styles.muted}> · {qualityLabel(r.quality, null, r.qualityNote)}</span>}
                </span>
                <strong>{formatEur(r.price)}</strong>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Design 2.4: a new quote, or a draft being changed. Name and phone are
 * enough for the client; the lines come from Tarifas or are written by hand.
 */
export function QuoteForm({
  quote,
  serviceId,
  orderId,
  onSaved,
  onCancel,
}: {
  quote?: QuoteDetail;
  /** A rate to start with, from «Crear presupuesto» in Tarifas. */
  serviceId?: string | null;
  /** The order of a device already in the workshop («Hacer presupuesto»). */
  orderId?: string | null;
  onSaved: (q: QuoteDetail) => void;
  onCancel: () => void;
}) {
  const [client, setClient] = useState<QuoteClientValue>({
    clientId: quote?.clientId ?? null,
    clientName: quote?.clientName ?? "",
    clientPhone: quote?.clientPhone ?? "",
  });
  const { clientName, clientPhone } = client;
  const [brand, setBrand] = useState(quote?.brand ?? "");
  const [model, setModel] = useState(quote?.model ?? "");
  const [fault, setFault] = useState(quote?.fault ?? "");
  const [fee, setFee] = useState<number | null>(quote?.diagnosticFee ? Number(quote.diagnosticFee) : null);
  const [lines, setLines] = useState<DraftLine[]>(
    () => quote?.lines.map((l) => line({ ...l, unitPrice: Number(l.unitPrice) })) ?? [],
  );
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [orderCode, setOrderCode] = useState<string | null>(null);

  // From an order, the client and the device are already known.
  useEffect(() => {
    if (!orderId || quote) return;
    const controller = new AbortController();
    apiFetch(`${API_URL}/service-orders/${encodeURIComponent(orderId)}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          setProblem("No se ha podido leer la orden.");
          return;
        }
        const o = (await res.json()) as OrderDetail;
        setOrderCode(o.code);
        setClient({
          clientId: o.client.id,
          clientName: [o.client.firstName, o.client.lastName].filter(Boolean).join(" "),
          clientPhone: o.client.phoneNumber ?? "",
        });
        setBrand(o.device?.brand ?? "");
        setModel(o.device?.model ?? "");
        setFault([...o.reportedFaults.map((f) => FAULT_LABEL[f] ?? f), o.faultNotes].filter(Boolean).join(", ").slice(0, 300));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [orderId, quote]);

  useEffect(() => {
    if (!serviceId) return;
    const controller = new AbortController();
    apiFetch(`${API_URL}/services/${encodeURIComponent(serviceId)}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const r = (await res.json()) as Omit<Rate, "model">;
        setLines((ls) =>
          ls.some((l) => l.serviceId === r.id)
            ? ls
            : [...ls, line({ serviceId: r.id, description: r.name, quality: r.quality ?? null, qualityNote: r.qualityNote ?? null, unitPrice: Number(r.price) })],
        );
      })
      .catch(() => {
        // The rate is a shortcut; the form works the same without it.
      });
    return () => controller.abort();
  }, [serviceId]);

  const change = (key: number, patch: Partial<DraftLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const missing = [
    !clientName.trim() && "el nombre",
    !clientPhone.trim() && "el teléfono",
    !model.trim() && "el modelo",
    lines.length === 0 && "una línea",
    lines.some((l) => !l.description.trim() || l.unitPrice === null) && "concepto e importe en cada línea",
  ].filter(Boolean) as string[];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (missing.length) return;
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(quote ? `${API_URL}/quotes/${quote.id}` : `${API_URL}/quotes`, {
        method: quote ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(orderId && !quote ? { orderId } : {}),
          // The order's quote keeps the order's client.
          ...(orderId || quote?.order ? {} : { clientId: client.clientId }),
          clientName,
          clientPhone,
          brand: brand || null,
          model,
          fault: fault || null,
          diagnosticFee: fee,
          lines: lines.map(({ serviceId, description, quality, qualityNote, unitPrice }) => ({
            serviceId,
            description,
            quality,
            qualityNote: quality === "original" ? (qualityNote ?? null) : null,
            unitPrice,
          })),
        }),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido guardar."));
        return;
      }
      onSaved((await res.json()) as QuoteDetail);
    } catch {
      setProblem("Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };

  const title = quote
    ? `Editar ${quote.code}`
    : orderId
      ? `Presupuesto de la orden ${orderCode ?? ""}`.trim()
      : "Nuevo presupuesto";

  return (
    <form className={styles.form} onSubmit={(e) => void submit(e)} aria-label={title}>
      <h2 className={styles.formTitle}>{title}</h2>
      {orderId && !quote && (
        <p className={styles.muted}>
          La orden pasa a «Pendiente cliente» hasta que el cliente responda.
        </p>
      )}
      <fieldset className={styles.fields}>
        <legend>
          Cliente <span className={styles.muted}>· basta nombre y teléfono</span>
        </legend>
        <QuoteClient value={client} onChange={setClient} locked={Boolean(orderId || quote?.order)} />
      </fieldset>
      <fieldset className={styles.fields}>
        <legend>Dispositivo</legend>
        <TextField label="Marca" value={brand} onChange={(e) => setBrand(e.target.value)} />
        <TextField label="Modelo" required value={model} onChange={(e) => setModel(e.target.value)} />
        <TextField label="Avería" className={styles.wide} value={fault} onChange={(e) => setFault(e.target.value)} />
      </fieldset>

      <fieldset className={styles.linesBox}>
        <legend>Líneas</legend>
        <RateSearch
          onPick={(r) =>
            setLines((ls) => [
              ...ls,
              line({ serviceId: r.id, description: r.name, quality: r.quality, qualityNote: r.qualityNote ?? null, unitPrice: Number(r.price) }),
            ])
          }
        />
        {lines.map((l, i) => (
          <div key={l.key} className={styles.lineRow}>
            <TextField
              label={`Concepto ${i + 1}`}
              value={l.description}
              onChange={(e) => change(l.key, { description: e.target.value })}
            />
            <Select
              label={`Calidad ${i + 1}`}
              className={styles.quality}
              options={QUALITY_OPTIONS}
              value={l.quality ?? ""}
              onChange={(q) => change(l.key, { quality: (q || null) as Quality | null })}
            />
            <MoneyInput label={`Importe ${i + 1}`} value={l.unitPrice} onChange={(v) => change(l.key, { unitPrice: v })} />
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Quitar ${l.description || `línea ${i + 1}`}`}
              icon={<Trash2 size={16} aria-hidden />}
              onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
            />
          </div>
        ))}
        <p>
          <Button
            variant="ghost"
            size="sm"
            icon={<Plus size={16} aria-hidden />}
            onClick={() => setLines((ls) => [...ls, line({ serviceId: null, description: "", quality: null, unitPrice: null })])}
          >
            Línea libre
          </Button>
        </p>
        <p className={styles.totalRow}>
          <span>Total</span>
          <strong aria-label="Total del presupuesto">{formatEur(linesTotal(lines))}</strong>
        </p>
      </fieldset>

      <MoneyInput
        label="Diagnóstico si no acepta"
        hint="Se cobra si el cliente dice que no. Déjalo vacío si no se cobra."
        value={fee}
        onChange={setFee}
      />

      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
      <p className={styles.actions}>
        <Button
          type="submit"
          variant="primary"
          loading={saving}
          loadingText="Guardando…"
          disabledReason={missing.length ? `Falta ${missing.join(", ")}` : undefined}
        >
          {quote ? "Guardar cambios" : "Crear borrador"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </p>
    </form>
  );
}
