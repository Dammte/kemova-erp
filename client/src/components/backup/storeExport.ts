import { DOC_LABEL } from "@/components/clients/clients";
import { FAULT_LABEL, PAYMENT_LABEL } from "@/components/orders/orderListModel";
import { WORKSHOP_LABEL, formatDateTime } from "@/components/orders/orderDetail";
import { STATUS_LABEL, type OrderStatus } from "@/components/ui";

/** POST /api/backup/store-export: a store's own orders and clients. */
export interface StoreExport {
  storeName: string;
  exportedAt: string;
  orders: {
    code: string;
    createdAt: string;
    status: string;
    workshopStatus: string | null;
    clientName: string;
    clientPhone: string | null;
    clientDni: string | null;
    deviceType: string | null;
    deviceBrand: string | null;
    deviceModel: string | null;
    deviceImei: string | null;
    reportedFaults: string[];
    faultNotes: string | null;
    workDone: string | null;
    totalPrice: string | null;
    amountPaid: string | null;
    balance: string | null;
    paymentStatus: string | null;
    finishedAt: string | null;
    deliveredAt: string | null;
  }[];
  clients: {
    firstName: string;
    lastName: string | null;
    dniType: string;
    dni: string | null;
    phoneNumber: string | null;
    email: string | null;
    address: string | null;
    postalCode: string | null;
    city: string | null;
    observations: string | null;
    createdAt: string;
  }[];
}

type Cell = string | number | null;

const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|]/g, "").trim();
const when = (iso: string | null): Cell => (iso ? formatDateTime(iso) : null);
/** Amounts as numbers, so the sheet can add them up. */
const money = (v: string | null): Cell => (v === null ? null : Math.round(Number(v) * 100) / 100);

/** «Kemova_Medina de Pomar_2026-12-03.xlsx», with the date in Madrid. */
export function storeFileName(data: StoreExport): string {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date(data.exportedAt));
  return `Kemova_${fileSafe(data.storeName) || "tienda"}_${day}.xlsx`;
}

/** The «Órdenes» sheet: as the screens name things, not as the database does. */
export function orderSheet(orders: StoreExport["orders"]): Cell[][] {
  return [
    ["Código", "Fecha", "Estado", "En el taller", "Cliente", "Teléfono", "DNI", "Tipo", "Marca", "Modelo", "IMEI", "Avería", "Notas de la avería", "Trabajo hecho", "Total (€)", "Pagado (€)", "Pendiente (€)", "Pago", "Finalizada", "Entregada"],
    ...orders.map((o) => [
      o.code,
      when(o.createdAt),
      STATUS_LABEL[o.status as OrderStatus] ?? o.status,
      o.workshopStatus ? (WORKSHOP_LABEL[o.workshopStatus as keyof typeof WORKSHOP_LABEL] ?? o.workshopStatus) : null,
      o.clientName,
      o.clientPhone,
      o.clientDni,
      o.deviceType,
      o.deviceBrand,
      o.deviceModel,
      o.deviceImei,
      o.reportedFaults.map((f) => FAULT_LABEL[f] ?? f).join(", ") || null,
      o.faultNotes,
      o.workDone,
      money(o.totalPrice),
      money(o.amountPaid),
      money(o.balance),
      o.paymentStatus ? (PAYMENT_LABEL[o.paymentStatus as keyof typeof PAYMENT_LABEL] ?? o.paymentStatus) : null,
      when(o.finishedAt),
      when(o.deliveredAt),
    ]),
  ];
}

/** The «Clientes» sheet. */
export function clientSheet(clients: StoreExport["clients"]): Cell[][] {
  return [
    ["Nombre", "Apellidos", "Documento", "Número", "Teléfono", "Email", "Dirección", "Código postal", "Ciudad", "Observaciones", "Alta"],
    ...clients.map((c) => [
      c.firstName,
      c.lastName,
      c.dni ? (DOC_LABEL[c.dniType] ?? c.dniType) : null,
      c.dni,
      c.phoneNumber,
      c.email,
      c.address,
      c.postalCode,
      c.city,
      c.observations,
      when(c.createdAt),
    ]),
  ];
}

/** Column widths, in characters. */
export const ORDER_COLS = [12, 17, 18, 24, 13, 12, 10, 12, 20, 17, 24, 30, 30, 10, 10, 12, 12, 17, 17];
export const CLIENT_COLS = [18, 22, 11, 12, 13, 26, 30, 9, 16, 30, 17];
