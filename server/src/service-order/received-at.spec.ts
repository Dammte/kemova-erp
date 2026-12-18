import { receivedAtProblem, workDatesProblem } from './received-at';

describe('order entry date', () => {
  const now = new Date('2026-12-04T10:00:00Z');
  const day = 86_400_000;

  it('goes back in time to type in older orders', () => {
    expect(receivedAtProblem(new Date('2026-11-28T09:30:00Z'), now)).toBeNull();
    expect(receivedAtProblem(new Date(now.getTime() + 30_000), now)).toBeNull();
  });

  it('never into the future, nor more than two years back', () => {
    expect(receivedAtProblem(new Date('2026-12-05T10:00:00Z'), now)).toMatch(
      /futura/,
    );
    expect(receivedAtProblem(new Date(now.getTime() - 731 * day), now)).toMatch(
      /dos años/,
    );
    expect(receivedAtProblem(new Date('nope'), now)).toMatch(/no es válida/);
  });

  it('never after the order was finished or delivered', () => {
    const finished = new Date('2026-12-01T12:00:00Z');
    expect(
      receivedAtProblem(new Date('2026-12-02T09:00:00Z'), now, finished),
    ).toMatch(/posterior/);
    expect(
      receivedAtProblem(new Date('2026-11-30T09:00:00Z'), now, finished),
    ).toBeNull();
    expect(
      receivedAtProblem(
        new Date('2026-12-03T09:00:00Z'),
        now,
        null,
        new Date('2026-12-02T09:00:00Z'),
      ),
    ).toMatch(/posterior/);
  });
});

describe('order finish and delivery dates', () => {
  const now = new Date('2026-12-18T10:00:00Z');
  const order = {
    createdAt: new Date('2026-12-10T09:00:00Z'),
    finishedAt: new Date('2026-12-15T09:00:00Z'),
    deliveredAt: new Date('2026-12-16T09:00:00Z'),
  };

  it('accepts a date between the entry and now, the delivery after the finish', () => {
    expect(
      workDatesProblem(
        { finishedAt: new Date('2026-12-12T09:00:00Z') },
        order,
        now,
      ),
    ).toBeNull();
    expect(
      workDatesProblem(
        { deliveredAt: new Date('2026-12-17T09:00:00Z') },
        order,
        now,
      ),
    ).toBeNull();
  });

  it('refuses the future, before the entry, and a delivery before the finish', () => {
    expect(
      workDatesProblem(
        { finishedAt: new Date('2026-12-19T09:00:00Z') },
        order,
        now,
      ),
    ).toMatch(/futura/);
    expect(
      workDatesProblem(
        { finishedAt: new Date('2026-12-01T09:00:00Z') },
        order,
        now,
      ),
    ).toMatch(/anterior a la entrada/);
    expect(
      workDatesProblem(
        { deliveredAt: new Date('2026-12-14T09:00:00Z') },
        order,
        now,
      ),
    ).toMatch(/anterior a cuando se terminó/);
    // Moving the finish past the delivery is refused too.
    expect(
      workDatesProblem(
        { finishedAt: new Date('2026-12-17T09:00:00Z') },
        order,
        now,
      ),
    ).toMatch(/anterior a cuando se terminó/);
  });
});
