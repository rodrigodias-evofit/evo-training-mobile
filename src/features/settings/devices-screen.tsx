import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { StateEmpty } from '@/components/states';
import { formatDate, formatTime } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { ActionButton } from './action-button';
import { request, useLoad, type Outcome } from './request';
import { RequestState } from './request-state';

type Device = components['schemas']['SessionItem'];

interface DevicesScreenProps {
  client: ApiClient;
  /** Encerrar este aparelho é sair da conta. */
  onEndCurrent: () => Promise<void>;
  /** Lê o usuário de novo. Com termo pendente, o aplicativo leva à tela de termos. */
  onConsent: () => void;
}

const nameOf = (device: Device) => device.deviceLabel || messages.devices.client[device.client];

export function DevicesScreen({ client, onEndCurrent, onConsent }: DevicesScreenProps) {
  const load = useCallback(() => request(client.GET('/v1/me/sessions')), [client]);
  const { state, reload, setData } = useLoad(load);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.status !== 'ready') {
    return <RequestState state={state} offlineHelp={messages.devices.offline} onRetry={reload} onConsent={onConsent} />;
  }
  const devices = state.data;
  const hasOthers = devices.some((device) => !device.current);

  async function run(action: () => Promise<string | null>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setError(await action().catch(() => messages.state.error));
    setBusy(false);
  }

  /** Tira da lista só o que a API confirmou. */
  const remove = (call: Promise<Outcome<unknown>>, keep: (device: Device) => boolean) => run(async () => {
    const outcome = await call;
    // 404: a sessão já tinha acabado.
    if (!outcome.ok && outcome.status !== 404) return outcome.failure === 'offline' ? messages.state.offline : messages.state.error;
    setData(devices.filter(keep));
    return null;
  });

  function end(device: Device) {
    if (device.current) {
      return run(async () => {
        await onEndCurrent();
        return null;
      });
    }
    const call = client.DELETE('/v1/me/sessions/{sessionId}', { params: { path: { sessionId: device.id } } });
    return remove(request(call), ({ id }) => id !== device.id);
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {error ? <Text role="alert" accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null}
      <View role="list">
        {devices.map((device) => (
          <View role="listitem" key={device.id} style={styles.device}>
            <View style={styles.info}>
              <Text style={styles.name}>{nameOf(device)}</Text>
              {device.current ? <Text style={styles.badge}>{messages.devices.current}</Text> : null}
              {device.deviceLabel ? <Text style={styles.detail}>{messages.devices.client[device.client]}</Text> : null}
              <Text style={styles.detail}>{messages.devices.lastUsed(formatDate(device.lastUsedAt), formatTime(device.lastUsedAt))}</Text>
            </View>
            <ActionButton
              secondary
              label={messages.devices.end}
              accessibilityLabel={messages.devices.endLabel(device.current ? messages.devices.current.toLowerCase() : nameOf(device))}
              busy={busy}
              onPress={() => void end(device)}
            />
          </View>
        ))}
      </View>
      {hasOthers ? (
        <ActionButton
          label={messages.devices.endOthers}
          busy={busy}
          onPress={() => void remove(request(client.DELETE('/v1/me/sessions')), ({ current }) => current)}
        />
      ) : (
        <StateEmpty title={messages.devices.empty} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, width: '100%', maxWidth: 640, alignSelf: 'center', padding: 24, gap: 16, backgroundColor: theme.background },
  device: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: theme.border },
  info: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600', color: theme.text },
  badge: { fontSize: 14, fontWeight: '600', color: theme.textMuted },
  detail: { fontSize: 14, color: theme.textMuted },
  error: { fontSize: 14, color: theme.danger },
});
