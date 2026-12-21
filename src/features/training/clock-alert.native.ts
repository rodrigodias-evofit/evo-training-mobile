import {
  AndroidImportance, SchedulableTriggerInputTypes, cancelScheduledNotificationAsync, getExactAlarmPermissionsAsync,
  getPermissionsAsync, requestExactAlarmPermissionsAsync, requestPermissionsAsync, scheduleNotificationAsync,
  setNotificationChannelAsync, setNotificationHandler,
} from 'expo-notifications';
import { Platform } from 'react-native';
import { messages } from '@/core/i18n/messages.pt-BR';
import { serialQueue } from '@/core/db/local-store';
import { deadline, type AlertStatus, type Running } from './clock';

const channel = 'training-clock';
const t = messages.training.clock;
export async function allowExactAlarm() {
  return requestExactAlarmPermissionsAsync().then((result) => result.granted, () => false);
}

const enqueue = serialQueue();

setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export function updateAlert(id: string, active: Running | null, ask: boolean): Promise<AlertStatus> {
  const identifier = `${channel}-${id}`;
  // Serializa pausa e retomada, inclusive enquanto o pedido de permissão está aberto.
  return enqueue<AlertStatus>(async () => {
    await cancelScheduledNotificationAsync(identifier);
    if (!active || active.startedAt === null) return 'ready';
    if (Platform.OS === 'android') {
      await setNotificationChannelAsync(channel, {
        name: t.title, importance: AndroidImportance.HIGH, sound: 'default', vibrationPattern: [0, 300, 150, 300],
      });
    }
    let permission = await getPermissionsAsync();
    if (ask && !permission.granted && permission.canAskAgain) permission = await requestPermissionsAsync();
    if (!permission.granted) return 'denied';
    const exact = Platform.OS !== 'android' || (await getExactAlarmPermissionsAsync()).granted;
    const at = deadline(active);
    if (at !== null && at > Date.now()) {
      await scheduleNotificationAsync({
        identifier,
        content: { title: t.title, body: t.finished[active.phase], sound: 'default' },
        trigger: { type: SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: channel, delivery: exact && Platform.OS === 'android' ? 'alarmClock' : 'bestEffort' },
      });
    }
    return exact ? 'ready' : 'approximate';
  }).catch(() => 'denied' as const);
}
