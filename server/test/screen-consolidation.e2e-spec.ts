import { TestContext, createTestApp } from './utils/harness';
import { planScreens } from '../src/services/screen-consolidation';
import {
  applyScreenActions,
  loadScreenModels,
  undoScreenActions,
} from '../src/services/screen-consolidation.db';

describe('Screens in two qualities (consolidation, undoable)', () => {
  let t: TestContext;

  beforeAll(async () => {
    t = await createTestApp();
    const [{ id: brand }] = await t.db.query(
      `INSERT INTO brand (name) VALUES ('Apple') RETURNING id`,
    );
    const model = async (name: string, deviceType: string) =>
      (
        await t.db.query(
          `INSERT INTO model (name, "brandId", "deviceType") VALUES ($1, $2, $3) RETURNING id`,
          [name, brand, deviceType],
        )
      )[0].id as string;
    const rate = (
      modelId: string,
      quality: string | null,
      category = 'Pantalla',
    ) =>
      t.db.query(
        `INSERT INTO services (name, category, description, price, "modelId", quality, available)
         VALUES ('x', $3, '', 99, $1, $2, true)`,
        [modelId, quality, category],
      );
    const iphone11 = await model('iPhone 11', 'movil');
    await rate(iphone11, 'compatible');
    await rate(iphone11, 'remanufacturada');
    const iphone15 = await model('iPhone 15', 'movil');
    await rate(iphone15, 'compatible');
    await rate(iphone15, 'oled_flexible');
    await rate(iphone15, 'service_pack');
    await rate(iphone15, 'compatible', 'Batería');
  });
  afterAll(() => t.close());

  const snapshot = async () =>
    t.db.query(
      `SELECT m.name, s.category, s.quality, s.available, m."screenType"
         FROM services s JOIN model m ON m.id = s."modelId"
        ORDER BY m.name, s.category, s.quality`,
    );

  it('relabels and hides the old screens, leaves other repairs alone, and undoes it exactly', async () => {
    const before = await snapshot();
    const plan = planScreens(await loadScreenModels(t.db));
    const undo = await t.db.transaction((m: any) =>
      applyScreenActions(m, plan.actions),
    );
    const after = (await snapshot()) as {
      name: string;
      category: string;
      quality: string;
      available: boolean;
      screenType: string;
    }[];
    const offered = after
      .filter((r) => r.category === 'Pantalla' && r.available)
      .map((r) => [r.name, r.quality, r.screenType]);
    expect(offered).toEqual([
      ['iPhone 11', 'oled', 'lcd'],
      ['iPhone 11', 'original', 'lcd'],
      ['iPhone 15', 'oled', 'oled'],
      ['iPhone 15', 'original', 'oled'],
    ]);
    // Nothing is deleted: the old compatible one is still there, turned off.
    expect(
      after.some(
        (r) =>
          r.name === 'iPhone 15' &&
          r.category === 'Pantalla' &&
          r.quality === 'compatible' &&
          !r.available,
      ),
    ).toBe(true);
    // The battery keeps its «compatible» quality, offered.
    expect(after.find((r) => r.category === 'Batería')).toMatchObject({
      quality: 'compatible',
      available: true,
    });
    // A second run has nothing left to do.
    expect(planScreens(await loadScreenModels(t.db)).actions).toEqual([]);

    await t.db.transaction((m: any) => undoScreenActions(m, undo));
    expect(await snapshot()).toEqual(before);
  });
});
