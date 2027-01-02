import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, Repository } from 'typeorm';
import {
  CreateExpenseDto,
  CreateRecurringExpenseDto,
  UpdateExpenseDto,
  UpdateRecurringExpenseDto,
} from './dto/expense.dto';
import {
  Expense,
  ExpenseStatus,
  RecurringExpense,
} from './entities/expense.entity';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const thisMonth = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
const cents = (v: string | number | null | undefined) =>
  Math.round(Number(v ?? 0) * 100);
const euros = (c: number) => (c / 100).toFixed(2);
/** IRPF kept from a cost (cents): % of the amount before VAT. */
const withheldCents = (e: { amount: string; irpfPct: number }) =>
  Math.round((cents(e.amount) * (e.irpfPct ?? 0)) / 100);

/**
 * What a cost splits into, in cents: VAT, the IRPF kept for Hacienda (modelo
 * 115) and what is really paid to the supplier (base + VAT - withholding).
 */
export function expenseBreakdown(e: {
  amount: string;
  vatPct: number;
  irpfPct: number;
}) {
  const base = cents(e.amount);
  const vat = Math.round((base * e.vatPct) / 100);
  const withheld = withheldCents(e);
  return { base, vat, withheld, toSupplier: base + vat - withheld };
}

/** The months from `from` to `to`, both included. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** Spanish VAT on repairs; an estimate, the gestoría files the real return. */
const VAT = 21;
/** Modelo 130: 20 % of the quarter's profit, paid on account of IRPF. */
const IRPF_PCT = 20;

export interface FinanceMonth {
  month: string;
  /** With VAT: the workshop's own charges, minus refunds. */
  directIncome: string;
  /**
   * With VAT: what Kemova invoices the partner stores for the orders it
   * finished (price minus commission), leaving out the orders taken off an
   * invoice (Daniel, 2026-12-10).
   */
  partnerIncome: string;
  /**
   * What the partner stores keep as their commission on those orders.
   * Already left out of `partnerIncome`: it is shown, not subtracted again.
   */
  commissions: string;
  /** Without VAT. */
  income: string;
  /** Same figures with VAT (what was charged / paid), for display only. */
  incomeGross: string;
  partsGross: string;
  expensesGross: string;
  /** Without VAT: parts bought (purchase invoices). */
  parts: string;
  /** Without VAT: the month's costs, paid or not. */
  expenses: string;
  /** Without VAT, of `expenses`: the ones that come back each month. */
  fixedExpenses: string;
  /**
   * Entries minus exits of the till marked «Cuenta en Finanzas», taken as
   * they are (no VAT): other income or costs of the business.
   */
  cash: string;
  profit: string;
  /** VAT charged minus VAT paid on parts and costs: to set aside. */
  vat: string;
  /** 20 % of the profit (modelo 130), when there is profit. */
  irpf: string;
  /** Orders delivered (the workshop's and the partner stores'). */
  repairs: number;
  /**
   * Costs still unpaid: what is left to pay the supplier, VAT included and the
   * IRPF withholding taken off.
   */
  pending: string;
  /**
   * IRPF withheld on the month's costs (modelo 115): owed to Hacienda, not
   * to the supplier. Changes neither the profit nor the VAT.
   */
  withheld: string;
}

/**
 * Finanzas (Daniel, 2026-12-06): how the business is doing. An estimate for
 * the owner, never the books: those, and the tax returns, are the gestoría's.
 */
@Injectable()
export class FinanceService {
  constructor(
    @InjectRepository(Expense) private readonly expenses: Repository<Expense>,
    @InjectRepository(RecurringExpense)
    private readonly recurring: Repository<RecurringExpense>,
    private readonly db: DataSource,
  ) {}

  private static month(m: string | undefined, fallback: string): string {
    const v = m ?? fallback;
    if (!MONTH.test(v)) {
      throw new BadRequestException('El mes debe tener la forma AAAA-MM');
    }
    return v;
  }

  // ---- Recurring costs ----

  listRecurring() {
    return this.recurring.find({ order: { concept: 'ASC' } });
  }

  async createRecurring(dto: CreateRecurringExpenseDto) {
    const saved = await this.recurring.save(
      this.recurring.create({
        concept: dto.concept.trim(),
        category: dto.category,
        amount: dto.amount.toFixed(2),
        vatPct: dto.vatPct ?? 21,
        irpfPct: dto.irpfPct ?? 0,
        dayOfMonth: dto.dayOfMonth ?? 1,
        startMonth: dto.startMonth,
        endMonth: dto.endMonth ?? null,
      }),
    );
    await this.generate(thisMonth());
    return saved;
  }

  /** Changes apply to the months still to be created; past ones stay. */
  async updateRecurring(id: string, dto: UpdateRecurringExpenseDto) {
    const r = await this.recurring.findOneBy({ id });
    if (!r) throw new NotFoundException('Gasto fijo no encontrado');
    Object.assign(r, {
      ...dto,
      ...(dto.concept !== undefined ? { concept: dto.concept.trim() } : {}),
      ...(dto.amount !== undefined ? { amount: dto.amount.toFixed(2) } : {}),
    });
    if (r.endMonth && r.endMonth < r.startMonth) {
      throw new BadRequestException(
        'El último mes no puede ser anterior al primero',
      );
    }
    return this.recurring.save(r);
  }

  /** Stops it after this month; one that has not started yet is deleted. */
  async removeRecurring(id: string) {
    const r = await this.recurring.findOneBy({ id });
    if (!r) throw new NotFoundException('Gasto fijo no encontrado');
    // Kept, with this month as its last: past months still count as fixed.
    r.endMonth = thisMonth() < r.startMonth ? r.startMonth : thisMonth();
    if (r.startMonth > thisMonth()) {
      await this.recurring.delete({ id });
      return;
    }
    await this.recurring.save(r);
  }

  /**
   * Creates, as «pendiente», each recurring cost's months up to `upTo` that do
   * not exist yet. Run whenever expenses are read, so the PC being off on the
   * 1st never loses a month; the unique index keeps it from doubling one.
   */
  async generate(upTo: string): Promise<void> {
    const last = upTo < thisMonth() ? upTo : thisMonth();
    for (const r of await this.recurring.find()) {
      const end = r.endMonth && r.endMonth < last ? r.endMonth : last;
      if (end < r.startMonth) continue;
      const months = monthsBetween(r.startMonth, end);
      const have = new Set(
        (
          await this.expenses.find({
            where: { recurringId: r.id },
            select: { month: true },
          })
        ).map((e) => e.month),
      );
      const missing = months.filter((m) => !have.has(m));
      if (!missing.length) continue;
      await this.expenses
        .createQueryBuilder()
        .insert()
        .values(
          missing.map((m) => ({
            concept: r.concept,
            category: r.category,
            date: `${m}-${String(r.dayOfMonth).padStart(2, '0')}`,
            month: m,
            amount: r.amount,
            vatPct: r.vatPct,
            irpfPct: r.irpfPct,
            recurringId: r.id,
          })),
        )
        .orIgnore()
        .execute();
    }
  }

  // ---- Expenses ----

  async listExpenses(month: string | undefined) {
    const m = FinanceService.month(month, thisMonth());
    await this.generate(m);
    return this.expenses.find({
      where: { month: m },
      order: { date: 'ASC', concept: 'ASC' },
    });
  }

  createExpense(dto: CreateExpenseDto) {
    const status = (dto.status ?? ExpenseStatus.PENDING) as ExpenseStatus;
    return this.expenses.save(
      this.expenses.create({
        concept: dto.concept.trim(),
        category: dto.category,
        date: dto.date,
        month: dto.date.slice(0, 7),
        amount: dto.amount.toFixed(2),
        vatPct: dto.vatPct ?? 21,
        irpfPct: dto.irpfPct ?? 0,
        status,
        paidOn: status === ExpenseStatus.PAID ? (dto.paidOn ?? dto.date) : null,
        note: dto.note?.trim() || null,
      }),
    );
  }

  async updateExpense(id: string, dto: UpdateExpenseDto) {
    const e = await this.expenses.findOneBy({ id });
    if (!e) throw new NotFoundException('Gasto no encontrado');
    if (dto.concept !== undefined) e.concept = dto.concept.trim();
    if (dto.category !== undefined) e.category = dto.category;
    if (dto.amount !== undefined) e.amount = dto.amount.toFixed(2);
    if (dto.vatPct !== undefined) e.vatPct = dto.vatPct;
    if (dto.irpfPct !== undefined) e.irpfPct = dto.irpfPct;
    if (dto.note !== undefined) e.note = dto.note?.trim() || null;
    if (dto.date !== undefined) {
      // A month of a fixed cost stays in its month: that is how it is told
      // apart (and not created again).
      if (e.recurringId && dto.date.slice(0, 7) !== e.month) {
        throw new BadRequestException(
          'Es un mes de un gasto fijo: la fecha tiene que seguir dentro de ese mes',
        );
      }
      e.date = dto.date;
      e.month = dto.date.slice(0, 7);
    }
    if (dto.status !== undefined) {
      e.status = dto.status as ExpenseStatus;
      e.paidOn =
        e.status === ExpenseStatus.PAID
          ? (dto.paidOn ?? e.paidOn ?? e.date)
          : null;
    } else if (dto.paidOn !== undefined && e.status === ExpenseStatus.PAID) {
      e.paidOn = dto.paidOn;
    }
    return this.expenses.save(e);
  }

  /** A recurring month deleted by hand is not created again. */
  async removeExpense(id: string) {
    const e = await this.expenses.findOneBy({ id });
    if (!e) throw new NotFoundException('Gasto no encontrado');
    if (e.recurringId) {
      throw new BadRequestException(
        'Es un mes de un gasto fijo: márcalo como pagado o cambia su importe',
      );
    }
    await this.expenses.delete({ id });
  }

  // ---- Result ----

  /**
   * Daniel, 2026-12-29: the owner's overview of the B2B stores. Per store, in
   * the period: what the orders were charged, what Kemova invoiced (VAT
   * included), what the store kept, and how many orders the store sold below
   * the B2B price (its share is negative: the discount is the store's, never
   * Kemova's). Also the rates whose recommended price does not cover the B2B
   * price plus VAT, which would give the store a loss on a normal sale.
   * Owner only; the B2B prices never leave this report.
   */
  async b2b(from: string | undefined, to: string | undefined) {
    const last = FinanceService.month(to, thisMonth());
    const first = FinanceService.month(from, `${last.slice(0, 4)}-01`);
    if (first > last) {
      throw new BadRequestException('El primer mes va antes que el último');
    }
    const months = monthsBetween(first, last);
    if (months.length > 36) {
      throw new BadRequestException('Como mucho 36 meses de una vez');
    }
    const stores = await this.db.query<
      {
        storeId: string;
        store: string;
        orders: string;
        charged: string;
        kemova: string;
        below: string;
        fallback: string;
      }[]
    >(
      `SELECT s.id AS "storeId", s.name AS store, count(*)::text AS orders,
              sum(o."totalPrice")::text AS charged,
              sum(coalesce(o."kemovaAmount", 0))::text AS kemova,
              count(*) FILTER (WHERE o."totalPrice" < coalesce(o."kemovaAmount", 0))::text AS below,
              count(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM order_lines l
                 WHERE l."orderId" = o.id AND l.kind = 'service'
                   AND l."b2bUnitPrice" IS NULL))::text AS fallback
         FROM service_orders o
         JOIN stores s ON s.id = o."storeId" AND NOT s."isMain"
        WHERE o."deletedAt" IS NULL AND o."pricingModel" = 'b2b'
          AND o."finishedAt" IS NOT NULL AND o."totalPrice" > 0
          AND NOT o."internalUse"
          AND o."finishedAt" >= ($1::date)::timestamp AT TIME ZONE 'Europe/Madrid'
          AND o."finishedAt" < (($1::date) + make_interval(months => $2::int))::timestamp AT TIME ZONE 'Europe/Madrid'
        GROUP BY s.id, s.name
        ORDER BY s.name`,
      [`${first}-01`, months.length],
    );
    const rates = await this.db.query<
      {
        id: string;
        name: string;
        model: string | null;
        price: string;
        b2bGross: string;
      }[]
    >(
      `SELECT sv.id, sv.name, trim(concat_ws(' ', b.name, m.name)) AS model,
              sv.price::text AS price,
              round(sv."b2bPrice" * 1.21, 2)::text AS "b2bGross"
         FROM services sv
         LEFT JOIN model m ON m.id = sv."modelId"
         LEFT JOIN brand b ON b.id = m."brandId"
        WHERE sv.available AND sv."b2bPrice" IS NOT NULL
          AND sv.price < round(sv."b2bPrice" * 1.21, 2)
        ORDER BY (round(sv."b2bPrice" * 1.21, 2) - sv.price) DESC, sv.name
        LIMIT 50`,
    );
    const [coverage] = await this.db.query<
      { available: string; withB2b: string }[]
    >(
      `SELECT count(*)::text AS available,
              count(*) FILTER (WHERE "b2bPrice" IS NOT NULL)::text AS "withB2b"
         FROM services WHERE available`,
    );
    const rows = stores.map((r) => {
      const charged = cents(r.charged);
      const kemova = cents(r.kemova);
      return {
        storeId: r.storeId,
        store: r.store,
        orders: Number(r.orders),
        charged: euros(charged),
        kemova: euros(kemova),
        kemovaNet: euros(Math.round((kemova * 100) / (100 + VAT))),
        storeShare: euros(charged - kemova),
        below: Number(r.below),
        fallback: Number(r.fallback),
      };
    });
    return {
      from: first,
      to: last,
      stores: rows,
      underpriced: rates.map((r) => ({
        id: r.id,
        name: r.name,
        model: r.model || null,
        price: r.price,
        b2bGross: r.b2bGross,
        storeLoss: euros(cents(r.b2bGross) - cents(r.price)),
      })),
      coverage: {
        available: Number(coverage.available),
        withB2b: Number(coverage.withB2b),
      },
    };
  }

  /** Each month from `from` to `to` (default: this year so far), and the totals. */
  async summary(from: string | undefined, to: string | undefined) {
    const now = thisMonth();
    const last = FinanceService.month(to, now);
    const first = FinanceService.month(from, `${last.slice(0, 4)}-01`);
    if (first > last) {
      throw new BadRequestException('El primer mes va antes que el último');
    }
    const months = monthsBetween(first, last);
    if (months.length > 36) {
      throw new BadRequestException('Como mucho 36 meses de una vez');
    }
    await this.generate(last);
    const start = `${first}-01`;
    const range = [start, months.length] as const;
    const byMonth = async (sql: string) =>
      new Map(
        (
          await this.db.query<{ month: string; v: string; n?: string }[]>(sql, [
            ...range,
          ])
        ).map((r) => [r.month, r]),
      );
    // Periods in Madrid time: from the first day of `first` for N months.
    const madrid = (col: string) =>
      `to_char(${col} AT TIME ZONE 'Europe/Madrid', 'YYYY-MM')`;
    const window = (col: string) =>
      `${col} >= ($1::date)::timestamp AT TIME ZONE 'Europe/Madrid'
       AND ${col} < (($1::date) + make_interval(months => $2::int))::timestamp AT TIME ZONE 'Europe/Madrid'`;

    const direct = await byMonth(
      `SELECT ${madrid('p."createdAt"')} AS month,
              sum(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END)::text AS v
         FROM order_payments p JOIN stores s ON s.id = p."storeId" AND s."isMain"
        WHERE p.method <> 'credit' AND ${window('p."createdAt"')}
        GROUP BY 1`,
    );
    // Daniel, 2026-12-10: a partner store's order counts the month the
    // workshop finished it, for its price minus the store's commission, as on
    // the store's invoice; an order taken off the invoice does not count.
    const invoiced = `FROM service_orders o
         JOIN stores s ON s.id = o."storeId" AND NOT s."isMain"
        WHERE o."deletedAt" IS NULL AND o."totalPrice" > 0
          AND NOT o."internalUse"
          AND NOT EXISTS (
                SELECT 1 FROM invoice_exclusions e
                  JOIN invoice_reports r ON r.id = e."reportId"
                 WHERE e."orderId" = o.id AND r."storeId" = o."storeId"
                   AND r.month = ${madrid('o."finishedAt"')})
          AND ${window('o."finishedAt"')}`;
    const partner = await byMonth(
      `SELECT ${madrid('o."finishedAt"')} AS month,
              sum(o."totalPrice" - coalesce(o."commissionAmount", 0))::text AS v
         ${invoiced}
        GROUP BY 1`,
    );
    // Daniel, 2026-12-12: the correction lines of the invoices count in the
    // month of the invoice they go on.
    const corrections = await byMonth(
      `SELECT r.month AS month, sum(a.amount)::text AS v
         FROM invoice_adjustments a JOIN invoice_reports r ON r.id = a."reportId"
        WHERE r.month >= to_char($1::date, 'YYYY-MM')
          AND r.month < to_char(($1::date) + make_interval(months => $2::int), 'YYYY-MM')
        GROUP BY 1`,
    );
    const commission = await byMonth(
      `SELECT ${madrid('o."finishedAt"')} AS month,
              sum(coalesce(o."commissionAmount", 0))::text AS v
         ${invoiced}
        GROUP BY 1`,
    );
    // Daniel, 2026-12-06: how much each partner store kept in the period.
    const byStore = await this.db.query<
      { storeId: string; store: string; amount: string; orders: string }[]
    >(
      `SELECT s.id AS "storeId", s.name AS store,
              sum(coalesce(o."commissionAmount", 0))::text AS amount,
              count(*)::text AS orders
         ${invoiced}
        GROUP BY s.id, s.name
        ORDER BY sum(coalesce(o."commissionAmount", 0)) DESC, s.name`,
      [...range],
    );
    const repairs = await byMonth(
      `SELECT ${madrid('o."deliveredAt"')} AS month, count(*)::text AS v
         FROM service_orders o
        WHERE o."deletedAt" IS NULL AND o.status = 'entregado'
          AND NOT o."internalUse" AND o."warrantyOfId" IS NULL AND ${window('o."deliveredAt"')}
        GROUP BY 1`,
    );
    const parts = await byMonth(
      `SELECT to_char(coalesce(i."invoiceDate", (i."createdAt" AT TIME ZONE 'Europe/Madrid')::date), 'YYYY-MM') AS month,
              sum(l.quantity * l."unitCost")::text AS v
         FROM purchase_invoice_lines l JOIN purchase_invoices i ON i.id = l."invoiceId"
        WHERE coalesce(i."invoiceDate", (i."createdAt" AT TIME ZONE 'Europe/Madrid')::date)
              >= $1::date
          AND coalesce(i."invoiceDate", (i."createdAt" AT TIME ZONE 'Europe/Madrid')::date)
              < $1::date + make_interval(months => $2::int)
        GROUP BY 1`,
    );
    // Carriage and other costs of the same invoices that are not parts.
    const shipping = await byMonth(
      `SELECT to_char(coalesce(i."invoiceDate", (i."createdAt" AT TIME ZONE 'Europe/Madrid')::date), 'YYYY-MM') AS month,
              sum(i.shipping)::text AS v
         FROM purchase_invoices i
        WHERE coalesce(i."invoiceDate", (i."createdAt" AT TIME ZONE 'Europe/Madrid')::date)
              >= $1::date
          AND coalesce(i."invoiceDate", (i."createdAt" AT TIME ZONE 'Europe/Madrid')::date)
              < $1::date + make_interval(months => $2::int)
        GROUP BY 1`,
    );
    // VAT paid on those purchases, at each invoice's own % (0 for a supplier abroad).
    const partsVat = await byMonth(
      `SELECT to_char(coalesce(i."invoiceDate", (i."createdAt" AT TIME ZONE 'Europe/Madrid')::date), 'YYYY-MM') AS month,
              sum((coalesce((SELECT sum(l.quantity * l."unitCost")
                               FROM purchase_invoice_lines l WHERE l."invoiceId" = i.id), 0)
                   + i.shipping) * i."vatPct" / 100)::text AS v
         FROM purchase_invoices i
        WHERE coalesce(i."invoiceDate", (i."createdAt" AT TIME ZONE 'Europe/Madrid')::date)
              >= $1::date
          AND coalesce(i."invoiceDate", (i."createdAt" AT TIME ZONE 'Europe/Madrid')::date)
              < $1::date + make_interval(months => $2::int)
        GROUP BY 1`,
    );
    const marked = await byMonth(
      `SELECT ${madrid('m."createdAt"')} AS month,
              sum(CASE WHEN m.kind = 'out' THEN -m.amount ELSE m.amount END)::text AS v
         FROM cash_movements m JOIN stores s ON s.id = m."storeId" AND s."isMain"
        WHERE m."inFinance" AND ${window('m."createdAt"')}
        GROUP BY 1`,
    );
    const costs = await this.expenses.find({
      where: { month: Between(first, last) },
    });

    const rows: FinanceMonth[] = months.map((month) => {
      const d = cents(direct.get(month)?.v);
      const p = cents(partner.get(month)?.v) + cents(corrections.get(month)?.v);
      const gross = d + p;
      const income = Math.round((gross * 100) / (100 + VAT));
      const partsNet =
        cents(parts.get(month)?.v) + cents(shipping.get(month)?.v);
      const mine = costs.filter((e) => e.month === month);
      const net = mine.reduce((n, e) => n + cents(e.amount), 0);
      const fixed = mine
        .filter((e) => e.recurringId)
        .reduce((n, e) => n + cents(e.amount), 0);
      const costVat = mine.reduce(
        (n, e) => n + Math.round((cents(e.amount) * e.vatPct) / 100),
        0,
      );
      const cash = cents(marked.get(month)?.v);
      const profit = income - partsNet - net + cash;
      const vat =
        gross - income - Math.round(cents(partsVat.get(month)?.v)) - costVat;
      return {
        month,
        directIncome: euros(d),
        partnerIncome: euros(p),
        commissions: euros(cents(commission.get(month)?.v)),
        income: euros(income),
        incomeGross: euros(gross),
        partsGross: euros(partsNet + cents(partsVat.get(month)?.v)),
        expensesGross: euros(net + costVat),
        parts: euros(partsNet),
        expenses: euros(net),
        fixedExpenses: euros(fixed),
        cash: euros(cash),
        profit: euros(profit),
        vat: euros(vat),
        irpf: euros(Math.max(0, Math.round((profit * IRPF_PCT) / 100))),
        repairs: Number(repairs.get(month)?.v ?? 0),
        pending: euros(
          mine
            .filter((e) => e.status === ExpenseStatus.PENDING)
            .reduce((n, e) => n + expenseBreakdown(e).toSupplier, 0),
        ),
        withheld: euros(mine.reduce((n, e) => n + withheldCents(e), 0)),
      };
    });

    const sum = (k: keyof FinanceMonth) =>
      rows.reduce((n, r) => n + cents(r[k] as string), 0);
    const income = sum('income');
    const partsTotal = sum('parts');
    const profit = sum('profit');
    const count = rows.reduce((n, r) => n + r.repairs, 0);
    // What a repair leaves after its parts, and how many cover a month's fixed costs.
    const perRepair = count ? (income - partsTotal) / count : null;
    const fixedPerMonth = sum('fixedExpenses') / months.length;
    return {
      from: first,
      to: last,
      months: rows,
      totals: {
        income: euros(income),
        incomeGross: euros(sum('incomeGross')),
        partsGross: euros(sum('partsGross')),
        expensesGross: euros(sum('expensesGross')),
        parts: euros(partsTotal),
        expenses: euros(sum('expenses')),
        cash: euros(sum('cash')),
        commissions: euros(sum('commissions')),
        profit: euros(profit),
        vat: euros(sum('vat')),
        // IRPF goes on the period's profit, not month by month.
        irpf: euros(Math.max(0, Math.round((profit * IRPF_PCT) / 100))),
        repairs: count,
        commissionsByStore: byStore.map((r) => ({
          storeId: r.storeId,
          store: r.store,
          amount: euros(cents(r.amount)),
          orders: Number(r.orders),
        })),
        pending: euros(sum('pending')),
        withheld: euros(sum('withheld')),
        marginPerRepair:
          perRepair === null ? null : euros(Math.round(perRepair)),
        breakEvenRepairs:
          perRepair && perRepair > 0
            ? Math.ceil(fixedPerMonth / perRepair)
            : null,
      },
    };
  }
}
