import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Checkbox, Field } from '@/components/fields';
import { Alert, Notice, Page, Paragraph } from '@/components/page';
import { useSending } from '@/components/request';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { eraseBlock, type EraseFlow } from './erase-state';

const t = messages.privacy;

interface EraseScreenProps {
  flow: EraseFlow;
  online: boolean;
  /** Registros deste aparelho que ainda não foram enviados, lidos ao abrir a tela. */
  unsent: () => Promise<number>;
}

/**
 * "Apagar minha conta" (rota 101). Pede a senha e o aceite. Antes do pedido, avisa se há registro não enviado.
 * Depois do `202`, o fluxo apaga os dados do aparelho e a sessão; o aplicativo volta ao login.
 */
export function EraseScreen({ flow, online, unsent }: EraseScreenProps) {
  const [password, setPassword] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState<number | null>(null);
  const [waiting, setWaiting] = useState(0);
  const { sending, run } = useSending();
  // O envio parou na conferência. Quem sai da tela com a pergunta aberta religa o envio.
  const stopped = useRef(false);
  const stay = () => {
    if (!stopped.current) return;
    stopped.current = false;
    flow.stay();
  };
  useEffect(() => {
    const mark = stopped;
    return () => {
      if (!mark.current) return;
      mark.current = false;
      flow.stay();
    };
  }, [flow]);

  useEffect(() => {
    let alive = true;
    void unsent().then((n) => alive && setWaiting(n), () => undefined);
    return () => void (alive = false);
  }, [unsent]);

  const offline = online ? null : t.offlineReason(t.erase.offline);

  const send = async () => {
    const typed = password;
    setPassword(''); // a senha sai da tela antes da resposta
    setQuestion(null);
    stopped.current = false; // `erase` religa o envio quando a API recusa
    const failure = await flow.erase(typed);
    if (failure) setError(failure);
  };

  const submit = () => run(async () => {
    const block = eraseBlock({ online, password, understood });
    setError(block);
    if (block) return;
    stopped.current = true;
    const n = await flow.check();
    setWaiting(n);
    if (n > 0) return setQuestion(n);
    await send();
  });

  return (
    <Page>
      <Paragraph>{t.erase.erases}</Paragraph>
      <Paragraph>{t.erase.keeps}</Paragraph>
      <Paragraph>{t.erase.after}</Paragraph>
      {waiting > 0 ? <Notice>{t.erase.unsent(waiting)}</Notice> : null}
      <Field label={t.password} value={password} onChangeText={setPassword} secureTextEntry autoComplete="off" importantForAutofill="no" />
      <Checkbox label={t.erase.understand} text={t.erase.understand} checked={understood} onToggle={() => setUnderstood((on) => !on)} />
      {offline ? <Notice>{offline}</Notice> : null}
      <Alert>{error}</Alert>
      {question === null ? (
        <Button label={t.erase.submit} busyLabel={t.erase.submitting} busy={sending} disabled={!online} onPress={() => void submit()} />
      ) : (
        <View role="alertdialog" aria-label={t.erase.question(question)} style={styles.question}>
          <Text style={styles.text}>{t.erase.question(question)}</Text>
          <Button
            label={t.erase.stay} disabled={sending}
            onPress={() => {
              setQuestion(null);
              setPassword('');
              stay();
            }}
          />
          <Button variant="secondary" label={t.erase.go} busyLabel={t.erase.submitting} busy={sending} disabled={!online} onPress={() => void run(send)} />
        </View>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  question: { gap: 8, padding: 12, borderWidth: 2, borderColor: theme.danger, borderRadius: theme.radius.md },
  text: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22, color: theme.text },
});
