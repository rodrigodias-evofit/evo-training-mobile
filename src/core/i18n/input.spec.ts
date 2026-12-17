import { describe, expect, it } from 'vitest';
import { formatDay, formatKg } from './format';
import { maskDate, parseDate, parseKg, todayInBrasilia } from './input';

describe('entrada e saída de data e peso', () => {
  it('peso aceita vírgula ou ponto e até duas casas', () => {
    expect(['100', '82,5', '82,55', '82.5', ' 130,01 ', '0', '1000'].map(parseKg)).toEqual([100, 82.5, 82.55, 82.5, 130.01, 0, 1000]);
    expect(['', 'abc', '80,555', '1.000', '1.000,50', '-5', ',5', '5,', '1e3', '٣'].map(parseKg)).toEqual(Array(10).fill(null));
  });

  it('o peso sai com vírgula e sem zeros a mais', () => {
    expect([100, 82.5, 130.01, 0.01].map(formatKg)).toEqual(['100 kg', '82,5 kg', '130,01 kg', '0,01 kg']);
  });

  it('a data do contrato não muda de dia por causa do fuso', () => {
    expect(formatDay('2026-12-17')).toBe('17/12/2026');
    expect(formatDay('2026-01-01')).toBe('01/01/2026');
  });

  it('a data digitada precisa existir', () => {
    expect(maskDate('17122026')).toBe('17/12/2026');
    expect(parseDate('17/12/2026')).toBe('2026-12-17');
    for (const bad of ['', '31/02/2026', '17/13/2026', '17/12/26', '17/12/1899']) expect(parseDate(bad), bad).toBeNull();
  });

  it('hoje é o dia de Brasília', () => {
    expect(todayInBrasilia(new Date('2026-12-18T02:59:00Z'))).toBe('2026-12-17');
    expect(todayInBrasilia(new Date('2026-12-18T03:00:00Z'))).toBe('2026-12-18');
  });
});
