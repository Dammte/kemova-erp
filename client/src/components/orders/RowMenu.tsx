"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Euro, Maximize2, MessageCircle, MoreHorizontal, NotebookPen, Printer, Tag, Truck } from "lucide-react";
import { shipmentFromOrders } from "@/components/shipments/shipments";
import menu from "./StatusMenu.module.css";
import styles from "./RowMenu.module.css";

interface Props {
  id: string;
  code: string;
  /** The order's own page. */
  href: string;
  /** Opens the payment dialog of this order. */
  onPay?: () => void;
  /** Opens the panel at the notice form (the client has a phone). */
  onNotify?: () => void;
  /** Opens the panel at the notes. */
  onNotes?: () => void;
}

/**
 * Daniel, 2026-12-01: what is done to one order from the list, printing
 * first, without ticking its box. The box stays for doing it to several.
 */
export function RowMenu({ id, code, href, onPay, onNotify, onNotes }: Props) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  return (
    // Clicks here must not open the row.
    <div className={menu.wrap} ref={wrap} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={styles.trigger}
        aria-label={`Acciones de ${code}`}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
      >
        <MoreHorizontal size={18} aria-hidden />
      </button>
      {open && (
        <div id={menuId} className={`${menu.menu} ${styles.menu}`} onClick={() => setOpen(false)}>
          <p className={menu.head}>{code}</p>
          <Link href={`/ordenes/${id}/resguardo`} className={`${menu.item} ${styles.item}`}>
            <Printer size={16} aria-hidden />
            Imprimir resguardo
          </Link>
          <Link href={`/ordenes/${id}/resguardo?formato=etiqueta`} className={`${menu.item} ${styles.item}`}>
            <Tag size={16} aria-hidden />
            Imprimir etiqueta
          </Link>
          {onPay && (
            <button type="button" className={`${menu.item} ${styles.item}`} onClick={onPay}>
              <Euro size={16} aria-hidden />
              Cobrar
            </button>
          )}
          {onNotify && (
            <button type="button" className={`${menu.item} ${styles.item}`} onClick={onNotify}>
              <MessageCircle size={16} aria-hidden />
              Notificar por WhatsApp
            </button>
          )}
          {onNotes && (
            <button type="button" className={`${menu.item} ${styles.item}`} onClick={onNotes}>
              <NotebookPen size={16} aria-hidden />
              Notas
            </button>
          )}
          <Link href={shipmentFromOrders([id])} className={`${menu.item} ${styles.item}`}>
            <Truck size={16} aria-hidden />
            Crear envío
          </Link>
          <Link href={href} className={`${menu.item} ${styles.item}`}>
            <Maximize2 size={16} aria-hidden />
            Abrir la ficha
          </Link>
        </div>
      )}
    </div>
  );
}
