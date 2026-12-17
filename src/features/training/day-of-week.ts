/** A data de hoje (AAAA-MM-DD) no fuso da equipe. */
export function localDate(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Dia da semana (1 a 7) de uma data; nulo fora da semana. */
export function dayIndexOn(startDate: string, date: string): number | null {
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000);
  return days >= 0 && days <= 6 ? days + 1 : null;
}

/** Dia da semana pelo relógio do aparelho, no fuso da equipe (L-106). Só vale sem resposta da API. */
export const dayIndexFor = (startDate: string, now: Date, timeZone: string): number | null => dayIndexOn(startDate, localDate(now, timeZone));

/**
 * Hoje sem internet (L-106): a data do aparelho no fuso da equipe, com a trava contra relógio atrasado.
 * Se a data do aparelho for anterior ao último `today` que a API mandou, vale o da API.
 */
export function deviceToday(now: Date, timeZone: string, lastApiToday: string | null): string {
  const device = localDate(now, timeZone);
  return lastApiToday !== null && device < lastApiToday ? lastApiToday : device;
}
