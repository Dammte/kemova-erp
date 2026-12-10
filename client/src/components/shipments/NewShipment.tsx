"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button, Checkbox, Select, TextField } from "@/components/ui";
import { API_URL, apiFetch, errorMessage } from "@/lib/api";
import type { Shipment, ShipmentCandidate } from "./shipments";
import styles from "./Shipments.module.css";

interface Props {
  /** Partners choose the store the devices go back to; a store always ships to the workshop. */
  partner: boolean;
  onCreated: (id: string) => void;
  onCancel: () => void;
  /** Orders picked in the order list (B4): marked as soon as the devices load. */
  preselect?: string[];
}

interface StoreOption {
  id: string;
  name: string;
  isMain: boolean;
  isActive: boolean;
}

/**
 * Design R2 3.14 «Envío por lotes»: tick the devices, create the shipment,
 * then print its sheet. Without devices «Crear envío» stays disabled.
 */
export function NewShipment({
  partner,
  onCreated,
  onCancel,
  preselect = [],
}: Props) {
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [toStoreId, setToStoreId] = useState("");
  const [candidates, setCandidates] = useState<ShipmentCandidate[] | null>(
    null,
  );
  const [loadProblem, setLoadProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [carrier, setCarrier] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!partner) return;
    let live = true;
    apiFetch(`${API_URL}/stores`)
      .then(async (res) => {
        if (!res.ok) return;
        const all = (await res.json()) as StoreOption[];
        const partners = all.filter((s) => !s.isMain && s.isActive);
        if (!live) return;
        setStores(partners);
        // With one partner store there is nothing to choose.
        if (partners.length === 1) setToStoreId(partners[0].id);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [partner]);

  const ready = !partner || toStoreId !== "";
  // A stable key, so a new array from the parent does not reload the devices.
  const wantedKey = preselect.join(",");
  const wanted = wantedKey ? wantedKey.split(",") : [];
  useEffect(() => {
    if (!ready) return;
    let live = true;
    setCandidates(null);
    setLoadProblem(null);
    setPicked(new Set());
    const query = partner ? `?toStoreId=${toStoreId}` : "";
    apiFetch(`${API_URL}/shipments/candidates${query}`)
      .then(async (res) => {
        if (!res.ok) {
          const message = await errorMessage(
            res,
            "No se han podido cargar los equipos.",
          );
          if (live) setLoadProblem(message);
          return;
        }
        const list = (await res.json()) as ShipmentCandidate[];
        if (!live) return;
        setCandidates(list);
        if (wantedKey) {
          const ids = new Set(list.map((c) => c.orderId));
          setPicked(new Set(wantedKey.split(",").filter((id) => ids.has(id))));
        }
      })
      .catch(
        () => live && setLoadProblem("No se han podido cargar los equipos."),
      );
    return () => {
      live = false;
    };
  }, [ready, partner, toStoreId, wantedKey]);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const all =
    candidates !== null &&
    candidates.length > 0 &&
    picked.size === candidates.length;
  const toggleAll = () =>
    setPicked(all ? new Set() : new Set(candidates?.map((c) => c.orderId)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (picked.size === 0) return;
    setSaving(true);
    setProblem(null);
    try {
      const res = await apiFetch(`${API_URL}/shipments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderIds: [...picked],
          ...(partner ? { toStoreId } : {}),
          ...(carrier.trim() ? { carrier: carrier.trim() } : {}),
        }),
      });
      if (!res.ok) {
        setProblem(await errorMessage(res, "No se ha podido crear el envío."));
        return;
      }
      onCreated(((await res.json()) as Shipment).id);
    } catch {
      setProblem("No se ha podido crear el envío. Comprueba la conexión.");
    } finally {
      setSaving(false);
    }
  };

  // Picked in the order list but not shippable from here (wrong store or place).
  const left =
    candidates === null
      ? 0
      : wanted.filter((id) => !candidates.some((c) => c.orderId === id)).length;

  const destination = partner
    ? (stores.find((s) => s.id === toStoreId)?.name ?? "la tienda")
    : "el taller";

  return (
    <section className={styles.card} aria-label="Nuevo envío">
      <header className={styles.cardTitle}>
        <h2 className={styles.cardHeading}>
          {partner ? "Envío a tienda" : "Nuevo envío al taller"}
        </h2>
        <button
          type="button"
          className={styles.closeButton}
          aria-label="Cancelar envío"
          onClick={onCancel}
        >
          ×
        </button>
      </header>

      <form onSubmit={submit} className={styles.newForm}>
        {partner && (
          <Select
            label="Tienda a la que vuelve"
            placeholder="Elige la tienda…"
            className={styles.storePick}
            options={stores.map((s) => ({ value: s.id, label: s.name }))}
            value={toStoreId || null}
            onChange={setToStoreId}
          />
        )}

        {left > 0 && (
          <p className={styles.sub} role="status">
            {left === 1
              ? "Una de las órdenes elegidas no puede ir en este envío: es de otra tienda, ya viaja o está cerrada."
              : `${left} de las órdenes elegidas no pueden ir en este envío: son de otra tienda, ya viajan o están cerradas.`}
          </p>
        )}
        {!ready ? null : loadProblem ? (
          <p className={styles.error} role="alert">
            {loadProblem}
          </p>
        ) : candidates === null ? (
          <p className={styles.sub}>Cargando equipos…</p>
        ) : candidates.length === 0 ? (
          <div className={styles.empty}>
            <p>
              {partner
                ? `No hay equipos de ${destination} en el taller para devolver.`
                : "No hay equipos en la tienda pendientes de enviar al taller."}
            </p>
          </div>
        ) : (
          <fieldset className={styles.pickList}>
            <legend className={styles.sub}>
              {picked.size} de {candidates.length} equipos marcados
            </legend>
            <div className={styles.pickAll} onClick={toggleAll}>
              <Checkbox
                label="Marcar todos"
                checked={all ? true : picked.size > 0 ? "mixed" : false}
                onChange={toggleAll}
              />
              <span aria-hidden>Marcar todos</span>
            </div>
            {candidates.map((c) => (
              // The whole row ticks; the checkbox is what keyboards and screen readers use.
              <div
                key={c.orderId}
                className={styles.pick}
                data-picked={picked.has(c.orderId) || undefined}
                onClick={() => toggle(c.orderId)}
              >
                <Checkbox
                  label={`${c.orderCode} · ${c.clientName || "sin cliente"}`}
                  checked={picked.has(c.orderId)}
                  onChange={() => toggle(c.orderId)}
                />
                <span className={styles.code}>{c.orderCode}</span>
                <span>{c.clientName || "—"}</span>
                <span className={styles.sub}>
                  {c.device ?? "—"}
                  {c.accessories ? ` · ${c.accessories}` : ""}
                </span>
              </div>
            ))}
          </fieldset>
        )}

        <TextField
          label="Transportista (opcional)"
          value={carrier}
          maxLength={80}
          onChange={(e) => setCarrier(e.target.value)}
        />

        <div className={styles.actions}>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            loading={saving}
            disabledReason={
              picked.size === 0 ? "Añade al menos un equipo" : undefined
            }
          >
            Crear envío
          </Button>
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancelar
          </Button>
        </div>
        {problem && (
          <p className={styles.error} role="alert">
            {problem}
          </p>
        )}
      </form>
    </section>
  );
}
