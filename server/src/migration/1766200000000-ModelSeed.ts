import { MigrationInterface, QueryRunner } from 'typeorm';
import { COMMERCIAL_MODELS } from './data/commercial-models';

/** Brand or model name as the catalogue compares them: no case, no spaces. */
const KEY = (col: string) => `lower(regexp_replace(${col}, '\\s+', '', 'g'))`;

/**
 * Loads the commercial models of the last years into the catalogue, so the
 * intake suggests them as they are written (Daniel, 2026-12-02). It only adds
 * what is missing: a brand or model already there, however spelled, is kept.
 */
export class ModelSeed1766200000000 implements MigrationInterface {
  name = 'ModelSeed1766200000000';

  public async up(q: QueryRunner): Promise<void> {
    for (const { brand, phones, tablets = [] } of COMMERCIAL_MODELS) {
      const [found] = (await q.query(
        `SELECT id FROM brand WHERE ${KEY('name')} = ${KEY('$1')}
          ORDER BY "createdAt" LIMIT 1`,
        [brand],
      )) as { id: string }[];
      const [made] = found
        ? [found]
        : ((await q.query(`INSERT INTO brand (name) VALUES ($1) RETURNING id`, [
            brand,
          ])) as { id: string }[]);
      const brandId = made.id;
      const names = [...phones, ...tablets];
      const types = [
        ...phones.map(() => 'movil'),
        ...tablets.map(() => 'tablet'),
      ];
      await q.query(
        `INSERT INTO model ("brandId", name, "deviceType")
         SELECT $1, x.name, x.type
           FROM unnest($2::varchar[], $3::varchar[]) AS x(name, type)
          WHERE NOT EXISTS (
            SELECT 1 FROM model m
             WHERE m."brandId" = $1 AND ${KEY('m.name')} = ${KEY('x.name')})`,
        [brandId, names, types],
      );
    }
  }

  /** Data only: the models may be in use by now, so nothing is removed. */
  public async down(): Promise<void> {}
}
