/**
 * Single entry point for calls to the backend.
 *
 * The browser always talks to `/api/*` on the frontend's own domain; Next.js
 * forwards those requests to the NestJS server (see `rewrites` in
 * next.config.ts). Keeping the API same-origin is what lets the session live in
 * an HttpOnly first-party cookie instead of a token readable by JavaScript.
 */
export const API_URL = "/api";

const LOGIN_PATH = "/login";
const CHANGE_PASSWORD_PATH = "/cuenta/contrasena";

function redirectTo(path: string) {
  if (typeof window === "undefined") return;
  if (window.location.pathname === path) return;
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.href = `${path}?next=${next}`;
}

/** When the server says the session ends (ms), from the X-Session-Ends header. */
let sessionEnds: number | null = null;
const endsListeners = new Set<(endsAt: number) => void>();

/** Notes the session's end from any signed-in answer. */
export function noteSessionEnds(res: Response) {
  const header = res.headers?.get?.("x-session-ends");
  const at = header ? Date.parse(header) : NaN;
  if (Number.isNaN(at)) return;
  sessionEnds = at;
  endsListeners.forEach((l) => l(at));
}
export const sessionEndsAt = () => sessionEnds;
/** Calls `listener` each time the session's end is known again; returns the unsubscribe. */
export function onSessionEnds(listener: (endsAt: number) => void) {
  endsListeners.add(listener);
  return () => {
    endsListeners.delete(listener);
  };
}

/**
 * Asks for the password again when the session has expired (Daniel,
 * 2026-12-03): resolves true once signed in again, false to go to the login.
 * Registered by the screen while someone is signed in.
 */
let reAuth: (() => Promise<boolean>) | null = null;
let reAuthing: Promise<boolean> | null = null;
export function setReAuth(handler: (() => Promise<boolean>) | null) {
  reAuth = handler;
}

/**
 * `fetch` with the session cookie. When the session has expired it asks for
 * the password without leaving the page and repeats the call, so nothing typed
 * is lost; without that, it sends the user to the login page. When a temporary
 * password must be changed it sends them to the change-password page.
 */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  let res = await fetch(input, { ...init, credentials: "include" });
  noteSessionEnds(res);

  const isAuthCall = input.startsWith(`${API_URL}/auth/`);
  if (res.status === 401 && !isAuthCall && reAuth) {
    // Several calls failing at once share one password prompt.
    reAuthing ??= reAuth().finally(() => {
      reAuthing = null;
    });
    if (await reAuthing) {
      res = await fetch(input, { ...init, credentials: "include" });
      noteSessionEnds(res);
    }
  }
  if (res.status === 401 && !isAuthCall) {
    redirectTo(LOGIN_PATH);
  } else if (res.status === 403 && !isAuthCall) {
    const body = await res.clone().json().catch(() => null);
    if (typeof body?.message === "string" && body.message.includes("cambiar tu contraseña")) {
      redirectTo(CHANGE_PASSWORD_PATH);
    }
  }
  return res;
}

/** Reads the server's error message (Nest returns `message` as string or string[]). */
export async function errorMessage(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => null);
  if (!body) return fallback;
  if (Array.isArray(body.message)) return body.message.join(", ");
  if (typeof body.message === "string") return body.message;
  return fallback;
}
