import type { Service } from './entities/service.entity';

/**
 * What a partner store may read of a rate: a closed list of commercial
 * fields. A column added to `Service` later stays private until it is
 * listed here (fase 1.5, 2026-12-14).
 */
export const STORE_SERVICE_FIELDS = [
  'id',
  'name',
  'description',
  'price',
  'estimatedTime',
  'category',
  'available',
  'modelId',
  'quality',
  'qualityNote',
  'estimatedPrice',
  'createdAt',
  'updatedAt',
] as const satisfies readonly (keyof Service)[];

export type StoreServiceView = Pick<
  Service,
  (typeof STORE_SERVICE_FIELDS)[number]
>;

export function storeServiceView(service: Service): StoreServiceView {
  const view: Partial<StoreServiceView> = {};
  for (const field of STORE_SERVICE_FIELDS) {
    (view as Record<string, unknown>)[field] = service[field];
  }
  return view as StoreServiceView;
}

/** The owner gets the whole rate; anyone else only the commercial fields. */
export function viewFor<T extends Service | Service[]>(
  rows: T,
  owner: boolean,
): T | StoreServiceView | StoreServiceView[] {
  if (owner) return rows;
  return Array.isArray(rows)
    ? rows.map(storeServiceView)
    : storeServiceView(rows as Service);
}
