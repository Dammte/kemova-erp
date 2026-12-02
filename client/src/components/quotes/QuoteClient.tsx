"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { Button, TextField } from "@/components/ui";
import type { FoundClient } from "@/components/intake/intake";
import { clientFullName, useClientSearch } from "@/components/intake/useClientSearch";
import intake from "@/components/intake/Intake.module.css";
import styles from "./Quotes.module.css";

/** Who the quote is for: a client already registered, or just a name and a phone. */
export interface QuoteClientValue {
  clientId: string | null;
  clientName: string;
  clientPhone: string;
}

/**
 * Daniel, 2026-12-02: the client is found as in «Nueva orden». A registered
 * client is linked; anyone else only needs a name and a phone, and gives the
 * rest when the quote is accepted and becomes an order.
 */
export function QuoteClient({
  value,
  onChange,
  locked = false,
}: {
  value: QuoteClientValue;
  onChange: (v: QuoteClientValue) => void;
  /** From an order the client is the order's: it cannot be changed here. */
  locked?: boolean;
}) {
  const [q, setQ] = useState("");
  const { found, loading } = useClientSearch(q);
  const [active, setActive] = useState(0);
  // Whether the linked client came with a phone; if not, it is asked for.
  // Checked when the client is linked, not on every keystroke.
  const [phoneKnown, setPhoneKnown] = useState(Boolean(value.clientPhone));
  useEffect(() => {
    setPhoneKnown(Boolean(value.clientPhone));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.clientId]);
  const typed = q.trim();

  if (value.clientId) {
    return (
      <>
        <div className={`${intake.chosen} ${styles.wide}`}>
          <span className={intake.chosenText}>
            <strong>{value.clientName}</strong>
            <span className={styles.muted}>{value.clientPhone || "Sin teléfono"} · cliente registrado</span>
          </span>
          {!locked && (
            <Button size="sm" variant="ghost" onClick={() => onChange({ clientId: null, clientName: "", clientPhone: "" })}>
              Cambiar
            </Button>
          )}
        </div>
        {/* The quote is sent by phone: a client registered without one gives it here. */}
        {!phoneKnown && (
          <TextField
            label="Teléfono para enviar el presupuesto"
            required
            type="tel"
            value={value.clientPhone}
            onChange={(e) => onChange({ ...value, clientPhone: e.target.value })}
          />
        )}
      </>
    );
  }

  const pick = (c: FoundClient) => {
    onChange({ clientId: c.id, clientName: clientFullName(c), clientPhone: c.phoneNumber ?? "" });
    setQ("");
  };
  const onKey = (e: KeyboardEvent) => {
    if (found.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (a + 1) % found.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a - 1 + found.length) % found.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(found[Math.min(active, found.length - 1)]);
    }
  };

  return (
    <>
      <div className={`${intake.search} ${styles.wide}`}>
        <TextField
          label="Buscar cliente · nombre, teléfono, email o DNI"
          hint="Si no está registrado, escribe abajo su nombre y teléfono."
          autoComplete="off"
          role="combobox"
          aria-expanded={typed.length >= 2}
          aria-controls="quote-client-results"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKey}
        />
        {typed.length >= 2 && (
          <ul id="quote-client-results" className={intake.results} role="listbox" aria-busy={loading}>
            {found.map((c, i) => (
              <li key={c.id} role="option" aria-selected={i === active}>
                <button type="button" className={intake.result} onClick={() => pick(c)} onMouseEnter={() => setActive(i)}>
                  <strong>{clientFullName(c)}</strong>
                  <span className={styles.muted}>{c.phoneNumber ?? "Sin teléfono"}</span>
                </button>
              </li>
            ))}
            {!loading && found.length === 0 && (
              <li className={intake.empty}>Ningún cliente coincide con «{typed}»: escribe sus datos abajo.</li>
            )}
          </ul>
        )}
      </div>
      <TextField
        label="Nombre"
        required
        value={value.clientName}
        onChange={(e) => onChange({ ...value, clientName: e.target.value })}
      />
      <TextField
        label="Teléfono"
        required
        type="tel"
        value={value.clientPhone}
        onChange={(e) => onChange({ ...value, clientPhone: e.target.value })}
      />
    </>
  );
}
