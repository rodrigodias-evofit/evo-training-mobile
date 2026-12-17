import { expect, it } from 'vitest';
import { packWith, uuid } from '@/core/sync/testing/harness';
import { dayIndexFor, deviceToday } from './day-of-week';
import { isDeviceDay, weekFromPack } from './offline-week';
import type { AthleteWeek } from './week-view/api';

const SP = 'America/Sao_Paulo';
const at = (iso: string) => new Date(iso);

it('critério 11: dia 1 a 7 no fuso da equipe; nulo fora da semana', () => {
  expect(dayIndexFor('2027-03-01', at('2027-03-01T12:00:00-03:00'), SP)).toBe(1);
  expect(dayIndexFor('2027-03-01', at('2027-03-07T12:00:00-03:00'), SP)).toBe(7);
  expect(dayIndexFor('2027-03-01', at('2027-03-08T12:00:00-03:00'), SP)).toBeNull();
  expect(dayIndexFor('2027-03-01', at('2027-02-28T12:00:00-03:00'), SP)).toBeNull();
});

it('critério 11: 23:30 em São Paulo ainda é o dia local, mesmo já sendo o dia seguinte em UTC', () => {
  const late = at('2027-03-01T23:30:00-03:00');
  expect(late.toISOString().slice(0, 10)).toBe('2027-03-02');
  expect(dayIndexFor('2027-03-01', late, SP)).toBe(1);
});

it('L-106: relógio atrasado não volta antes do último today da API; adiantado vale', () => {
  expect(deviceToday(at('2027-03-01T12:00:00-03:00'), SP, '2027-03-04')).toBe('2027-03-04');
  expect(deviceToday(at('2027-03-06T12:00:00-03:00'), SP, '2027-03-04')).toBe('2027-03-06');
  expect(deviceToday(at('2027-03-06T12:00:00-03:00'), SP, null)).toBe('2027-03-06');
});

const week = (n: number, startDate: string) => ({ view: 'athlete', versionId: uuid(n), weekId: uuid(n + 1), startDate, days: [] }) as unknown as AthleteWeek;

it('sem internet, a semana vem do pacote com o dia do aparelho; a próxima semana vira a atual quando começa', () => {
  const pack = packWith({ weeks: { current: week(1, '2027-03-01'), next: week(2, '2027-03-08') } });
  const monday = weekFromPack(pack, at('2027-03-03T10:00:00-03:00'), '2027-03-02', null);
  expect(monday).toMatchObject({ today: '2027-03-03', todayDayIndex: 3, timezone: SP, current: { versionId: uuid(1) }, next: { versionId: uuid(2) } });
  expect(isDeviceDay(monday)).toBe(true);
  const later = weekFromPack(pack, at('2027-03-09T10:00:00-03:00'), '2027-03-02', null);
  expect(later).toMatchObject({ todayDayIndex: 2, current: { versionId: uuid(2) }, next: null });
  // Relógio atrasado: vale o último today da API.
  expect(weekFromPack(pack, at('2027-02-20T10:00:00-03:00'), '2027-03-05', null)).toMatchObject({ today: '2027-03-05', todayDayIndex: 5 });
});
