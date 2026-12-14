import type { Service } from './entities/service.entity';
import { STORE_SERVICE_FIELDS, viewFor } from './service-view';

describe('viewFor', () => {
  const rate = {
    id: '1',
    name: 'Pantalla',
    price: '99.00',
    partCost: '40.00',
    partRef: 'X',
    labourMinutes: 30,
    inventoryId: 'abc',
    brandNew: 'a column nobody listed',
  } as unknown as Service;

  it('gives a store only the listed commercial fields', () => {
    const view = viewFor(rate, false) as Record<string, unknown>;
    expect(Object.keys(view).sort()).toEqual([...STORE_SERVICE_FIELDS].sort());
    expect(view.price).toBe('99.00');
    expect(view).not.toHaveProperty('partCost');
    expect(view).not.toHaveProperty('brandNew');
  });

  it('gives the owner the whole rate, also in a list', () => {
    expect(viewFor(rate, true)).toBe(rate);
    const rows = viewFor([rate], false) as Record<string, unknown>[];
    expect(rows[0]).not.toHaveProperty('labourMinutes');
  });
});
