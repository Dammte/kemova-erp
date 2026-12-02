import type { NextConfig } from "next";

/**
 * The browser only ever calls `/api/*` on this domain and Next forwards it to
 * the NestJS server. That keeps the session cookie first-party and HttpOnly
 * (see server README, "Autenticación"). API_ORIGIN is a server-side variable:
 * it is not exposed to the browser bundle.
 */
const apiOrigin = process.env.API_ORIGIN ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:4000");
// Fail fast on a production build; a Vercel preview without API_ORIGIN still
// builds, but its /api calls return 404 instead of reaching any backend.
const isPreview = process.env.VERCEL_ENV === "preview" || process.env.VERCEL_ENV === "development";
if (!apiOrigin) {
  if (!isPreview) {
    throw new Error("API_ORIGIN must be set (e.g. https://twoinside.onrender.com) to build the frontend");
  }
  console.warn("API_ORIGIN is not set: this preview has no API backend");
}

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Design R3 3.4: the order is edited block by block on its own page.
  async redirects() {
    return [
      { source: "/serviceOrders/:id/edit", destination: "/ordenes/:id", permanent: true },
      // The first screens, replaced by the redesign: old links and bookmarks land on their successors.
      { source: "/serviceOrders", destination: "/ordenes", permanent: true },
      { source: "/serviceOrders/newServiceOrder", destination: "/ordenes/nueva", permanent: true },
      { source: "/serviceOrders/intake", destination: "/ordenes/nueva", permanent: true },
      { source: "/serviceOrders/:id", destination: "/ordenes/:id", permanent: true },
      { source: "/clients", destination: "/clientes", permanent: true },
      { source: "/clients/newClients", destination: "/clientes", permanent: true },
      { source: "/clients/:id", destination: "/clientes?cliente=:id", permanent: true },
      { source: "/devices", destination: "/clientes", permanent: true },
      { source: "/services", destination: "/tarifas", permanent: true },
      { source: "/services/:path*", destination: "/tarifas", permanent: true },
      // The old dashboard: the Panel took its place.
      { source: "/dashboard", destination: "/panel", permanent: true },
      // The old financial reports: money lives in Dinero, legal invoicing outside the ERP.
      { source: "/finanzas", destination: "/dinero", permanent: true },
      // The old inventory screens live on in /inventario: the card and the form open in its panel.
      { source: "/inventory", destination: "/inventario", permanent: true },
      { source: "/inventory/add-part", destination: "/inventario?repuesto=nuevo", permanent: true },
      { source: "/inventory/:id/edit", destination: "/inventario?repuesto=:id&editar=1", permanent: true },
      { source: "/inventory/:id", destination: "/inventario?repuesto=:id", permanent: true },
    ];
  },
  async rewrites() {
    if (!apiOrigin) return [];
    return [{ source: "/api/:path*", destination: `${apiOrigin.replace(/\/$/, "")}/api/:path*` }];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Defence in depth for the reset link (its token is already in the fragment).
      { source: "/restablecer-contrasena", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
};

export default nextConfig;
