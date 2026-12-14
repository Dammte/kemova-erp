import { maskPartNames, partKinds } from './part-labels';

describe('partKinds', () => {
  it('names the type of part, never the article', () => {
    expect(partKinds('Pantalla Samsung A54 OLED negro REF-1 x1')).toBe(
      'Pantalla',
    );
    expect(partKinds('Batería iPhone 11 PT123')).toBe('Batería');
    expect(partKinds('Conector de carga Redmi Note 12')).toBe(
      'Conector de carga',
    );
    expect(partKinds('Tapa trasera Galaxy S23')).toBe('Tapa trasera');
    expect(partKinds('Lente cámara trasera A54')).toBe('Cámara');
  });

  it('falls back to a generic word', () => {
    expect(partKinds('Tornillo PT-9')).toBe('Repuesto');
    expect(partKinds(null)).toBe('Repuesto');
  });
});

describe('maskPartNames', () => {
  it('masks parts used and parts received, nothing else', () => {
    const used = maskPartNames({
      action: 'piezas_usadas',
      description: 'Repuesto utilizado: Pantalla Samsung SECRET x1',
      partsReplaced: 'Pantalla Samsung SECRET x1',
    });
    expect(used.description).toBe('Repuesto utilizado: Pantalla');
    expect(used.partsReplaced).toBe('Pantalla');

    expect(
      maskPartNames({
        action: 'pieza_recibida',
        description: 'Pieza recibida: Batería SECRET (2) · Factura 7',
      }).description,
    ).toBe('Pieza recibida: Batería');

    const note = { action: 'nota', description: 'Llamar al cliente' };
    expect(maskPartNames(note)).toBe(note);
  });
});
