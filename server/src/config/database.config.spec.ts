import { buildDatabaseOptions } from './database.config';

describe('buildDatabaseOptions', () => {
  it('opens every session in UTC, whatever the server default', () => {
    // A PostgreSQL installed on a Spanish Windows starts in Europe/Madrid.
    expect(buildDatabaseOptions()).toMatchObject({
      extra: { options: '-c TimeZone=UTC' },
    });
  });
});
