import { GlassCard } from '@/components/ginga';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ApiClient } from '@/api/client';
import { Button } from '@/components/button';
import { EquipmentPicker } from '@/components/equipment-picker';
import { Toggle } from '@/components/fields';
import { Alert, LinkRow, Notice, Page, Paragraph } from '@/components/page';
import { call, refusalText, useLoad, useSending } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty } from '@/components/states';
import { messages } from '@/core/i18n/messages.pt-BR';
import { type } from '@/core/theme';

interface SheetScreenProps {
  client: ApiClient;
  onInjuries: () => void;
  onMarks: () => void;
  /** Lê o usuário de novo. Com termo pendente, o aplicativo leva à tela de termos. */
  onConsent: () => void;
}

export function SheetScreen({ client, onInjuries, onMarks, onConsent }: SheetScreenProps) {
  const load = useCallback(async () => {
    const [profile, meta] = await Promise.all([
      call(client.GET('/v1/athletes/{athleteId}/profile', { params: { path: { athleteId: 'me' } } }), 200), call(client.GET('/v1/catalog/meta'), 200),
    ]);
    if (!profile.ok) return profile;
    return meta.ok ? { ok: true as const, data: { profile: profile.data, equipment: meta.data.equipment } } : meta;
  }, [client]);
  const { state, reload, setData } = useLoad(load);
  const { sending, run } = useSending();
  /** Posição da chave enquanto a API não responde. */
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [equipmentError, setEquipmentError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.status !== 'ready') {
    return <RequestState state={state} offlineHelp={messages.sheet.offline} onRetry={reload} onConsent={onConsent} />;
  }
  const { profile, equipment } = state.data;
  const { goal, level, daysPerWeek, minutesPerSession } = profile;
  const nameOf = (code: string) => equipment.find((item) => item.code === code)?.namePt ?? code;
  const empty = !goal && !level && !daysPerWeek && !minutesPerSession;

  const saveEquipment = () => run(async () => {
    if (draft === null) return;
    setEquipmentError(null);
    const answer = await call(client.PUT('/v1/athletes/me/preferences', { body: { equipment: draft } }), 204);
    if (!answer.ok) return setEquipmentError(refusalText(answer.refusal, messages.equipment.failed));
    setData({ equipment, profile: { ...profile, equipment: draft, bodyweightOnly: draft.length === 0 } });
    setDraft(null);
    setSaved(true);
  });

  const toggleBoard = () => run(async () => {
    const showOnBoard = !profile.showOnBoard;
    setError(null);
    setWanted(showOnBoard);
    const answer = await call(client.PUT('/v1/athletes/me/preferences', { body: { showOnBoard } }), 204);
    if (answer.ok) setData({ equipment, profile: { ...profile, showOnBoard } });
    else setError(refusalText(answer.refusal, messages.sheet.boardNotSaved));
    setWanted(null);
  });

  return (
    <Page>
      {empty ? <StateEmpty title={messages.sheet.empty} description={messages.sheet.askCoach} /> : (
        <GlassCard>
          <Row label={messages.sheet.goal} value={goal && messages.sheet.goals[goal]} />
          <Row label={messages.sheet.level} value={level && messages.sheet.levels[level]} />
          <Row label={messages.sheet.days} value={daysPerWeek} />
          <Row label={messages.sheet.minutes} value={minutesPerSession} />
          <Paragraph>{messages.sheet.askCoach}</Paragraph>
        </GlassCard>
      )}
      <GlassCard>
        {draft === null ? (
          <>
            <Row label={messages.sheet.equipment} value={profile.bodyweightOnly ? messages.sheet.bodyweightOnly : profile.equipment.map(nameOf).join(', ')} />
            {saved ? <Notice>{messages.equipment.saved}</Notice> : null}
            <Button variant="secondary" label={messages.equipment.edit} disabled={sending}
              onPress={() => { setSaved(false); setDraft(profile.equipment); }} />
          </>
        ) : (
          <>
            <EquipmentPicker options={equipment} selected={draft} onChange={setDraft} busy={sending} />
            <Alert>{equipmentError}</Alert>
            <Button label={messages.equipment.save} busyLabel={messages.equipment.saving} busy={sending} onPress={() => void saveEquipment()} />
            <Button variant="link" label={messages.equipment.cancel} disabled={sending}
              onPress={() => { setDraft(null); setEquipmentError(null); }} />
          </>
        )}
      </GlassCard>
      <Toggle
        label={messages.sheet.board} states={messages.sheet.boardStates} on={wanted ?? profile.showOnBoard} busy={sending || draft !== null}
        onToggle={() => void toggleBoard()}
      />
      <Alert>{error}</Alert>
      <View>
        <LinkRow label={messages.sheet.injuries} onPress={onInjuries} />
        <LinkRow label={messages.sheet.marks} onPress={onMarks} />
      </View>
    </Page>
  );
}

const Row = ({ label, value }: { label: string; value: string | number | null }) => (
  <View>
    <Text style={styles.label}>{label}</Text>
    <Text style={styles.value}>{value ?? messages.sheet.unset}</Text>
  </View>
);

const styles = StyleSheet.create({
  label: type.label,
  value: type.name,
});
