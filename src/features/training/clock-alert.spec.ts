import { beforeEach, expect, it, vi } from 'vitest';
import { emptyClock, transition } from './clock';
import { allowExactAlarm, updateAlert } from './clock-alert.native';

const mock = vi.hoisted(() => ({
  schedule: vi.fn(), cancel: vi.fn(), permission: vi.fn(), exact: vi.fn(), request: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 }, SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationHandler: vi.fn(), setNotificationChannelAsync: vi.fn(),
  getPermissionsAsync: mock.permission, requestPermissionsAsync: mock.request,
  getExactAlarmPermissionsAsync: mock.exact, requestExactAlarmPermissionsAsync: mock.exact,
  scheduleNotificationAsync: mock.schedule, cancelScheduledNotificationAsync: mock.cancel,
}));

const rest = () => transition(emptyClock(), { kind: 'rest', seconds: 75, target: { itemId: 'a', setNo: 1 } }, Date.now());
beforeEach(() => {
  vi.clearAllMocks();
  mock.permission.mockResolvedValue({ granted: true });
  mock.exact.mockResolvedValue({ granted: true });
});

it('agenda um aviso sonoro para o fim do intervalo e cancela o mesmo aviso na pausa', async () => {
  const clock = rest();
  const paused = transition(clock, { kind: 'pause' }, Date.now());
  await Promise.all([updateAlert('t', clock.active, true), updateAlert('t', paused.active, true)]);
  expect(mock.schedule).toHaveBeenCalledExactlyOnceWith({
    identifier: 'training-clock-t', content: expect.objectContaining({ sound: 'default', body: 'Descanso concluído' }),
    trigger: expect.objectContaining({ date: new Date(clock.active!.startedAt! + 75000), delivery: 'alarmClock' }),
  });
  expect(mock.cancel).toHaveBeenLastCalledWith('training-clock-t');
  expect(mock.cancel.mock.invocationCallOrder.at(-1)).toBeGreaterThan(mock.schedule.mock.invocationCallOrder[0]!);
});

it('mostra o aviso de atraso com permissão parcial e não agenda de novo o que já venceu', async () => {
  mock.exact.mockResolvedValue({ granted: false });
  expect(await updateAlert('t', rest().active, true)).toBe('approximate');
  expect(mock.schedule.mock.calls[0]![0].trigger.delivery).toBe('bestEffort');
  expect(await allowExactAlarm()).toBe(false);
  await updateAlert('t', { ...rest().active!, startedAt: 0 }, false);
  expect(mock.schedule).toHaveBeenCalledTimes(1);
});

it('respeita a recusa de notificações e não pede permissão ao restaurar', async () => {
  mock.permission.mockResolvedValue({ granted: false, canAskAgain: true });
  expect(await updateAlert('t', rest().active, false)).toBe('denied');
  expect(mock.request).not.toHaveBeenCalled();
  expect(mock.schedule).not.toHaveBeenCalled();
});
