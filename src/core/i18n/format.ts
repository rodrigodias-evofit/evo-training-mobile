// DD/MM/AAAA, 24 horas, vírgula e fuso de Brasília (RNF-7).
const TZ = 'America/Sao_Paulo';

export const formatDate = (d: Date | string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(d));

export const formatTime = (d: Date | string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d));

export const formatDecimal = (n: number, digits = 1) =>
  new Intl.NumberFormat('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);

/** Data sem hora do contrato (`AAAA-MM-DD`). Ela não passa por `Date`, que mudaria o dia no fuso de Brasília. */
export const formatDay = (iso: string) => iso.split('-').reverse().join('/');

/** Dia da semana de uma data sem hora do contrato, como "quarta-feira". O fuso do aparelho não entra na conta. */
export const formatWeekday = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long' }).format(new Date(`${iso}T00:00:00Z`));

/** Número com vírgula, até duas casas e sem zeros a mais. */
export const formatNumber = (n: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2, useGrouping: false }).format(n);

export const formatKg = (n: number) => `${formatNumber(n)} kg`;

/** Segundos como "40 s", "1 min 30 s" ou "1 h 5 min". */
export function formatDuration(seconds: number): string {
  const parts = [[Math.floor(seconds / 3600), 'h'], [Math.floor((seconds % 3600) / 60), 'min'], [seconds % 60, 's']] as const;
  return parts.filter(([n]) => n > 0).map(([n, unit]) => `${n} ${unit}`).join(' ');
}

/** Metros como "400 m" ou "1,25 km". Distância que não cabe em duas casas de quilômetro continua em metros. */
export const formatDistance = (meters: number) => (meters >= 1000 && meters % 10 === 0 ? `${formatNumber(meters / 1000)} km` : `${meters} m`);

export function formatLongDay(iso: string) {
  const date = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date(`${iso}T00:00:00Z`));
  return date.charAt(0).toUpperCase() + date.slice(1);
}
