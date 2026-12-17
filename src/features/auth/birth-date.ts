import { parseDate, todayInBrasilia } from '@/core/i18n/input';

/** Data de nascimento digitada. Devolve `null` também quando ela está no futuro. */
export function parseBirthDate(text: string, now = new Date()): string | null {
  const iso = parseDate(text);
  return iso && iso <= todayInBrasilia(now) ? iso : null;
}

/** Dezoito anos completos na data de hoje em Brasília. Quem nasceu em 29/02 completa em 28/02, como no banco da API. */
export function isAdult(birthDate: string, now = new Date()): boolean {
  const [year, monthDay] = [Number(birthDate.slice(0, 4)), birthDate.slice(5)];
  const leapDay = monthDay === '02-29' && new Date(Date.UTC(year + 18, 1, 29)).getUTCMonth() !== 1;
  return `${year + 18}-${leapDay ? '02-28' : monthDay}` <= todayInBrasilia(now);
}
