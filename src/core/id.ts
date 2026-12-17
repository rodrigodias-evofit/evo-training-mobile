/**
 * Identificador UUID v7, gerado no aparelho. Os 48 bits do começo são a hora em milissegundos; o resto é sorteado.
 * O servidor não cria ids: cada registro do aluno nasce com este id e o leva em todos os envios.
 */
export function newId(
  now: () => number = Date.now,
  rnd: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
): string {
  const t = now();
  const b = rnd(10);
  const at = (i: number) => b[i] ?? 0;
  const bytes = new Uint8Array(16);
  bytes[0] = (t / 2 ** 40) & 0xff;
  bytes[1] = (t / 2 ** 32) & 0xff;
  bytes[2] = (t >>> 24) & 0xff;
  bytes[3] = (t >>> 16) & 0xff;
  bytes[4] = (t >>> 8) & 0xff;
  bytes[5] = t & 0xff;
  bytes[6] = 0x70 | (at(0) & 0x0f);
  bytes[7] = at(1);
  bytes[8] = 0x80 | (at(2) & 0x3f);
  for (let i = 9; i < 16; i++) bytes[i] = at(i - 6);
  const h = [...bytes].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
