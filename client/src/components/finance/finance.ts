export type ExpenseCategory =
  | "rent"
  | "social_security"
  | "advisor"
  | "supplies"
  | "tools"
  | "marketing"
  | "other";

export const CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  rent: "Alquiler y local",
  social_security: "Cuota de autónomos",
  advisor: "Gestoría",
  supplies: "Suministros y seguros",
  tools: "Herramientas y equipos",
  marketing: "Publicidad",
  other: "Otros",
};
export const CATEGORIES = Object.keys(CATEGORY_LABEL) as ExpenseCategory[];

/** GET /api/finance/expenses?month=. Amounts before VAT. */
export interface Expense {
  id: string;
  concept: string;
  category: ExpenseCategory;
  date: string;
  month: string;
  amount: string;
  vatPct: number;
  /** IRPF withholding % on the amount before VAT (modelo 115); 0 or absent = none. */
  irpfPct?: number;
  status: "pending" | "paid";
  paidOn: string | null;
  recurringId: string | null;
  note: string | null;
}

/** GET /api/finance/recurring. */
export interface RecurringExpense {
  id: string;
  concept: string;
  category: ExpenseCategory;
  amount: string;
  vatPct: number;
  irpfPct?: number;
  dayOfMonth: number;
  startMonth: string;
  endMonth: string | null;
}

export interface FinanceMonth {
  month: string;
  directIncome: string;
  partnerIncome: string;
  income: string;
  /** With VAT, same figures as income / parts / expenses (display only). */
  incomeGross?: string;
  partsGross?: string;
  expensesGross?: string;
  parts: string;
  expenses: string;
  fixedExpenses: string;
  /** Entries minus exits marked «Cuenta en Finanzas» in Dinero, as they are. */
  cash: string;
  profit: string;
  vat: string;
  irpf: string;
  repairs: number;
  pending: string;
  /** IRPF withheld on the costs (modelo 115): owed to Hacienda. */
  withheld?: string;
  /** With VAT: what the partner stores kept; already out of the income. */
  commissions?: string;
}

/** What one partner store kept in the period (Daniel, 2026-12-06). */
export interface StoreCommission {
  storeId: string;
  store: string;
  amount: string;
  orders: number;
}

/** GET /api/finance/summary. */
export interface FinanceSummary {
  from: string;
  to: string;
  months: FinanceMonth[];
  totals: {
    income: string;
    incomeGross?: string;
    partsGross?: string;
    expensesGross?: string;
    parts: string;
    expenses: string;
    cash: string;
    profit: string;
    vat: string;
    irpf: string;
    repairs: number;
    pending: string;
    withheld?: string;
    commissions?: string;
    commissionsByStore?: StoreCommission[];
    marginPerRepair: string | null;
    breakEvenRepairs: number | null;
  };
}

/** With VAT: what a cost before VAT really takes out of the account. */
export const withVat = (e: Pick<Expense, "amount" | "vatPct">) =>
  Math.round(Number(e.amount) * (100 + e.vatPct)) / 100;

/** IRPF kept from a cost and paid to Hacienda (modelo 115). */
export const withheld = (e: Pick<Expense, "amount" | "irpfPct">) =>
  Math.round(Number(e.amount) * (e.irpfPct ?? 0)) / 100;

/** What is paid to the supplier: base + VAT - withholding. */
export const toSupplier = (e: Pick<Expense, "amount" | "vatPct" | "irpfPct">) =>
  Math.round((withVat(e) - withheld(e)) * 100) / 100;

const SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sept",
  "oct",
  "nov",
  "dic",
];
/** «2026-11» → «nov 2026». */
export const shortMonth = (m: string) =>
  `${SHORT[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/**
 * A run of months without activity, as one dimmed row:
 * «ene–ago 2026 · sin actividad», «dic 2025–feb 2026 · …», «mar 2026 · …».
 */
export function quietMonths(months: readonly { month: string }[]): string {
  const first = months[0].month;
  const last = months[months.length - 1].month;
  const [fy, ly] = [first.slice(0, 4), last.slice(0, 4)];
  const span =
    first === last
      ? shortMonth(first)
      : fy === ly
        ? `${SHORT[Number(first.slice(5, 7)) - 1]}–${shortMonth(last)}`
        : `${shortMonth(first)}–${shortMonth(last)}`;
  return `${span} · sin actividad`;
}

/** «Necesitas 12 reparaciones al mes para cubrir los gastos fijos». */
export function breakEvenText(t: FinanceSummary["totals"]): string {
  if (t.breakEvenRepairs === null)
    return "Aún no hay reparaciones con las que calcularlo.";
  if (t.breakEvenRepairs === 0) return "No hay gastos fijos que cubrir.";
  const n = t.breakEvenRepairs;
  return `Con lo que deja de media cada reparación (${t.marginPerRepair?.replace(".", ",")} € tras las piezas), cubres los gastos fijos con ${n} ${n === 1 ? "reparación" : "reparaciones"} al mes.`;
}

/** GET /api/finance/b2b: the overview of the B2B stores (owner only). */
export interface B2bOverview {
  from: string;
  to: string;
  stores: {
    storeId: string;
    store: string;
    orders: number;
    /** What the stores charged their customers, with VAT. */
    charged: string;
    /** What Kemova invoiced them, with VAT. */
    kemova: string;
    kemovaNet: string;
    /** What the stores kept: negative if they sold below the B2B price. */
    storeShare: string;
    /** Orders sold below the B2B price. */
    below: number;
    /** Orders with a line that has no B2B price (the fallback commission applied). */
    fallback: number;
  }[];
  /** Rates whose recommended price does not cover the B2B price plus VAT. */
  underpriced: {
    id: string;
    name: string;
    model: string | null;
    price: string;
    b2bGross: string;
    storeLoss: string;
  }[];
  coverage: { available: number; withB2b: number };
}
