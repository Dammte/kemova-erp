"use client";

import { useEffect, useState } from "react";
import { API_URL, apiFetch } from "@/lib/api";
import type { FoundClient } from "./intake";

/** Design 1.3: results from 2 characters, after 150 ms without typing. */
export const SEARCH_DELAY_MS = 150;

/**
 * The clients matching what is typed (name, phone, email or DNI), at most six.
 * Shared by the intake and the quotes, so both find a client the same way.
 */
export function useClientSearch(q: string): { found: FoundClient[]; loading: boolean } {
  const [found, setFound] = useState<FoundClient[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setFound([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      apiFetch(`${API_URL}/clients/search?q=${encodeURIComponent(term)}`, { signal: controller.signal })
        .then(async (res) => (res.ok ? ((await res.json()) as FoundClient[]) : []))
        .catch(() => [])
        .then((list) => {
          if (controller.signal.aborted) return;
          setFound(list.slice(0, 6));
          setLoading(false);
        });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  return { found, loading };
}

export const clientFullName = (c: { firstName: string; lastName: string | null }) =>
  [c.firstName, c.lastName].filter(Boolean).join(" ");
