import { expect, it } from 'vitest';
import { nextDelayMs } from './backoff';

it('recuo de 2 s, 4 s, 8 s... até 5 min', () => {
  const middle = () => 0.5;
  expect([0, 1, 2, 3, 4, 5, 6, 7].map((n) => nextDelayMs(n, middle))).toEqual([2_000, 4_000, 8_000, 16_000, 32_000, 64_000, 128_000, 256_000]);
  expect(nextDelayMs(8, middle)).toBe(300_000);
  expect(nextDelayMs(50, middle)).toBe(300_000);
});

it('a variação fica entre 75% e 125%', () => {
  expect(nextDelayMs(1, () => 0)).toBe(3_000);
  expect(nextDelayMs(1, () => 1)).toBe(5_000);
});
