import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { Button } from '@/components/button';
import { LeaveQuestion } from '@/components/leave-question';
import { Alert, Page } from '@/components/page';
import { call, useLoad, useSending, type Answer } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import { formatDate, formatTime } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';

type Device = components['schemas']['SessionItem'];

interface DevicesScreenProps {
  client: ApiClient;
  /** Encerrar este aparelho é sair da conta: apaga o banco local e o token. */
  onEndCurrent: () => Promise<void>;
  /** Antes de sair: tenta enviar e devolve a pergunta, ou nulo quando não há registro a perder. */
  checkLeave?: () => Promise<string | null>;
  /** "Ficar": o envio volta a funcionar. */
  onStay?: () => void;
  /** Lê o usuário de novo. Com termo pendente, o aplicativo leva à tela de termos. */
  onConsent: () => void;
}

const nameOf = (device: Device) => device.deviceLabel || messages.devices.client[device.client];

export function DevicesScreen({ client, onEndCurrent, checkLeave = async () => null, onStay = () => undefined, onConsent }: DevicesScreenProps) {
  const load = useCallback(() => call(client.GET('/v1/me/sessions'), 200), [client]);
  const { state, reload, setData } = useLoad(load);
  const { sending, run: send } = useSending();
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState<string | null>(null);

  if (state.status !== 'ready') {
    return <RequestState state={state} offlineHelp={messages.devices.offline} onRetry={reload} onConsent={onConsent} />;
  }
  const devices = state.data;
  const hasOthers = devices.some((device) => !device.current);

  const run = (action: () => Promise<string | null>) => send(async () => {
    setError(null);
    setError(await action().catch(() => messages.state.error));
  });

  /** Tira da lista só o que a API confirmou. */
  const remove = (request: Promise<Answer<unknown>>, keep: (device: Device) => boolean) => run(async () => {
    const answer = await request;
    // 404: a sessão já tinha acabado.
    if (!answer.ok && answer.refusal.status !== 404) return answer.refusal.failure === 'offline' ? messages.state.offline : messages.state.error;
    setData(devices.filter(keep));
    return null;
  });

  function end(device: Device) {
    if (device.current) {
      return run(async () => {
        const asked = await checkLeave();
        if (asked) setQuestion(asked);
        else await onEndCurrent(); // sem pendência: sai direto
        return null;
      });
    }
    const request = client.DELETE('/v1/me/sessions/{sessionId}', { params: { path: { sessionId: device.id } } });
    return remove(call(request, 204), ({ id }) => id !== device.id);
  }

  return (
    <Page>
      <Alert>{error}</Alert>
      {question ? (
        <LeaveQuestion
          question={question}
          busy={sending}
          onStay={() => {
            setQuestion(null);
            onStay();
          }}
          onLeave={() => void run(async () => {
            await onEndCurrent();
            return null;
          })}
        />
      ) : null}
      <View role="list">
        {devices.map((device) => (
          <View role="listitem" key={device.id} style={styles.device}>
            <View style={styles.info}>
              <Text style={styles.name}>{nameOf(device)}</Text>
              {device.current ? <Text style={styles.badge}>{messages.devices.current}</Text> : null}
              {device.deviceLabel ? <Text style={styles.detail}>{messages.devices.client[device.client]}</Text> : null}
              <Text style={styles.detail}>{messages.devices.lastUsed(formatDate(device.lastUsedAt), formatTime(device.lastUsedAt))}</Text>
            </View>
            <Button
              variant="secondary"
              label={messages.devices.end}
              accessibilityLabel={messages.devices.endLabel(device.current ? messages.devices.current.toLowerCase() : nameOf(device))}
              busy={sending}
              onPress={() => void end(device)}
            />
          </View>
        ))}
      </View>
      {hasOthers ? (
        <Button
          label={messages.devices.endOthers}
          busy={sending}
          onPress={() => void remove(call(client.DELETE('/v1/me/sessions'), 204), ({ current }) => current)}
        />
      ) : (
        <StateEmpty title={messages.devices.empty} />
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  device: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: theme.border },
  info: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600', color: theme.text },
  badge: { fontSize: 14, fontWeight: '600', color: theme.textMuted },
  detail: { fontSize: 14, color: theme.textMuted },
});
