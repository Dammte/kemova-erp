import {
  parseDate,
  parseEuros,
  parseQuality,
  parseRates,
  planImport,
  ratesCsv,
  splitLine,
  type ExistingRate,
} from './rate-import';

const HEADER =
  'marca;modelo;tipo;reparacion;calidad;precio;minutos;tiempo;nota';

describe('rate import', () => {
  it('reads Spanish money, qualities by key or by name, and quoted cells', () => {
    expect(parseEuros('149')).toBe(149);
    expect(parseEuros('1.149,50 €')).toBe(1149.5);
    expect(parseEuros('89.9')).toBe(89.9);
    expect(parseEuros('ochenta')).toBeNull();
    expect(parseQuality('OLED flexible')).toBe('oled_flexible');
    expect(parseQuality('service_pack')).toBe('service_pack');
    expect(parseQuality('Original Service Pack')).toBe('service_pack');
    expect(parseQuality('')).toBeNull();
    expect(parseQuality('china')).toBeUndefined();
    expect(splitLine('a;"b;c";"d ""e"""')).toEqual(['a', 'b;c', 'd "e"']);
  });

  it('says which lines cannot be loaded and why', () => {
    const { lines, problems } = parseRates(
      [
        `\uFEFF${HEADER}`,
        'Apple;iPhone 13;movil;Cámara;Compatible;89;45;1 h;Incell PT2024',
        'Apple;iPhone 13;movil;Cámara;china;89;;;',
        'Apple;;movil;Batería;;59;;;',
        'Apple;iPhone 13;movil;Batería;;0;;;',
        'Apple;iPad 9;reloj;Cámara;;99;;;',
        '',
      ].join('\r\n'),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      line: 2,
      category: 'Cámara',
      quality: 'compatible',
      price: 89,
      labourMinutes: 45,
      note: 'Incell PT2024',
    });
    expect(problems.map((p) => p.line)).toEqual([3, 4, 5, 6]);
    expect(parseRates('modelo;precio\nx;1').problems[0].message).toMatch(
      /Faltan columnas: marca, reparacion/,
    );
  });

  const rate = (over: Partial<ExistingRate>): ExistingRate => ({
    id: 'r',
    modelId: 'm13',
    category: 'Cámara',
    quality: 'compatible',
    price: 99,
    labourMinutes: 45,
    estimatedTime: null,
    description: null,
    estimatedPrice: true,
    available: true,
    ...over,
  });

  it('updates, creates and hides estimated rates, but never touches hand-set ones the file does not name', () => {
    const { lines } = parseRates(
      [
        HEADER,
        'Apple;iPhone 13;movil;Cámara;Compatible;89;;;',
        'Apple;iPhone 13;movil;Cámara;OLED flexible;139;;;',
        'Apple;iPhone 13;movil;Batería;Compatible;59;;;',
        'Apple;iPhone 13;movil;Batería;Original;99;;;',
        'Apple;iPhone 17e;movil;Cámara;Compatible;149;;;',
        'Nothing;Phone (2a);movil;Cámara;;119;;;',
        'Apple;iPhone 13;movil;Cámara;compatible;90;;;',
      ].join('\n'),
    );
    const plan = planImport(
      lines,
      [{ id: 'b1', name: 'Apple' }],
      [{ id: 'm13', brandId: 'b1', name: 'iPhone 13' }],
      [
        rate({ id: 'screen' }),
        rate({
          id: 'screen-hand',
          quality: 'original',
          estimatedPrice: false,
          price: 229,
        }),
        rate({ id: 'battery', category: 'Batería', quality: null, price: 69 }),
        rate({ id: 'camera', category: 'Cámara trasera', quality: null }),
      ],
    );
    expect(plan.newBrands).toEqual(['Nothing']);
    expect(plan.newModels.map((m) => m.name)).toEqual([
      'iPhone 17e',
      'Phone (2a)',
    ]);
    // The estimated battery without quality becomes the compatible one.
    expect(plan.update.map((u) => [u.id, u.line.price])).toEqual([
      ['screen', 89],
      ['battery', 59],
    ]);
    expect(plan.create.map((l) => l.line)).toEqual([3, 5, 6, 7]);
    // The hand-set original screen is kept; the camera is not in the file.
    expect(plan.kept).toBe(1);
    expect(plan.hide).toEqual([]);
    expect(plan.problems).toEqual([
      { line: 8, message: expect.stringMatching(/^Repetida/) },
    ]);
    expect(plan.changes[0]).toMatchObject({ line: 2, from: 99, to: 89 });
  });

  it('hides the estimated rates of a repair the file prices with other qualities', () => {
    const { lines } = parseRates(
      [HEADER, 'Apple;iPhone 13;movil;Cámara;OLED flexible;139;;;'].join('\n'),
    );
    const plan = planImport(
      lines,
      [{ id: 'b1', name: 'Apple' }],
      [{ id: 'm13', brandId: 'b1', name: 'iPhone 13' }],
      [rate({ id: 'screen' })],
    );
    expect(plan.create).toHaveLength(1);
    expect(plan.hide).toEqual(['screen']);
  });

  it('accepts only Oled (or LCD) and Original for screens, and old ones only when turned off', () => {
    const head = `${HEADER};orientativo;ref_pieza;coste_pieza;disponible`;
    const { lines, problems } = parseRates(
      [
        head,
        'Apple;iPhone 11;movil;Pantalla;LCD;89;;;;;;;',
        'Apple;iPhone 11;movil;Pantalla;Original;139;;;;;;;',
        'Apple;iPhone 11;movil;Pantalla;Compatible;79;;;;;;;',
        'Apple;iPhone 11;movil;Pantalla;Service Pack;149;;;;;;;sí',
        'Apple;iPhone 11;movil;Pantalla;Compatible;79;;;;;;;no',
        'Apple;iPhone 11;movil;Batería;Compatible;59;;;;;;;',
      ].join('\n'),
    );
    expect(lines.map((l) => [l.line, l.quality])).toEqual([
      [2, 'oled'],
      [3, 'original'],
      [6, 'compatible'],
      [7, 'compatible'],
    ]);
    expect(problems.map((p) => p.line)).toEqual([4, 5]);
    expect(problems[0].message).toMatch(/solo hay dos calidades/);
  });

  it('reads the public market prices of a rate, and says what is wrong in them', () => {
    const head = `${HEADER};mercado_min;mercado_max;mercado_mediana;mercado_fiabilidad;mercado_fecha`;
    const { lines, problems } = parseRates(
      [
        head,
        'Apple;iPhone 13;movil;Batería;;59;;;;49;65;51,50;Orientativa;15/12/2026',
        'Apple;iPhone 13;movil;Pantalla;;99;;;;;;;;',
        'Apple;iPhone 13;movil;Cámara trasera;;99;;;;70;60;;;',
        'Apple;iPhone 13;movil;Altavoz;;99;;;;;;;dudosa;',
        'Apple;iPhone 13;movil;Auricular;;99;;;;;;;;31/02/2026',
      ].join('\n'),
    );
    expect(lines[0].market).toEqual({
      min: 49,
      max: 65,
      median: 51.5,
      evidence: 'orientativa',
      checkedAt: '2026-12-15',
    });
    // Without any market cell the line has no guide, so an import never clears one.
    expect(lines[1].market).toBeNull();
    expect(problems.map((p) => [p.line, p.message])).toEqual([
      [4, expect.stringMatching(/mínimo de mercado es mayor/)],
      [5, expect.stringMatching(/Fiabilidad del mercado/)],
      [6, expect.stringMatching(/Fecha del mercado/)],
    ]);
    expect(parseDate('2026-12-15')).toBe('2026-12-15');
    expect(parseDate('5/1/2027')).toBe('2027-01-05');
  });

  it('never overwrites a part cost the owner typed by hand', () => {
    const head = `${HEADER};orientativo;ref_pieza;coste_pieza`;
    const plan = (manual: boolean) =>
      planImport(
        parseRates(
          [head, 'Apple;iPhone 13;movil;Cámara;Compatible;89;;;;;PT9;40'].join(
            '\n',
          ),
        ).lines,
        [{ id: 'b1', name: 'Apple' }],
        [{ id: 'm13', brandId: 'b1', name: 'iPhone 13' }],
        [
          rate({
            id: 'screen',
            price: 89,
            estimatedPrice: false,
            partRef: 'PT1',
            partCost: 30,
            partCostManual: manual,
          }),
        ],
      );
    expect(plan(false).update).toHaveLength(1);
    // Same price, other part: with the hand-typed cost there is nothing to change.
    expect(plan(true).update).toHaveLength(0);
    expect(plan(true).unchanged).toBe(1);
  });

  it('exports the same columns it imports, ready for Excel', () => {
    const csv = ratesCsv([
      {
        brand: 'Apple',
        model: 'iPhone 13',
        deviceType: 'movil',
        category: 'Cámara',
        quality: 'oled_flexible',
        price: 139,
        labourMinutes: 45,
        estimatedTime: '1 h',
        description: 'PT3108; coste 37,15',
        estimated: true,
        partRef: 'PT3108',
        partCost: 37.15,
      },
    ]);
    expect(
      csv.startsWith(
        `\uFEFF${HEADER};orientativo;ref_pieza;coste_pieza;disponible;mercado_min;mercado_max;mercado_mediana;mercado_fiabilidad;mercado_fecha;precio_b2b;visible_b2b;aviso_calidad\n`,
      ),
    ).toBe(true);
    expect(csv).toContain(
      'Apple;iPhone 13;movil;Cámara;oled_flexible;139,00;45;1 h;"PT3108; coste 37,15";sí;PT3108;37,15;sí;;;;;;;sí;',
    );
    expect(parseRates(csv).lines[0]).toMatchObject({
      price: 139,
      quality: 'oled_flexible',
      partRef: 'PT3108',
      partCost: 37.15,
    });
  });

  it('reads the part a price is worked out from, and says when its cost is wrong', () => {
    const head = `${HEADER};orientativo;ref_pieza;coste_pieza`;
    const { lines, problems } = parseRates(
      [
        head,
        'Apple;iPhone 13;movil;Cámara;OLED flexible;139;45;;;;PT3108;37,15',
        'Apple;iPhone 13;movil;Batería;;59;;;;;;',
        'Apple;iPhone 13;movil;Conector de carga;;59;;;;;BT1;mucho',
      ].join('\n'),
    );
    expect(lines.map((l) => [l.partRef, l.partCost])).toEqual([
      ['PT3108', 37.15],
      [null, null],
    ]);
    expect(problems).toEqual([
      { line: 4, message: 'Coste de la pieza no válido: «mucho»' },
    ]);
    // A new part cost is a change, even at the same price.
    const plan = planImport(
      lines.slice(0, 1),
      [{ id: 'b1', name: 'Apple' }],
      [{ id: 'm13', brandId: 'b1', name: 'iPhone 13' }],
      [
        rate({
          id: 'oled',
          quality: 'oled_flexible',
          price: 139,
          estimatedPrice: false,
          partRef: 'PT3108',
          partCost: 30,
        }),
      ],
    );
    expect(plan.update.map((u) => u.id)).toEqual(['oled']);
    expect(plan.changes).toEqual([]);
  });

  it('keeps a rate turned off by hand off, unless the file says «disponible»', () => {
    const off = rate({
      id: 'off',
      price: 89,
      estimatedPrice: false,
      available: false,
    });
    const plan = (row: string, head = HEADER) =>
      planImport(
        parseRates([head, row].join('\n')).lines,
        [{ id: 'b1', name: 'Apple' }],
        [{ id: 'm13', brandId: 'b1', name: 'iPhone 13' }],
        [off],
      );
    // Without the column, or empty: the same price leaves it as it is.
    expect(
      plan('Apple;iPhone 13;movil;Cámara;Compatible;89;;;').unchanged,
    ).toBe(1);
    const head = `${HEADER};orientativo;ref_pieza;coste_pieza;disponible`;
    expect(
      plan('Apple;iPhone 13;movil;Cámara;Compatible;89;;;;;;;', head).unchanged,
    ).toBe(1);
    // A new price changes it, still turned off.
    const priced = plan(
      'Apple;iPhone 13;movil;Cámara;Compatible;95;;;;;;;',
      head,
    );
    expect(priced.update[0].line.available).toBeNull();
    // «sí» turns it on, «no» turns an offered one off.
    expect(
      plan('Apple;iPhone 13;movil;Cámara;Compatible;89;;;;;;;sí', head)
        .update[0].line.available,
    ).toBe(true);
    const { lines, problems } = parseRates(
      [
        head,
        'Apple;iPhone 13;movil;Batería;;59;;;;;;;no',
        'Apple;iPhone 13;movil;Cámara;;59;;;;;;;quizá',
      ].join('\n'),
    );
    expect(lines.map((l) => l.available)).toEqual([false]);
    expect(problems).toEqual([
      { line: 3, message: 'Disponible no válido: «quizá» (sí o no)' },
    ]);
    // The export marks the ones turned off.
    const csv = ratesCsv([
      {
        brand: 'Apple',
        model: 'iPhone 13',
        deviceType: 'movil',
        category: 'Cámara',
        quality: null,
        price: 89,
        labourMinutes: null,
        estimatedTime: null,
        description: null,
        estimated: false,
        available: false,
      },
    ]);
    expect(parseRates(csv).lines[0].available).toBe(false);
  });

  it('reads the B2B price and the visibility, and says what is wrong in them', () => {
    const head = `${HEADER};mercado_min;mercado_max;mercado_mediana;mercado_fiabilidad;mercado_fecha;precio_b2b;visible_b2b`;
    const { lines, problems } = parseRates(
      [
        head,
        'Apple;iPhone 13;movil;Batería;;59;;;;;;;;;54,50;no',
        'Apple;iPhone 13;movil;Pantalla;;99;;;;;;;;;;',
        'Apple;iPhone 13;movil;Altavoz;;99;;;;;;;;;abc;',
        'Apple;iPhone 13;movil;Auricular;;99;;;;;;;;;;tal vez',
      ].join('\n'),
    );
    expect(lines[0]).toMatchObject({ b2bPrice: 54.5, b2bVisible: false });
    // Empty cells say nothing: an import never clears them.
    expect(lines[1]).toMatchObject({ b2bPrice: null, b2bVisible: null });
    expect(problems.map((p) => [p.line, p.message])).toEqual([
      [4, expect.stringMatching(/Precio B2B no válido/)],
      [5, expect.stringMatching(/Visible B2B no válido/)],
    ]);
  });
});
