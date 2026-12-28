import {
  ClipboardList,
  Coins,
  DatabaseBackup,
  FileText,
  Library,
  LayoutDashboard,
  MapPin,
  MessageSquareText,
  Package,
  PackageSearch,
  PiggyBank,
  Receipt,
  Store,
  Tags,
  Trash2,
  Truck,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/components/auth/AuthProvider";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export interface NavSections {
  main: NavItem[];
  /** Settings, shown apart and last: they are rarely touched. */
  settings: NavItem[];
}

const PANEL: NavItem = { label: "Panel", href: "/panel", icon: LayoutDashboard };
const ORDERS: NavItem = { label: "Órdenes", href: "/ordenes", icon: ClipboardList };
// The code a customer gives at the counter, straight to the repair (Daniel, 2026-12-06).
const LOCATE: NavItem = { label: "Localizar reparación", href: "/localizar", icon: MapPin };
const QUOTES: NavItem = { label: "Presupuestos", href: "/presupuestos", icon: FileText };
const RATES: NavItem = { label: "Tarifas", href: "/tarifas", icon: Tags };
const CLIENTS: NavItem = { label: "Clientes", href: "/clientes", icon: Users };
const MONEY: NavItem = { label: "Dinero", href: "/dinero", icon: Coins };
// What Kemova invoices the partner stores, reviewed before Odoo (Daniel, 2026-12-06).
// Costs and profit of the business, owner only (Daniel, 2026-12-06).
const FINANCE: NavItem = { label: "Finanzas", href: "/finanzas", icon: PiggyBank };
const BILLING: NavItem = { label: "Facturación", href: "/facturacion", icon: Receipt };
const INVENTORY: NavItem = { label: "Inventario", href: "/inventario", icon: Package };
const TEMPLATES: NavItem = { label: "Plantillas", href: "/plantillas", icon: MessageSquareText };
const USERS: NavItem = { label: "Usuarios", href: "/usuarios", icon: UserCog };
const SHIPMENTS: NavItem = { label: "Envíos", href: "/envios", icon: Truck };
// Design R3 3.6: daily use, so it opens on the orders bought from the suppliers.
const SUPPLIERS: NavItem = { label: "Proveedores", href: "/proveedores/pedidos", icon: PackageSearch };
const CATALOG: NavItem = { label: "Catálogo", href: "/catalogo", icon: Library };
const TRASH: NavItem = { label: "Papelera", href: "/papelera", icon: Trash2 };
const STORE: NavItem = { label: "Tienda", href: "/tienda", icon: Store };
const BACKUP: NavItem = { label: "Copia de seguridad", href: "/copia-seguridad", icon: DatabaseBackup };
// A store downloads only its own orders and clients there (Daniel, 2026-12-03).
const EXPORT: NavItem = { label: "Exportar datos", href: "/copia-seguridad", icon: DatabaseBackup };

/**
 * The menu approved for each role. Stock belongs to the partners only; a store's
 * settings are its own notice texts (design 2.5) and its data in Excel.
 * «Envíos» only when there are
 * partner stores (see usePartnerStores).
 */
export function navFor(role: Role, shipments = false): NavSections {
  const ship = shipments ? [SHIPMENTS] : [];
  if (role === "SUPER_ADMIN") {
    // «Localizar reparación» is the stores' counter tool; the owner finds an
    // order from Órdenes (Daniel, 2026-12-10). The page itself stays open.
    return {
      main: [PANEL, ORDERS, ...ship, QUOTES, RATES, CLIENTS, INVENTORY, SUPPLIERS, MONEY, BILLING, FINANCE],
      settings: [CATALOG, TEMPLATES, USERS, STORE, TRASH, BACKUP],
    };
  }
  // Envíos and Dinero are for the partners only (Daniel, 2026-12-03); a store reads its own invoices (2026-12-28).
  return { main: [PANEL, ORDERS, LOCATE, QUOTES, RATES, CLIENTS, BILLING], settings: [TEMPLATES, EXPORT] };
}

/**
 * Older screens a section still owns: an order opens on /serviceOrders/... until
 * its new screen exists.
 */
const ALSO_UNDER: Record<string, string[]> = {
  "/ordenes": ["/serviceOrders"],
  "/clientes": ["/clients"],
  "/inventario": ["/inventory"],
  // «Servicios» became the «Lista» view of Tarifas (Daniel, 2026-12-01).
  "/tarifas": ["/servicios", "/services"],
  // The suppliers' directory is the other tab of the same section.
  "/proveedores/pedidos": ["/proveedores"],
};

const isUnder = (href: string, pathname: string): boolean =>
  pathname === href || pathname.startsWith(`${href}/`);

/** Whether a menu entry is the section the user is in. */
export const isActive = (href: string, pathname: string): boolean =>
  [href, ...(ALSO_UNDER[href] ?? [])].some((h) => isUnder(h, pathname));
