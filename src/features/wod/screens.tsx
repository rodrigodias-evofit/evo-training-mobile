import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Alert, LinkRow, Notice, Page, Section } from '@/components/page';
import { useLoad, type Answer } from '@/components/request';
import { RequestState } from '@/components/request-state';
import { StateEmpty, StateLoading } from '@/components/states';
import type { LocalStore } from '@/core/db/local-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { newId } from '@/core/id';
import { loadPack } from '@/core/sync/pack';
import { useSync } from '@/core/sync/sync-provider';
import { theme } from '@/core/theme';
import { downloadWeekPdf, fileSaver, PendingBadge } from '@/features/training';
import { BoardPanel } from './board-panel';
import { resultText, type ResultKind, type ResultValue } from './result-parse';
import { ResultForm } from './result-form';
import { WodCard, WodContent } from './wod-card';
import type { AthleteWod, WodApi } from './wod-api';
import { createWodRecorder } from './wod-recorder';
import { hasResult, newestFirst, NO_LOCAL, packWods, readLocal, resultView, type LocalWods, type ResultView } from './wod-store';

const t = messages.wod;

interface WodList {
  items: AthleteWod[];
  /** Verdadeiro quando a lista veio do pacote guardado, porque a API não respondeu. */
  offline: boolean;
}

/**
 * A lista vem da rota 83. Sem internet, vem da seção `wods` do pacote guardado no aparelho (HIST-ET-019).
 * `refresh` lê de novo sem trocar a tela por "Carregando": o formulário aberto não perde o que a pessoa digitou.
 */
function useWodList(api: WodApi) {
  const sync = useSync();
  const store = useStoreWhenReady(sync?.store ?? null);
  const load = useCallback(async (): Promise<Answer<WodList>> => {
    const answer = await api.list();
    if (answer.ok) return { ok: true, data: { items: newestFirst(answer.data), offline: false } };
    if (answer.refusal.failure !== 'offline') return answer;
    const ready = await store();
    const wods = ready ? packWods(await loadPack(ready).catch(() => null)) : null;
    return wods ? { ok: true, data: { items: wods, offline: true } } : answer;
  }, [api, store]);
  const { state, reload, setData } = useLoad(load);
  const refresh = useCallback(async () => {
    const answer = await load();
    if (answer.ok) setData(answer.data);
  }, [load, setData]);
  return { state, reload, refresh };
}

/** Espera até 2 s pelo banco local, que o envio marca logo depois da entrada. A lista sem internet só existe nele. */
const STORE_WAIT_MS = 2_000;
function useStoreWhenReady(current: LocalStore | null) {
  const latest = useRef(current);
  const waiting = useRef<((store: LocalStore) => void)[]>([]);
  useEffect(() => {
    latest.current = current;
    if (current) for (const resolve of waiting.current.splice(0)) resolve(current);
  }, [current]);
  return useCallback((): Promise<LocalStore | null> => {
    if (latest.current) return Promise.resolve(latest.current);
    return new Promise((resolve) => {
      waiting.current.push(resolve);
      setTimeout(() => resolve(latest.current), STORE_WAIT_MS);
    });
  }, []);
}

/** Resultados guardados no aparelho. Lê de novo a cada gravação e a cada envio (o resumo da fila muda). */
function useLocalWods(serverIds: string[]): LocalWods {
  const sync = useSync();
  const store = sync?.store;
  const summary = sync?.summary;
  const [local, setLocal] = useState<LocalWods>(NO_LOCAL);
  const key = serverIds.join(',');
  useEffect(() => {
    if (!store) return;
    let alive = true;
    void readLocal(store, key ? key.split(',') : []).then((value) => {
      if (alive) setLocal(value);
    }, () => undefined);
    return () => {
      alive = false;
    };
  }, [store, summary, key]);
  return local;
}

interface ListProps {
  api: WodApi;
  onOpen: (wodId: string) => void;
  onConsent: () => void;
  onOpenPending: () => void;
}

/** Aba "WOD": os WOD dos últimos 14 dias, do mais novo ao mais velho. Funciona sem internet com o pacote guardado. */
export function WodListScreen({ api, onOpen, onConsent, onOpenPending }: ListProps) {
  const { state, reload } = useWodList(api);
  const items = state.status === 'ready' ? state.data.items : [];
  const local = useLocalWods(items.flatMap((wod) => (wod.myResult ? [wod.myResult.id] : [])));
  if (state.status !== 'ready') return <RequestState state={state} offlineHelp={t.offline} onRetry={() => void reload()} onConsent={onConsent} />;
  return (
    <Page title={t.listTitle}>
      {state.data.offline ? <Notice>{t.offlineList}</Notice> : null}
      <PendingBadge onOpenPending={onOpenPending} />
      {items.length === 0 ? <StateEmpty title={t.empty} description={t.emptyHelp} action={{ label: messages.week.reload, onPress: () => void reload() }} /> : (
        <View role="list" style={{ gap: 12 }}>
          {items.map((wod) => (
            <View role="listitem" key={wod.id}>
              <WodCard wod={wod} recorded={hasResult(resultView(wod, local))} onOpen={() => onOpen(wod.id)} />
            </View>
          ))}
        </View>
      )}
    </Page>
  );
}

interface DetailProps {
  api: WodApi;
  wodId: string;
  onConsent: () => void;
  onOpenPending: () => void;
  onOpenSheet: () => void;
}

/** Detalhe do WOD: o treino, o resultado sem internet, o quadro e o PDF. */
export function WodDetailScreen({ api, wodId, onConsent, onOpenPending, onOpenSheet }: DetailProps) {
  const { state, reload, refresh } = useWodList(api);
  if (state.status !== 'ready') return <RequestState state={state} offlineHelp={t.offline} onRetry={() => void reload()} onConsent={onConsent} />;
  const wod = state.data.items.find((one) => one.id === wodId);
  if (!wod) return <StateEmpty title={t.gone} action={{ label: messages.week.reload, onPress: () => void reload() }} />;
  return <WodDetail key={wod.id} api={api} wod={wod} offline={state.data.offline} refresh={refresh} onOpenPending={onOpenPending} onOpenSheet={onOpenSheet} />;
}

function WodDetail({ api, wod, offline, refresh, onOpenPending, onOpenSheet }: {
  api: WodApi; wod: AthleteWod; offline: boolean; refresh: () => Promise<void>; onOpenPending: () => void; onOpenSheet: () => void;
}) {
  const sync = useSync();
  const local = useLocalWods(wod.myResult ? [wod.myResult.id] : []);
  const view = resultView(wod, local);
  const record = sync?.record;
  const store = sync?.store;
  const recorder = useMemo(() => (record && store ? createWodRecorder({ engine: { record }, store, now: Date.now, newId: () => newId() }) : null), [record, store]);
  const online = !offline && (sync?.online ?? true);
  const pending = sync?.summary.pending ?? 0;
  const drained = pending === 0;
  const pack = sync?.pack;

  // O resultado do servidor chega pela rota 83 ou pelo pacote seguinte. Lê de novo quando o envio termina,
  // quando chega pacote novo e quando aparece um `DUPLICATE_RESULT` sem o valor do servidor.
  const missingServer = view.conflict !== null && view.conflict.server === null ? view.conflict.seq : null;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void refresh();
  }, [refresh, pack, drained]);
  useEffect(() => {
    if (missingServer !== null) void refresh();
  }, [refresh, missingServer]);

  return (
    <Page>
      {offline ? <Notice>{t.offlineList}</Notice> : null}
      <PendingBadge onOpenPending={onOpenPending} />
      <WodContent wod={wod} />
      <Section title={t.resultTitle}>
        {recorder ? <ResultArea wod={wod} view={view} recorder={recorder} onOpenPending={onOpenPending} /> : <StateLoading />}
      </Section>
      <BoardPanel api={api} wodId={wod.id} refreshKey={`${online}:${pending}`} onOpenSheet={onOpenSheet} />
      <PdfDownload api={api} wodId={wod.id} ready={wod.pdf.status === 'ready'} online={online} />
    </Page>
  );
}

function ResultArea({ wod, view, recorder, onOpenPending }: {
  wod: AthleteWod; view: ResultView; recorder: ReturnType<typeof createWodRecorder>; onOpenPending: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const allowed = wod.allowedResultKinds as ResultKind[];
  const { shown, conflict, attention } = view;

  const act = async (fn: () => Promise<unknown>, done: string | null) => {
    setFailed(false);
    try {
      await fn();
      setNotice(done);
    } catch {
      setFailed(true);
    }
  };

  if (conflict) {
    return (
      <View style={styles.box}>
        <Alert>{t.duplicate}</Alert>
        <Text style={styles.text}>{t.duplicateLocal(resultText(conflict.local.data))}</Text>
        <Text style={styles.text}>{conflict.server ? t.duplicateServer(resultText(conflict.server)) : t.duplicateServerUnknown}</Text>
        <Button variant="secondary" label={t.keepServer} onPress={() => void act(() => recorder.keepServer(conflict), null)} />
        <Button label={t.useMine} disabled={!conflict.server} onPress={() => void act(() => recorder.useMine(conflict), t.saved)} />
        <Alert>{failed ? messages.state.error : null}</Alert>
      </View>
    );
  }
  if (attention) {
    return (
      <View style={styles.box}>
        <Alert>{t.attention(messages.training.reasons[attention.reason] ?? messages.training.reasons.servidor ?? '')}</Alert>
        <Text style={styles.text}>{t.attentionValue(resultText(attention.local.data))}</Text>
        <LinkRow label={messages.training.pendingTitle} onPress={onOpenPending} />
      </View>
    );
  }
  if (allowed.length === 0) return <Notice>{t.noResultKinds}</Notice>;
  if (shown && !editing) {
    return (
      <View style={styles.box}>
        <Text style={styles.strong}>{resultText(shown.value)}</Text>
        {notice ? <Notice>{notice}</Notice> : null}
        <Button variant="secondary" label={t.edit} onPress={() => {
          setNotice(null);
          setEditing(true);
        }} />
        <Button variant="secondary" label={t.remove} onPress={() => void act(() => recorder.remove(wod.id, shown), t.removed)} />
        <Alert>{failed ? messages.state.error : null}</Alert>
      </View>
    );
  }
  const save = async (value: ResultValue) => {
    await recorder.save(wod.id, value, editing ? shown : null);
    setEditing(false);
    setNotice(t.saved);
  };
  return (
    <View style={styles.box}>
      {notice ? <Notice>{notice}</Notice> : null}
      <ResultForm key={shown ? `${shown.id}:${shown.rev}` : 'new'} allowed={allowed} initial={editing ? shown?.value ?? null : null} onSave={save}
        onCancel={editing ? () => setEditing(false) : undefined} />
    </View>
  );
}

/** "Baixar PDF do treino": a mesma função do PDF da semana, com a rota 81. Precisa de internet e do PDF pronto. */
function PdfDownload({ api, wodId, ready, online }: { api: WodApi; wodId: string; ready: boolean; online: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const reason = !online ? t.pdfOffline : !ready ? messages.training.pdf.notReady : null;
  async function download() {
    setBusy(true);
    setMessage(null);
    const result = await downloadWeekPdf({ api: api.pdf, saver: fileSaver }, wodId).catch(() => ({ ok: false as const, message: messages.state.error }));
    setMessage(result.ok ? { ok: true, text: messages.training.pdf.saved } : { ok: false, text: result.message });
    setBusy(false);
  }
  return (
    <View style={styles.stack}>
      <Button variant="secondary" label={t.pdf} accessibilityLabel={reason ? `${t.pdf}. ${reason}` : t.pdf} disabled={reason !== null} busy={busy}
        onPress={() => void download()} />
      {reason ? <Notice>{reason}</Notice> : null}
      {message?.ok ? <Notice>{message.text}</Notice> : <Alert>{message?.text}</Alert>}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  stack: { gap: 8 },
  strong: { fontSize: 15, fontFamily: theme.font.semi, color: theme.text },
  text: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22, color: theme.text },
});
