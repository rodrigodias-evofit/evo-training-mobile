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

export const formatKg = (n: number) => `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2, useGrouping: false }).format(n)} kg`;
