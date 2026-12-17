import { describe, expect, it } from 'vitest';
import type { AthleteBlock } from './api';
import { amountText, formatTexts, loadTexts } from './prescription';
import { block, item } from './testing';

const amount = (change: Parameters<typeof item>[0]) => amountText(item({ sets: null, reps: null, ...change }));

describe('quanto fazer', () => {
  it.each([
    [{ sets: 3, reps: 10 }, '3 séries de 10 repetições'],
    [{ sets: 1, reps: 1 }, '1 série de 1 repetição'],
    [{ sets: 3, reps: 8, perSide: true }, '3 séries de 8 repetições por lado'],
    [{ sets: 4 }, '4 séries'],
    [{ reps: 21 }, '21 repetições'],
    [{ sets: 3, durationSec: 40 }, '3 séries de 40 s'],
    [{ durationSec: 90, perSide: true }, '1 min 30 s por lado'],
    [{ durationSec: 60 }, '1 min'],
    [{ durationSec: 3900 }, '1 h 5 min'],
    [{ durationSec: 7200 }, '2 h'],
    [{ distanceM: 400 }, '400 m'],
    [{ distanceM: 1500 }, '1,5 km'],
    [{ distanceM: 1005 }, '1005 m'],
    [{ calories: 15 }, '15 calorias'],
    [{ calories: 1 }, '1 caloria'],
    [{ sets: 2, reps: 10, distanceM: 200 }, '2 séries de 10 repetições e 200 m'],
    [{ perSide: true }, 'Faça dos dois lados.'],
    [{}, null],
  ])('%j', (change, text) => expect(amount(change)).toBe(text));
});

describe('com que carga', () => {
  const load = (change: Parameters<typeof item>[0], marks: Parameters<typeof loadTexts>[1] = null) => loadTexts(item(change), marks).join(' | ');
  const UNSET = 'Carga sem valor. Combine a carga com o seu treinador.';

  it('quilo, esforço e nenhum dos dois', () => {
    expect(load({})).toBe('');
    expect(load({ rpe: 7.5 })).toBe('Esforço: 7,5 de 10 (RPE 7,5).');
    expect(load({ loadKind: 'kg', loadValue: 82.5 })).toBe('Carga: 82,5 kg');
    expect(load({ loadKind: 'kg', loadValue: 0, rpe: 6 })).toBe('Carga: 0 kg | Esforço: 6 de 10 (RPE 6).');
    expect(load({ loadKind: 'rpe', loadValue: 8, rpe: 8 })).toBe('Esforço: 8 de 10 (RPE 8).');
    expect(load({ loadKind: 'rpe', loadValue: null, rpe: 7 })).toBe('Esforço: 7 de 10 (RPE 7).');
  });

  it.each(['kg', 'pct_1rm', 'rpe'] as const)('carga sem valor em %s diz o que fazer e não inventa número', (loadKind) => {
    expect(load({ loadKind, loadValue: null })).toBe(UNSET);
    expect(load({ loadKind, loadValue: null }, new Map())).toBe(UNSET);
  });

  it('percentual: com marca, sem marca e sem saber da marca', () => {
    const pct = item({ loadKind: 'pct_1rm', loadValue: 77.5 });
    expect(loadTexts(pct, new Map([[pct.exerciseId, 102.5]]))).toEqual(['Carga: 77,5% do seu 1RM. A sua marca de 1RM neste exercício é 102,5 kg.']);
    const without = 'Carga: 77,5% do seu 1RM. 1RM é o maior peso que você levanta uma vez.';
    expect(loadTexts(pct, new Map([['outro', 50]]))).toEqual([`${without} Você ainda não tem marca de 1RM neste exercício. Combine a carga com o seu treinador.`]);
    expect(loadTexts(pct, null)).toEqual([`${without} Se você ainda não tem marca de 1RM neste exercício, combine a carga com o seu treinador.`]);
  });
});

describe('formato do bloco', () => {
  const format = (code: AthleteBlock['format'], formatParams: AthleteBlock['formatParams'] = {}) => formatTexts(block({ format: code, formatParams }));

  it('usa os nomes dos parâmetros do motor', () => {
    expect(format(null)).toBeNull();
    expect(format('amrap', { minutes: 12 })).toEqual({ name: 'AMRAP 12', help: 'Faça o máximo de rodadas em 12 minutos.' });
    expect(format('emom', { minutes: 10 })?.name).toBe('EMOM 10');
    expect(format('engine', { minutes: 20 })?.name).toBe('Recuperação · 20 min');
    expect(format('n_rounds', { rounds: 5 })).toEqual({ name: '5 Rounds · For Time', help: 'Faça 5 rodadas no menor tempo.' });
    expect(format('death_by', { step: 1 })?.help).toBe('A cada minuto, faça 1 repetição a mais que no minuto anterior.');
    expect(format('intervals', { everyMin: 3, times: 5 })).toEqual({ name: 'A cada 3 min × 5', help: 'Comece uma rodada a cada 3 minutos, 5 vezes.' });
    for (const code of ['for_time', 'ladder_21_15_9', 'chipper', 'tabata'] as const) expect(format(code)?.help, code).toBeTruthy();
  });

  it('sem o número, mostra só o nome do formato', () => {
    for (const code of ['amrap', 'emom', 'engine', 'n_rounds', 'death_by', 'intervals'] as const) {
      const nulls: AthleteBlock['formatParams'] = { minutes: null, rounds: null, step: null, everyMin: null, times: null };
      for (const params of [{}, nulls]) {
        const text = format(code, params);
        expect(text?.help, code).toBeNull();
        expect(text?.name, code).not.toMatch(/undefined|null|NaN|\d/);
      }
    }
  });
});
