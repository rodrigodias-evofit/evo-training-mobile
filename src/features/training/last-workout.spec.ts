import { expect, it } from 'vitest';
import { packWith, uuid } from '@/core/sync/testing/harness';
import type { RecentSession } from '@/core/sync/types';
import { lastWorkout } from './last-workout';

const session = (n: number, startedAt: string): RecentSession => ({
  id: uuid(n), weekVersionId: uuid(800), dayIndex: 1, startedAt, finishedAt: null, effortRpe: null, sets: [],
});

it('critério 12c: sem semana e com sessões, devolve a mais recente por startedAt; sem sessão, nulo', () => {
  const pack = packWith({ recentSessions: [session(1, '2027-03-01T10:00:00Z'), session(2, '2027-03-03T10:00:00Z'), session(3, '2027-02-27T10:00:00Z')] });
  expect(lastWorkout(pack)?.id).toBe(uuid(2));
  expect(lastWorkout(packWith())).toBeNull();
  expect(lastWorkout(null)).toBeNull();
});
