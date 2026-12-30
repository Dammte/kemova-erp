import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import {
  Service,
  SERVICE_PRIVATE_COLUMNS,
  type MarketEvidence,
} from './entities/service.entity';
import type { ModelScreenType } from '../models/entities/model.entity';
import {
  LEGACY_SCREEN_QUALITIES,
  qualityAllowed,
  SCREEN_QUALITIES_MESSAGE,
} from './screen-qualities';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { foldSql, likeTerms } from '../common/text-search';
import { PricingSettings } from './entities/pricing-settings.entity';
import { PricingSettingsDto } from './dto/pricing-settings.dto';
import {
  b2bOf,
  breakdownOf,
  marginOf,
  partCost,
  storeB2bView,
  type RateB2b,
  type RateBreakdown,
  type StoreRateB2b,
} from './pricing';
import { DEFAULT_SERVICES } from './default-services';
import { estimatesFor } from './estimated-rates';
import {
  MAX_IMPORT_ROWS,
  keyOf,
  parseRates,
  planImport,
  ratesCsv,
  repairName,
  type ExistingRate,
  type LineProblem,
  type PlannedChange,
} from './rate-import';
import { Brand } from '../brands/entities/brand.entity';
import { Model } from '../models/entities/model.entity';

/** What «Importar tarifas» did, or would do. */
export interface ImportResult {
  applied: boolean;
  rows: number;
  newBrands: number;
  newModels: number;
  created: number;
  updated: number;
  unchanged: number;
  hidden: number;
  kept: number;
  /** The first lines that change a price or add a rate. */
  changes: PlannedChange[];
  problems: LineProblem[];
}

/** Lines of the preview the screen shows at most. */
const CHANGES_SHOWN = 200;

/** GET /services/pricing: the rule, as numbers. */
export interface PricingRuleView {
  labourPerHour: number;
  partMarkupPct: number;
  minMarginPct: number;
  /** The month's fixed costs per repair, before VAT. */
  fixedCostPerRepair: number;
}

/** One row of the price list, as the counter screen shows it. */
export interface RateRow {
  id: string;
  name: string;
  category: string | null;
  price: string;
  /** A hypothetical price nobody has set yet («Orientativo»). */
  estimated: boolean;
  estimatedTime: string | null;
  quality: Service['quality'];
  qualityNote: string | null;
  model: {
    id: string;
    name: string;
    brand: string | null;
    screenType: ModelScreenType;
  } | null;
  /** Only for SUPER_ADMIN; null when hidden or when no part is linked. */
  stock: { units: number; low: boolean } | null;
  /**
   * Only for SUPER_ADMIN: what is left once VAT and the part's cost are paid;
   * null when hidden or the part has no cost.
   */
  margin: { amount: number; pct: number; low: boolean } | null;
  /** Only for SUPER_ADMIN: how the price breaks down; null when hidden. */
  breakdown: RateBreakdown | null;
  /**
   * Only for SUPER_ADMIN: the B2B price and what it leaves each side; null
   * when hidden or when the rate has no B2B price yet. A store on the B2B
   * model gets the same without Kemova's margin.
   */
  b2b: RateB2b | StoreRateB2b | null;
}

/** One service of the catalog (design 3.5). */
export interface CatalogRow {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  price: string;
  /** A hypothetical price nobody has set yet («Orientativo»). */
  estimated: boolean;
  estimatedTime: string | null;
  available: boolean;
  quality: Service['quality'];
  qualityNote: string | null;
  /** Bench minutes behind the suggested price. */
  labourMinutes: number | null;
  model: {
    id: string;
    name: string;
    brand: string | null;
    screenType: ModelScreenType;
  } | null;
  /** Only for SUPER_ADMIN, like the inventory (decision 5). */
  part: { id: string; sku: string; name: string } | null;
}

/** Rows the search returns at most. */
const RATES_SHOWN = 50;
/** Rows the matrix loads at most: the whole price list of a repair shop. */
const RATES_ALL = 20000;

const MARKET_NUMBERS = ['marketMin', 'marketMax', 'marketMedian'] as const;

/** The DTO's market prices (numbers) as the decimal columns store them (strings). */
function withMarket<T extends Partial<CreateServiceDto>>(
  dto: T,
): Omit<T, (typeof MARKET_NUMBERS)[number]> &
  Partial<Record<(typeof MARKET_NUMBERS)[number], string | null>> {
  const { marketMin, marketMax, marketMedian, ...rest } = dto;
  const out: Record<string, string | null> = {};
  for (const [key, v] of Object.entries({
    marketMin,
    marketMax,
    marketMedian,
  })) {
    if (v !== undefined) out[key] = v === null ? null : v.toFixed(2);
  }
  return { ...rest, ...out };
}

@Injectable()
export class ServicesService implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(Service)
    private servicesRepository: Repository<Service>,
    @InjectRepository(PricingSettings)
    private readonly pricingRepository: Repository<PricingSettings>,
  ) {}

  /** The rule behind the suggested prices; its defaults if the row is missing. */
  async pricing(): Promise<PricingRuleView> {
    const row =
      (await this.pricingRepository.findOne({ where: { id: 1 } })) ??
      this.pricingRepository.create({ id: 1 });
    return {
      labourPerHour: Number(row.labourPerHour ?? 30),
      partMarkupPct: row.partMarkupPct ?? 30,
      minMarginPct: row.minMarginPct ?? 25,
      fixedCostPerRepair: Number(row.fixedCostPerRepair ?? 0),
    };
  }

  async setPricing(dto: PricingSettingsDto): Promise<PricingRuleView> {
    await this.pricingRepository.upsert(
      {
        id: 1,
        labourPerHour: dto.labourPerHour.toFixed(2),
        partMarkupPct: dto.partMarkupPct,
        minMarginPct: dto.minMarginPct,
        ...(dto.fixedCostPerRepair !== undefined && {
          fixedCostPerRepair: dto.fixedCostPerRepair.toFixed(2),
        }),
      },
      ['id'],
    );
    return this.pricing();
  }

  async create(createServiceDto: CreateServiceDto): Promise<Service> {
    if (
      createServiceDto.available !== false &&
      !qualityAllowed(
        createServiceDto.category ?? createServiceDto.name,
        createServiceDto.quality ?? null,
      )
    ) {
      throw new BadRequestException(SCREEN_QUALITIES_MESSAGE);
    }
    try {
      const { partCost, b2bPrice, ...rest } = withMarket(createServiceDto);
      const newService = this.servicesRepository.create({
        ...rest,
        ...(b2bPrice !== undefined && {
          b2bPrice: b2bPrice === null ? null : b2bPrice.toFixed(2),
        }),
        ...(partCost !== undefined && {
          partCost: partCost === null ? null : partCost.toFixed(2),
        }),
      });
      return await this.servicesRepository.save(newService);
    } catch (error) {
      throw new BadRequestException(
        'No se pudo crear el servicio. Por favor, verifica los datos.',
      );
    }
  }

  /** The usual repairs that have no general service yet (one without a model). */
  private async missingDefaults() {
    const rows: { category: string }[] = await this.servicesRepository
      .createQueryBuilder('s')
      .select('lower(s.category)', 'category')
      .where('s."modelId" IS NULL AND s.category IS NOT NULL')
      .getRawMany();
    const have = new Set(rows.map((r) => r.category));
    return DEFAULT_SERVICES.filter((d) => !have.has(d.category.toLowerCase()));
  }

  async defaultsStatus(): Promise<{ missing: number; total: number }> {
    return {
      missing: (await this.missingDefaults()).length,
      total: DEFAULT_SERVICES.length,
    };
  }

  /**
   * «Añadir servicios básicos»: the usual repairs that are missing, without a
   * price and not available, so none reaches a quote until the owner prices it.
   */
  async addDefaults(): Promise<{ created: number }> {
    const missing = await this.missingDefaults();
    if (missing.length) {
      await this.servicesRepository.save(
        missing.map((d) =>
          this.servicesRepository.create({
            name: d.name,
            category: d.category,
            description: d.description,
            labourMinutes: d.labourMinutes,
            estimatedTime: d.estimatedTime,
            price: 0,
            available: false,
            modelId: null,
          }),
        ),
      );
    }
    return { created: missing.length };
  }

  /** The models of the catalogue and the repairs they have a rate for. */
  private async missingEstimates() {
    const models: {
      id: string;
      name: string;
      deviceType: string | null;
      brand: string;
    }[] = await this.servicesRepository.manager.query(
      `SELECT m.id, m.name, m."deviceType", b.name AS brand
         FROM model m JOIN brand b ON b.id = m."brandId"
        WHERE m.active`,
    );
    const rated: { modelId: string; category: string }[] =
      await this.servicesRepository.manager.query(
        `SELECT DISTINCT "modelId", lower(category) AS category
           FROM services WHERE "modelId" IS NOT NULL AND category IS NOT NULL`,
      );
    const have = new Set(rated.map((r) => `${r.modelId}|${r.category}`));
    return models.flatMap((m) =>
      estimatesFor(m)
        .filter((e) => !have.has(`${m.id}|${e.repair.category.toLowerCase()}`))
        .map((e) => ({ modelId: m.id, ...e })),
    );
  }

  async estimatesStatus(): Promise<{ missing: number }> {
    return { missing: (await this.missingEstimates()).length };
  }

  /**
   * «Añadir tarifas orientativas»: a starting price for the usual repairs of
   * every active model, by its range, marked «Orientativo». Never touches a
   * rate that already exists for that model and repair.
   */
  async addEstimates(): Promise<{ created: number }> {
    const missing = await this.missingEstimates();
    const rows = missing.map(({ modelId, repair, price }) =>
      this.servicesRepository.create({
        name: repair.name,
        category: repair.category,
        description: repair.description,
        labourMinutes: repair.labourMinutes,
        estimatedTime: repair.estimatedTime,
        quality: repair.quality,
        price,
        available: true,
        estimatedPrice: true,
        modelId,
      }),
    );
    await this.servicesRepository.save(rows, { chunk: 500 });
    return { created: rows.length };
  }

  /**
   * «Exportar tarifas»: every rate with a model, as the import reads it, the
   * ones turned off too (column «disponible»), so loading it back keeps them off.
   */
  async exportRates(): Promise<string> {
    const rows: {
      brand: string;
      model: string;
      deviceType: string | null;
      category: string | null;
      name: string;
      quality: string | null;
      price: string;
      labourMinutes: number | null;
      estimatedTime: string | null;
      description: string | null;
      estimatedPrice: boolean;
      partRef: string | null;
      partCost: string | null;
      available: boolean;
      marketMin: string | null;
      marketMax: string | null;
      marketMedian: string | null;
      marketEvidence: MarketEvidence | null;
      marketCheckedAt: string | null;
      b2bPrice: string | null;
      b2bVisible: boolean;
      qualityNote: string | null;
    }[] = await this.servicesRepository.manager.query(
      `SELECT b.name AS brand, m.name AS model, m."deviceType", s.category, s.name,
              s.quality, s.price, s."labourMinutes", s."estimatedTime", s.description,
              s."estimatedPrice", s."partRef", s."partCost", s.available,
              s."marketMin", s."marketMax", s."marketMedian", s."marketEvidence",
              to_char(s."marketCheckedAt", 'YYYY-MM-DD') AS "marketCheckedAt",
              s."b2bPrice", s."b2bVisible", s."qualityNote"
         FROM services s
         JOIN model m ON m.id = s."modelId"
         LEFT JOIN brand b ON b.id = m."brandId"
        ORDER BY b.name, m.name, s.category, s.quality NULLS FIRST`,
    );
    return ratesCsv(
      rows.map((r) => ({
        ...r,
        brand: r.brand ?? '',
        category: r.category ?? r.name,
        price: Number(r.price),
        description: r.description || null,
        estimated: r.estimatedPrice,
        partCost: r.partCost === null ? null : Number(r.partCost),
        b2bPrice: r.b2bPrice === null ? null : Number(r.b2bPrice),
        market: {
          min: r.marketMin === null ? null : Number(r.marketMin),
          max: r.marketMax === null ? null : Number(r.marketMax),
          median: r.marketMedian === null ? null : Number(r.marketMedian),
          evidence: r.marketEvidence,
          checkedAt: r.marketCheckedAt,
        },
      })),
    );
  }

  /**
   * «Importar tarifas»: reads the file and says what it would change; with
   * apply, does it in one transaction, and only if no line has a problem.
   */
  async importRates(text: string, apply: boolean): Promise<ImportResult> {
    const { lines, problems } = parseRates(text);
    if (lines.length + problems.length > MAX_IMPORT_ROWS) {
      throw new BadRequestException(
        `El archivo tiene más de ${MAX_IMPORT_ROWS} filas`,
      );
    }
    const m = this.servicesRepository.manager;
    const brands: { id: string; name: string }[] = await m.query(
      `SELECT id, name FROM brand`,
    );
    const models: { id: string; brandId: string | null; name: string }[] =
      await m.query(`SELECT id, "brandId", name FROM model`);
    const existing: ExistingRate[] = (
      (await m.query(
        `SELECT id, "modelId", coalesce(category, name) AS category, quality, price,
                "labourMinutes", "estimatedTime", description, "estimatedPrice", available,
                "partRef", "partCost", "partCostManual", "marketMin", "marketMax", "marketMedian",
                "marketEvidence", to_char("marketCheckedAt", 'YYYY-MM-DD') AS "marketCheckedAt",
                "b2bPrice", "b2bVisible", "qualityNote"
           FROM services WHERE "modelId" IS NOT NULL`,
      )) as (Omit<ExistingRate, 'partCost' | 'market' | 'b2bPrice'> & {
        price: string;
        partCost: string | null;
        b2bPrice: string | null;
        marketMin: string | null;
        marketMax: string | null;
        marketMedian: string | null;
        marketEvidence: MarketEvidence | null;
        marketCheckedAt: string | null;
      })[]
    ).map(
      ({
        marketMin,
        marketMax,
        marketMedian,
        marketEvidence,
        marketCheckedAt,
        ...r
      }) => ({
        ...r,
        price: Number(r.price),
        partCost: r.partCost === null ? null : Number(r.partCost),
        b2bPrice: r.b2bPrice === null ? null : Number(r.b2bPrice),
        market: {
          min: marketMin === null ? null : Number(marketMin),
          max: marketMax === null ? null : Number(marketMax),
          median: marketMedian === null ? null : Number(marketMedian),
          evidence: marketEvidence,
          checkedAt: marketCheckedAt,
        },
      }),
    );
    const plan = planImport(lines, brands, models, existing);
    plan.problems.unshift(...problems);
    plan.problems.sort((a, b) => a.line - b.line);
    const result: ImportResult = {
      applied: false,
      rows: lines.length,
      newBrands: plan.newBrands.length,
      newModels: plan.newModels.length,
      created: plan.create.length,
      updated: plan.update.length,
      unchanged: plan.unchanged,
      hidden: plan.hide.length,
      kept: plan.kept,
      changes: plan.changes.slice(0, CHANGES_SHOWN),
      problems: plan.problems.slice(0, CHANGES_SHOWN),
    };
    if (!apply) return result;
    if (plan.problems.length) {
      throw new BadRequestException(
        'Corrige las filas con problemas antes de importar',
      );
    }
    if (!lines.length)
      throw new BadRequestException('El archivo no tiene tarifas');

    await this.servicesRepository.manager.transaction(async (tx) => {
      const brandOf = new Map(brands.map((b) => [keyOf(b.name), b.id]));
      for (const name of plan.newBrands) {
        const saved = await tx
          .getRepository(Brand)
          .save(tx.getRepository(Brand).create({ name }));
        brandOf.set(keyOf(name), saved.id);
      }
      const modelOf = new Map(
        models.map((x) => [`${x.brandId}|${keyOf(x.name)}`, x.id]),
      );
      for (const nm of plan.newModels) {
        const brandId = brandOf.get(keyOf(nm.brand))!;
        const saved = await tx.getRepository(Model).save(
          tx.getRepository(Model).create({
            brandId,
            name: nm.name,
            deviceType: nm.deviceType,
          }),
        );
        modelOf.set(`${brandId}|${keyOf(nm.name)}`, saved.id);
      }
      const modelIdOf = (brand: string, model: string) =>
        modelOf.get(`${brandOf.get(keyOf(brand))}|${keyOf(model)}`)!;

      const repo = tx.getRepository(Service);
      await repo.save(
        plan.create.map((l) =>
          repo.create({
            name: repairName(l.category),
            category: l.category,
            description: l.note ?? '',
            quality: l.quality,
            price: l.price,
            labourMinutes: l.labourMinutes,
            estimatedTime: l.estimatedTime ?? undefined,
            available: l.available ?? true,
            estimatedPrice: l.estimated,
            partRef: l.partRef,
            partCost: l.partCost === null ? null : l.partCost.toFixed(2),
            b2bPrice: l.b2bPrice === null ? null : l.b2bPrice.toFixed(2),
            b2bVisible: l.b2bVisible ?? true,
            qualityNote: l.qualityNote || null,
            modelId: modelIdOf(l.brand, l.model),
          }),
        ),
        { chunk: 500 },
      );
      const manual = new Set(
        existing.filter((r) => r.partCostManual).map((r) => r.id),
      );
      for (const { id, line: l } of plan.update) {
        // A part cost the owner typed by hand is not overwritten.
        const keepCost = manual.has(id);
        await repo.update(id, {
          category: l.category,
          quality: l.quality,
          price: l.price,
          ...(l.available !== null && { available: l.available }),
          estimatedPrice: l.estimated,
          ...(l.labourMinutes !== null && { labourMinutes: l.labourMinutes }),
          ...(l.estimatedTime !== null && { estimatedTime: l.estimatedTime }),
          ...(l.note !== null && { description: l.note }),
          ...(!keepCost && l.partRef !== null && { partRef: l.partRef }),
          ...(!keepCost &&
            l.partCost !== null && { partCost: l.partCost.toFixed(2) }),
          ...(l.b2bPrice !== null && { b2bPrice: l.b2bPrice.toFixed(2) }),
          ...(l.b2bVisible !== null && { b2bVisible: l.b2bVisible }),
          ...(l.qualityNote !== null && { qualityNote: l.qualityNote || null }),
          ...(l.market !== null && {
            marketMin: l.market.min?.toFixed(2) ?? null,
            marketMax: l.market.max?.toFixed(2) ?? null,
            marketMedian: l.market.median?.toFixed(2) ?? null,
            marketEvidence: l.market.evidence,
            marketCheckedAt: l.market.checkedAt,
          }),
        });
      }
      if (plan.hide.length) {
        await repo
          .createQueryBuilder()
          .update()
          .set({ available: false })
          .whereInIds(plan.hide)
          .execute();
      }
    });
    return { ...result, applied: true };
  }

  /**
   * Rates as plain rows. The cost columns (SERVICE_PRIVATE_COLUMNS) only come
   * back when `withPrivate` is true, which only the owner's paths pass.
   */
  private query(withPrivate: boolean): SelectQueryBuilder<Service> {
    const qb = this.servicesRepository.createQueryBuilder('s');
    if (withPrivate) {
      qb.addSelect(SERVICE_PRIVATE_COLUMNS.map((c) => `s.${c}`));
    }
    return qb;
  }

  async findAll(withPrivate = false): Promise<Service[]> {
    return this.query(withPrivate).orderBy('s.createdAt', 'DESC').getMany();
  }

  async findOne(id: string, withPrivate = false): Promise<Service> {
    const service = await this.query(withPrivate)
      .where('s.id = :id', { id })
      .getOne();

    if (!service) {
      throw new NotFoundException(`Servicio con ID ${id} no encontrado`);
    }

    return service;
  }

  async searchRates(
    query: string,
    withStock: boolean,
    b2bStore = false,
  ): Promise<RateRow[]> {
    const words = query
      .split(/\s+/)
      .map((w) => likeTerms(w, 1)?.term)
      .filter((w): w is string => Boolean(w))
      .slice(0, 6);
    if (words.length === 0) return [];
    const haystack = foldSql(
      `concat_ws(' ', s.name, s.category, m.name, b.name)`,
    );
    return this.rates(
      withStock,
      RATES_SHOWN,
      (qb) =>
        words.forEach((w, n) =>
          qb.andWhere(`${haystack} LIKE :w${n}`, { [`w${n}`]: w }),
        ),
      b2bStore,
    );
  }

  /** Design R3: the whole price list for the model × repair matrix. */
  allRates(withStock: boolean, b2bStore = false): Promise<RateRow[]> {
    return this.rates(withStock, RATES_ALL, undefined, b2bStore);
  }

  /**
   * Whether the store is paid on the B2B model: only then does it get to
   * read the B2B price of the rates (Daniel, 2026-12-29).
   */
  async storeIsB2b(storeId: string | null | undefined): Promise<boolean> {
    if (!storeId) return false;
    const rows = await this.servicesRepository.manager.query<
      { pricingModel: string }[]
    >(`SELECT "pricingModel" FROM stores WHERE id = $1`, [storeId]);
    return rows[0]?.pricingModel === 'b2b';
  }

  /** The available rates, by brand, model, repair and quality. */
  private async rates(
    withStock: boolean,
    limit: number,
    filter?: (qb: SelectQueryBuilder<Service>) => void,
    b2bStore = false,
  ): Promise<RateRow[]> {
    // Costs, references and the stock link are the owner's: a partner store
    // never even reads them from the database (decision 5, fase 1.5).
    const qb = this.query(withStock)
      .leftJoinAndSelect('s.model', 'm')
      .leftJoinAndSelect('m.brand', 'b')
      .where('s.available = true');
    // The B2B price is private: only the owner and a B2B store read it.
    if (b2bStore && !withStock) qb.addSelect('s.b2bPrice');
    // A B2B store only sees the rates the owner enabled for it.
    if (b2bStore) qb.andWhere('s.b2bVisible = true');
    if (withStock) {
      qb.leftJoinAndSelect('s.inventory', 'i', 'i.deletedAt IS NULL');
    }
    filter?.(qb);
    const rows = await qb
      .orderBy('b.name', 'ASC', 'NULLS LAST')
      .addOrderBy('m.name', 'ASC', 'NULLS LAST')
      .addOrderBy('s.category', 'ASC', 'NULLS LAST')
      .addOrderBy('s.quality', 'ASC', 'NULLS FIRST')
      .addOrderBy('s.name', 'ASC')
      .limit(limit)
      .getMany();
    const rule = withStock ? await this.pricing() : null;

    return rows.map((s) => {
      const part = withStock ? s.inventory : null;
      const stockCost = part ? partCost(part) : null;
      // The linked stock part first; else the part the rate was priced with.
      // A cost typed by hand wins over the stock part's (Daniel, 2026-12-28).
      const own =
        withStock && s.partCost !== null
          ? {
              cost: Number(s.partCost),
              ref: s.partRef,
              from: 'tarifa' as const,
            }
          : null;
      const priced =
        s.partCostManual && own
          ? own
          : stockCost !== null
            ? {
                cost: stockCost,
                ref: part?.supplierRef ?? null,
                from: 'inventario' as const,
              }
            : own;
      const cost = priced?.cost ?? null;
      const units = part ? (part.stock ?? 0) : 0;
      return {
        id: s.id,
        name: s.name,
        category: s.category ?? null,
        price: String(s.price),
        estimated: s.estimatedPrice,
        estimatedTime: s.estimatedTime ?? null,
        quality: s.quality,
        qualityNote: s.qualityNote,
        model: s.model
          ? {
              id: s.model.id,
              name: s.model.name,
              brand: s.model.brand?.name ?? null,
              screenType: s.model.screenType,
            }
          : null,
        stock: part
          ? {
              units,
              low: part.minimalStock != null && units <= part.minimalStock,
            }
          : null,
        margin:
          rule && cost !== null ? marginOf(Number(s.price), cost, rule) : null,
        breakdown: rule
          ? breakdownOf(Number(s.price), priced, s.labourMinutes, rule)
          : null,
        b2b:
          (withStock || b2bStore) &&
          s.b2bPrice !== null &&
          s.b2bPrice !== undefined
            ? withStock
              ? b2bOf(Number(s.b2bPrice), Number(s.price), cost)
              : storeB2bView(b2bOf(Number(s.b2bPrice), Number(s.price), null))
            : null,
      };
    });
  }

  /**
   * Design 3.5: the whole catalog, withdrawn services included, with the
   * model and the linked part, by category and name. It is short (a few
   * hundred rows at most), so the screen filters it without new requests.
   */
  async catalog(withPart: boolean): Promise<CatalogRow[]> {
    const qb = this.query(withPart)
      .leftJoinAndSelect('s.model', 'm')
      .leftJoinAndSelect('m.brand', 'b');
    if (withPart) {
      qb.leftJoinAndSelect('s.inventory', 'i', 'i.deletedAt IS NULL');
    }
    const rows = await qb
      .orderBy('s.category', 'ASC', 'NULLS LAST')
      .addOrderBy('s.name', 'ASC')
      .addOrderBy('b.name', 'ASC', 'NULLS LAST')
      .addOrderBy('m.name', 'ASC', 'NULLS LAST')
      .addOrderBy('s.quality', 'ASC', 'NULLS FIRST')
      .getMany();
    return rows.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description?.trim() || null,
      category: s.category ?? null,
      price: String(s.price),
      estimated: s.estimatedPrice,
      estimatedTime: s.estimatedTime ?? null,
      available: s.available,
      quality: s.quality,
      qualityNote: s.qualityNote,
      // Bench time is the owner's, like the part.
      labourMinutes: withPart ? (s.labourMinutes ?? null) : null,
      model: s.model
        ? {
            id: s.model.id,
            name: s.model.name,
            brand: s.model.brand?.name ?? null,
            screenType: s.model.screenType,
          }
        : null,
      part:
        withPart && s.inventory
          ? { id: s.inventory.id, sku: s.inventory.sku, name: s.inventory.name }
          : null,
    }));
  }

  async findByName(name: string, withPrivate = false): Promise<Service[]> {
    return this.query(withPrivate)
      .where('s.name ILIKE :name', { name: `%${name}%` })
      .orderBy('s.createdAt', 'DESC')
      .getMany();
  }

  async update(
    id: string,
    updateServiceDto: UpdateServiceDto,
  ): Promise<Service> {
    const service = await this.findOne(id, true);

    // A screen may not be given an old quality, nor an old one be offered again.
    const quality =
      updateServiceDto.quality !== undefined
        ? updateServiceDto.quality
        : service.quality;
    const available = updateServiceDto.available ?? service.available;
    const changes =
      quality !== service.quality ||
      (available && !service.available) ||
      updateServiceDto.category !== undefined;
    if (
      available &&
      changes &&
      !qualityAllowed(
        updateServiceDto.category ?? service.category ?? service.name,
        quality,
      )
    ) {
      throw new BadRequestException(SCREEN_QUALITIES_MESSAGE);
    }

    try {
      // Setting the price of an estimated rate makes it a real one.
      if (
        updateServiceDto.price !== undefined &&
        Number(updateServiceDto.price) !== Number(service.price)
      ) {
        service.estimatedPrice = false;
      }
      const { partRef, partCost, b2bPrice, ...rest } =
        withMarket(updateServiceDto);
      Object.assign(service, rest);
      if (b2bPrice !== undefined) {
        service.b2bPrice = b2bPrice === null ? null : b2bPrice.toFixed(2);
      }
      if (partRef !== undefined) service.partRef = partRef?.trim() || null;
      if (partCost !== undefined) {
        service.partCost = partCost === null ? null : partCost.toFixed(2);
        // Without a cost there is nothing to prefer over the stock part.
        if (partCost === null) service.partCostManual = false;
      }
      return await this.servicesRepository.save(service);
    } catch (error) {
      throw new BadRequestException(
        'No se pudo actualizar el servicio. Por favor, verifica los datos.',
      );
    }
  }

  /**
   * Deletes a rate that was never used (Daniel, 2026-12-06). One that an
   * order or a quote already used is only withdrawn («Disponible» off), so
   * those keep their link to it.
   */
  async remove(id: string): Promise<{ message: string }> {
    const service = await this.findOne(id);
    const [{ used }] = await this.servicesRepository.query<{ used: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM service_order_services WHERE "serviceId" = $1)
           OR EXISTS (SELECT 1 FROM order_lines WHERE "serviceId" = $1)
           OR EXISTS (SELECT 1 FROM quote_lines WHERE "serviceId" = $1) AS used`,
      [id],
    );
    if (used) {
      throw new ConflictException(
        'Esta tarifa ya se ha usado en órdenes o presupuestos: desactívala en lugar de eliminarla',
      );
    }

    await this.servicesRepository.remove(service);
    return { message: `Servicio con ID ${id} eliminado correctamente` };
  }

  /** Turns many rates on or off at once; says how many changed. */
  async setAvailability(
    ids: string[],
    available: boolean,
  ): Promise<{ updated: number }> {
    const res = await this.servicesRepository
      .createQueryBuilder()
      .update()
      .set({ available })
      .whereInIds([...new Set(ids)])
      .andWhere('available <> :available', { available })
      // An old screen quality is not offered again (screen-qualities.ts).
      .andWhere(
        available
          ? `NOT (lower(coalesce(category, name)) = 'pantalla' AND quality IN (:...legacy))`
          : '1 = 1',
        { legacy: LEGACY_SCREEN_QUALITIES },
      )
      .execute();
    return { updated: res.affected ?? 0 };
  }

  async findByCategory(
    category: string,
    withPrivate = false,
  ): Promise<Service[]> {
    return this.query(withPrivate)
      .where('s.category = :category', { category })
      .orderBy('s.name', 'ASC')
      .getMany();
  }

  async findAvailable(withPrivate = false): Promise<Service[]> {
    return this.query(withPrivate)
      .where('s.available = true')
      .orderBy('s.name', 'ASC')
      .getMany();
  }

  async onApplicationBootstrap(): Promise<void> {
    const exists = await this.servicesRepository.findOne({
      where: { name: 'Revisión' },
    });
    if (!exists) {
      await this.servicesRepository.save(
        this.servicesRepository.create({
          name: 'Revisión',
          description: 'Diagnóstico y revisión general del dispositivo',
          price: 20,
          estimatedTime: '1-2 días',
          category: 'Diagnóstico',
          available: true,
        }),
      );
    }
  }
}
