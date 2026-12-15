"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { API_URL, apiFetch } from "@/lib/api";
import styles from "./NotificationBell.module.css";

/** GET /api/notifications. */
export interface BellItem {
  id: string;
  kind: "part_received" | "store_note" | "part_late" | "stock_short";
  title: string;
  body: string | null;
  orderId: string | null;
  createdAt: string;
  readAt: string | null;
}

/** How often the bell looks again; the owner keeps the app open all day. */
export const BELL_POLL_MS = 60_000;

/**
 * Daniel, 2026-12-15: the owner's bell, with what is waiting (parts that
 * arrived, urgent notes from stores, parts to order from the supplier).
 */
export function NotificationBell() {
  const [items, setItems] = useState<BellItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(`${API_URL}/notifications`);
      if (!res.ok) return;
      const body = (await res.json()) as { items?: BellItem[]; unread?: number };
      setItems(Array.isArray(body.items) ? body.items : []);
      setUnread(body.unread ?? 0);
    } catch {
      // The bell is a convenience: the next look tries again.
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), BELL_POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  const read = async (n: BellItem) => {
    setOpen(false);
    if (n.readAt) return;
    setItems((all) => all.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
    setUnread((c) => Math.max(0, c - 1));
    await apiFetch(`${API_URL}/notifications/${n.id}/read`, { method: "POST" }).catch(() => undefined);
  };
  const readAll = async () => {
    setItems((all) => all.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
    setUnread(0);
    await apiFetch(`${API_URL}/notifications/read-all`, { method: "POST" }).catch(() => undefined);
  };

  return (
    <div className={styles.wrap} ref={wrap}>
      <button
        type="button"
        className={styles.bell}
        aria-label={unread > 0 ? `Avisos, ${unread} sin leer` : "Avisos"}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        <Bell size={18} aria-hidden />
        {unread > 0 && <span className={styles.badge}>{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div id={id} className={styles.panel} role="region" aria-label="Avisos">
          <div className={styles.head}>
            <strong>Avisos</strong>
            {unread > 0 && (
              <button type="button" className={styles.link} onClick={() => void readAll()}>
                Marcar todo como leído
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className={styles.empty}>Nada pendiente.</p>
          ) : (
            <ul className={styles.list}>
              {items.map((n) => {
                const content = (
                  <>
                    <span className={styles.title}>{n.title}</span>
                    {n.body && <span className={styles.body}>{n.body}</span>}
                  </>
                );
                return (
                  <li key={n.id} className={n.readAt ? styles.item : `${styles.item} ${styles.unread}`}>
                    {n.orderId ? (
                      <Link href={`/ordenes/${n.orderId}`} className={styles.row} onClick={() => void read(n)}>
                        {content}
                      </Link>
                    ) : (
                      <button type="button" className={styles.row} onClick={() => void read(n)}>
                        {content}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
