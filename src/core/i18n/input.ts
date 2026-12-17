import { formatDate } from './format';

/** Põe as barras enquanto a pessoa digita. O teclado numérico não tem barra. */
export function maskDate(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
}

/** `DD/MM/AAAA` vira `AAAA-MM-DD`. Devolve `null` quando a data não existe ou é anterior a 1900. */
export function parseDate(text: string): string | null {
  const [, day, month, year] = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text) ?? [];
  if (!day || !month || !year || Number(year) < 1900) return null;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** Hoje em Brasília, como `AAAA-MM-DD`. */
export const todayInBrasilia = (now = new Date()) => formatDate(now).split('/').reverse().join('-');

/** Peso com vírgula ou ponto e até duas casas. O ponto não separa milhar. Os limites são da API. */
export function parseKg(text: string): number | null {
  return /^\d{1,6}([.,]\d{1,2})?$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : null;
}
