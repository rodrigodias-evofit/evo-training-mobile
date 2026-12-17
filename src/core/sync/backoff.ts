/** Espera antes da próxima tentativa: 2 s, 4 s, 8 s... até 5 min, com variação de 25% para cima ou para baixo. */
export const nextDelayMs = (attempts: number, rnd: () => number = Math.random): number =>
  Math.min(5 * 60_000, 2_000 * 2 ** Math.min(Math.max(attempts, 0), 8)) * (0.75 + rnd() * 0.5);
