import { asName, asSentence, nameCase, sentenceCase } from './text-format';

describe('text format «según el campo»', () => {
  it('writes names with a capital per word and Spanish particles in lower case', () => {
    expect(nameCase('MARÍA JOSÉ DE LA FUENTE')).toBe('María José de la Fuente');
    expect(nameCase('  juan   carlos ')).toBe('Juan Carlos');
    expect(nameCase('garcía-lópez')).toBe('García-López');
    expect(nameCase("o'donnell")).toBe("O'Donnell");
    expect(nameCase('de la rosa')).toBe('De la Rosa');
  });

  it('keeps anything with a digit as typed in an address', () => {
    expect(nameCase('C/ GRAN VÍA 12, 3ºB')).toBe('C/ Gran Vía 12, 3ºB');
    expect(nameCase('avenida de los reyes 28A')).toBe(
      'Avenida de los Reyes 28A',
    );
  });

  it('gives notes a first capital and leaves the rest as typed', () => {
    expect(sentenceCase('pantalla rota, no carga')).toBe(
      'Pantalla rota, no carga',
    );
    expect(sentenceCase('Deja el iPhone con funda')).toBe(
      'Deja el iPhone con funda',
    );
    expect(sentenceCase('iPhone mojado')).toBe('iPhone mojado');
    expect(sentenceCase('ñ')).toBe('Ñ');
  });

  it('turns blank text into null and leaves other values alone', () => {
    expect(asName({ value: '  ' })).toBeNull();
    expect(asSentence({ value: '' })).toBeNull();
    expect(asName({ value: undefined })).toBeUndefined();
    expect(asSentence({ value: null })).toBeNull();
  });
});
