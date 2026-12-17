import { formatDate } from '@/core/i18n/format';

/** Põe as barras enquanto a pessoa digita. O teclado numérico não tem barra. */
export function maskBirthDate(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
}

/** `DD/MM/AAAA` vira `AAAA-MM-DD`. Devolve `null` quando a data não existe, é anterior a 1900 ou está no futuro. */
export function parseBirthDate(text: string, now = new Date()): string | null {
  const [, day, month, year] = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text) ?? [];
  if (!day || !month || !year || Number(year) < 1900) return null;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return null;
  return iso <= todayInBrasilia(now) ? iso : null;
}

/** Dezoito anos completos na data de hoje em Brasília. Quem nasceu em 29/02 completa em 28/02, como no banco da API. */
export function isAdult(birthDate: string, now = new Date()): boolean {
  const [year, monthDay] = [Number(birthDate.slice(0, 4)), birthDate.slice(5)];
  const leapDay = monthDay === '02-29' && new Date(Date.UTC(year + 18, 1, 29)).getUTCMonth() !== 1;
  return `${year + 18}-${leapDay ? '02-28' : monthDay}` <= todayInBrasilia(now);
}

const todayInBrasilia = (now: Date) => formatDate(now).split('/').reverse().join('-');
