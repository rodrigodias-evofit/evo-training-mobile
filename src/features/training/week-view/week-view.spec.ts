import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import { MemoryStore } from '@/core/db/memory-store';
import { messages } from '@/core/i18n/messages.pt-BR';
import { alerts, API, button, expectTouchTargets, isOff, itHasTheSixStates, press, refused } from '@/test/screen';
import { server } from '@/test/setup';
import { createWeekSource, READ_VERSION_KEY, WEEK_KEY, type CurrentWeek } from './api';
import { DayScreen, TodayScreen, WeekScreen } from './screens';
import { block, currentWeek, day, item, NO_WEEK, week } from './testing';
import { WAIT_WITH_COPY_MS, WeekProvider } from './week-provider';

const PATH = '/v1/athletes/me/weeks/current';
const A = 'aluno-a';
const B = 'aluno-b';
const t = messages.week;

let client: ApiClient;
let store: MemoryStore;
let session: string | null;
const isCurrentUser = (userId: string) => session === userId;
const onConsent = vi.fn();
const onOpenDay = vi.fn();

const forUser = (child: ReactElement, userId: string) => createElement(WeekProvider, { client, store, userId, isCurrentUser }, child);
const todayScreen = (userId = A) => forUser(createElement(TodayScreen, { onConsent }), userId);
const weekScreen = (userId = A) => forUser(createElement(WeekScreen, { onConsent, onOpenDay }), userId);
const dayScreen = (dayIndex: number, which: 'current' | 'next' = 'current') => forUser(createElement(DayScreen, { onConsent, dayIndex, which }), A);

const answer = (data: CurrentWeek) => server.use(http.get(API + PATH, () => HttpResponse.json(data)));
const answerMarks = (marks: object[]) => server.use(http.get(`${API}/v1/athletes/me/marks`, () => HttpResponse.json({ marks })));
const offline = () => server.use(http.get(API + PATH, () => HttpResponse.error()));
const heading = (name: string) => screen.findByRole('heading', { name });
const backToApp = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));
/** Troca a sessão e o banco, na ordem do `AuthService`. */
async function signIn(userId: string) {
  session = null;
  await store.open(userId);
  session = userId;
}

beforeEach(async () => {
  vi.resetAllMocks();
  client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
  store = new MemoryStore();
  await signIn(A);
});
afterEach(() => vi.useRealTimers());

describe.each<[string, () => ReactElement]>([['Hoje', () => todayScreen()], ['Semana', () => weekScreen()]])('os seis estados da aba "%s"', (tab, makeScreen) => {
  itHasTheSixStates({
    path: PATH, makeScreen, onConsent, offlineHelp: t.offline,
    empty: { body: NO_WEEK, text: 'Nenhuma semana publicada.' },
    full: { body: currentWeek(), text: tab === 'Hoje' ? 'Quarta-feira, 9 de janeiro' : 'Dia 3: quarta-feira, 09/01/2030' },
  });
});

describe('o dia de hoje', () => {
  const badge = () => screen.queryByText('Hoje', { selector: ':not([role=heading])' })?.parentElement ?? null;

  it('o selo segue a resposta da API, mesmo quando o relógio do aparelho diz outro dia', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-11T12:00:00Z') }); // no relógio, é o dia 5
    answer(currentWeek());
    render(weekScreen());
    await heading('Dia 3: quarta-feira, 09/01/2030');
    expect(within(badge()!).getByRole('heading', { name: 'Dia 3: quarta-feira, 09/01/2030' })).toBeTruthy();
    expect(screen.getAllByText('Hoje')).toHaveLength(1);
    cleanup();

    render(todayScreen());
    expect(await heading('Dia 3: quarta-feira, 09/01/2030')).toBeTruthy();
    expect(screen.queryByText(/Dia 5/)).toBeNull();
  });

  it('o dia vira com a tela aberta: a próxima leitura corrige', async () => {
    answer(currentWeek({ todayDayIndex: 1, today: '2030-01-07' }));
    render(weekScreen());
    await heading('Dia 1: segunda-feira, 07/01/2030');
    expect(badge()?.textContent).toContain('Dia 1');
    answer(currentWeek());
    await backToApp();
    await waitFor(() => expect(badge()?.textContent).toContain('Dia 3'));
    expect(screen.getAllByText('Hoje')).toHaveLength(1);
  });

  it('na aba "Semana", hoje vem primeiro, e os 7 dias aparecem uma vez', async () => {
    answer(currentWeek());
    render(weekScreen());
    await heading('Dia 3: quarta-feira, 09/01/2030');
    const days = screen.getAllByRole('heading').map((element) => element.textContent!).filter((text) => text.startsWith('Dia '));
    expect(days).toEqual([
      'Dia 3: quarta-feira, 09/01/2030', 'Dia 1: segunda-feira, 07/01/2030', 'Dia 2', 'Dia 4', 'Dia 5: sexta-feira, 11/01/2030', 'Dia 6', 'Dia 7',
    ]);
    expect(screen.getAllByText(t.noWorkout)).toHaveLength(4);
  });

  it('sem treino hoje: diz isso e mostra o próximo dia com treino', async () => {
    answer(currentWeek({ today: '2030-01-10', todayDayIndex: 4 }));
    render(todayScreen());
    expect(await screen.findByText('Hoje não há treino na sua semana.')).toBeTruthy();
    expect(await heading('Dia 5: sexta-feira, 11/01/2030')).toBeTruthy();
    expect(badge()).toBeNull();
  });

  it('hoje sem treino na aba "Semana" também recebe o selo', async () => {
    answer(currentWeek({ today: '2030-01-10', todayDayIndex: 4 }));
    render(weekScreen());
    await heading('Dia 4: quinta-feira, 10/01/2030');
    expect(badge()?.textContent).toContain(t.noWorkout);
  });

  it('depois do último treino, mostra o primeiro da próxima semana ou diz que ela não foi publicada', async () => {
    const next = week({ startDate: '2030-01-14', days: [day(2, {}, 14)] });
    answer(currentWeek({ today: '2030-01-13', todayDayIndex: 7, next }));
    render(todayScreen());
    expect(await heading('Dia 2: terça-feira, 15/01/2030')).toBeTruthy();
    cleanup();

    answer(currentWeek({ today: '2030-01-13', todayDayIndex: 7 }));
    render(todayScreen());
    expect(await screen.findByText(t.noNext)).toBeTruthy();
    cleanup();

    answer(currentWeek({ today: '2030-01-20', todayDayIndex: null }));
    render(todayScreen());
    expect(await screen.findByText('A semana publicada já terminou.')).toBeTruthy();
    expect(screen.queryByText(/Dia \d/)).toBeNull();
    cleanup();

    answer(currentWeek({ current: null, todayDayIndex: null, next }));
    render(todayScreen());
    expect(await screen.findByText('A sua semana ainda não começou.')).toBeTruthy();
    expect(await heading('Dia 2: terça-feira, 15/01/2030')).toBeTruthy();
  });
});

describe('o que cada item mostra', () => {
  const full = currentWeek({
    current: week({
      intent: 'readaptacao',
      days: [day(3, {
        parts: 2,
        blocks: [
          block({ part: 2, position: 0, kind: 'metcon', title: 'Final', format: 'amrap', formatParams: { minutes: 12 }, items: [item({ exerciseName: 'Remo', calories: 15, sets: null, reps: null })] }),
          block({ position: 1, description: 'Descanse 2 minutos entre as séries.', items: [
            item({ position: 1, exerciseName: 'Remada', reps: 8, perSide: true, loadKind: 'pct_1rm', loadValue: 75, note: 'Cotovelo perto do corpo.' }),
            item({ position: 0, exerciseName: 'Supino', exerciseId: 'sem-marca', loadKind: 'pct_1rm', loadValue: 80, videoQuery: null }),
          ] }),
          block({ position: 0, kind: 'warmup', items: [item({ exerciseName: 'Corrida', sets: null, reps: null, distanceM: 400 })] }),
        ],
      })],
    }),
  });
  const marks = [{ exerciseId: item().exerciseId, exerciseNamePt: 'Remada', oneRmKg: 100, measuredOn: '2030-01-01', source: 'tested' }];

  it('o dia completo mostra tudo, na ordem do treino', async () => {
    answer(full);
    answerMarks(marks);
    render(dayScreen(3));
    await heading('Parte 1');
    const names = screen.getAllByRole('listitem').map((element) => within(element).getByText(/^(Corrida|Supino|Remada|Remo)$/).textContent);
    expect(names).toEqual(['Corrida', 'Supino', 'Remada', 'Remo']);
    for (const text of ['Aquecimento', 'Força', 'Parte 2', 'Final', 'Condicionamento', 'AMRAP 12', 'Faça o máximo de rodadas em 12 minutos.',
      'Descanse 2 minutos entre as séries.', '400 m', '15 calorias', '3 séries de 8 repetições por lado', 'Nota do treinador: Cotovelo perto do corpo.']) {
      expect(screen.getByText(text), text).toBeTruthy();
    }
    expect(await screen.findByText('Carga: 75% do seu 1RM. A sua marca de 1RM neste exercício é 100 kg.')).toBeTruthy();
    expect(screen.getByText(/^Carga: 80% do seu 1RM\..*Você ainda não tem marca/)).toBeTruthy();
    expectTouchTargets();
  });

  it('sem resposta das marcas, o percentual ainda diz o que fazer', async () => {
    answer(full);
    server.use(http.get(`${API}/v1/athletes/me/marks`, () => refused(500, 'INTERNAL')));
    render(dayScreen(3));
    expect(await screen.findAllByText(/Se você ainda não tem marca de 1RM neste exercício, combine a carga com o seu treinador\.$/)).toHaveLength(2);
  });

  it('a lista da semana abre o dia completo', async () => {
    answer({ ...full, next: week({ startDate: '2030-01-14', days: [day(1, {}, 14)] }) });
    answerMarks(marks);
    render(weekScreen());
    press(await screen.findByRole('link', { name: 'Abrir o dia 3' }));
    expect(onOpenDay).toHaveBeenCalledWith(3, 'current');
    press(screen.getByRole('link', { name: 'Abrir o dia 1 da próxima semana' }));
    expect(onOpenDay).toHaveBeenCalledWith(1, 'next');
    expect(screen.queryByText(/Nota do treinador/)).toBeNull();
    expectTouchTargets();
  });

  it('readaptação aparece como "Retorno gradual"; a tela não fala de lesão nem mostra código', async () => {
    answer(full);
    answerMarks(marks);
    render(weekScreen());
    expect(await screen.findByText('Objetivo da semana: Retorno gradual')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/readapta|les[ãõ]|\bdor\b|metcon|pct_1rm|\bIA\b/i);
  });

  it('dia sem treino ou fora da semana mostra o vazio', async () => {
    answer(currentWeek());
    render(dayScreen(2));
    expect(await screen.findByText(t.noWorkout)).toBeTruthy();
    cleanup();
    render(dayScreen(3, 'next'));
    expect(await screen.findByText(t.noWorkout)).toBeTruthy();
  });

  it('o vídeo abre fora do aplicativo com a consulta da API; sem consulta não há link', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    answer(full);
    answerMarks(marks);
    render(dayScreen(3));
    press(await screen.findByRole('link', { name: 'Ver vídeo de Remada. Abre fora do aplicativo.' }));
    expect(open).toHaveBeenCalledWith('https://www.youtube.com/results?search_query=agachamento%20execucao', '_blank', 'noopener');
    expect(screen.queryByRole('link', { name: /Supino/ })).toBeNull();
    open.mockImplementation(() => {
      throw new Error('bloqueado');
    });
    press(screen.getByRole('link', { name: 'Ver vídeo de Remo. Abre fora do aplicativo.' }));
    await waitFor(() => expect(alerts()).toEqual([t.videoFailed]));
  });
});

describe('aviso de semana republicada', () => {
  const summary = 'Subiu: 1 · Desceu: 0 · Trocado: 0 · Adicionado: 0 · Removido: 0\nDia 3: Agachamento (subiu)';
  const republished = (versionId = '00000000-0000-7000-8000-000000000802') =>
    currentWeek({ republished: true, current: week({ versionNo: 2, versionId, changeSummary: summary }) });
  const notice = () => screen.queryByText(t.republished);

  it('mostra o resumo, some quando o aluno confirma e não volta na mesma versão', async () => {
    answer(republished());
    render(todayScreen());
    expect(await screen.findByText(t.republished)).toBeTruthy();
    expect(screen.getByText(/Dia 3: Agachamento \(subiu\)/)).toBeTruthy();
    expectTouchTargets();
    press(button(t.republishedRead));
    expect(notice()).toBeNull();
    await waitFor(async () => expect(await store.get(READ_VERSION_KEY)).toBe(republished().current!.versionId)); // só o identificador
    cleanup();

    render(weekScreen());
    await heading('Dia 3: quarta-feira, 09/01/2030');
    expect(notice()).toBeNull();
    cleanup();

    answer(republished('00000000-0000-7000-8000-000000000803'));
    render(weekScreen());
    expect(await screen.findByText(t.republished)).toBeTruthy();
  });

  it('não aparece quando a API diz que a semana não foi republicada', async () => {
    answer({ ...republished(), republished: false });
    render(todayScreen());
    await heading('Dia 3: quarta-feira, 09/01/2030');
    expect(notice()).toBeNull();
  });

  it('a leitura de um aluno não vale para outro no mesmo aparelho', async () => {
    answer(republished());
    const view = render(todayScreen(A));
    press(await screen.findByRole('button', { name: t.republishedRead }));
    await waitFor(async () => expect(await store.get(READ_VERSION_KEY)).not.toBeNull());

    await signIn(B);
    view.rerender(todayScreen(B));
    expect(await screen.findByText(t.republished)).toBeTruthy();
    view.unmount();

    await signIn(A);
    render(todayScreen(A));
    await heading('Dia 3: quarta-feira, 09/01/2030');
    expect(notice()).toBeNull();
  });

  it('uma confirmação ou uma resposta atrasada de um aluno não entra no banco de outro', async () => {
    const source = createWeekSource({ client, store, userId: A, isCurrentUser });
    await signIn(B);
    await source.markRead(republished().current!.versionId);
    await source.saveCopy(republished());
    expect(await store.get(READ_VERSION_KEY)).toBeNull();
    expect(await store.get(WEEK_KEY)).toBeNull();
    expect(await source.readVersion()).toBeNull();
  });
});

describe('troca de aluno no mesmo aparelho', () => {
  it('a semana do anterior some no mesmo instante, e a cópia dele não é lida', async () => {
    answer(currentWeek());
    const view = render(todayScreen(A));
    await heading('Dia 3: quarta-feira, 09/01/2030');
    await waitFor(async () => expect(await store.get(WEEK_KEY)).not.toBeNull());

    await signIn(B);
    server.use(http.get(API + PATH, () => new Promise<never>(() => undefined)));
    view.rerender(todayScreen(B));
    expect(screen.queryByText(/Dia \d/)).toBeNull(); // sem esperar nada
    expect(screen.getByText(messages.state.loading)).toBeTruthy();
    cleanup();

    offline();
    render(todayScreen(B));
    expect(await screen.findByText(t.offline)).toBeTruthy();
    expect(screen.queryByText(/Dia \d/)).toBeNull();
  });

  it('a cópia diz de quem é: mesmo no banco errado, ela não aparece', async () => {
    await store.put(WEEK_KEY, JSON.stringify({ format: 1, userId: B, week: currentWeek() }));
    expect(await createWeekSource({ client, store, userId: A, isCurrentUser }).readCopy()).toBeNull();
  });
});

describe('a semana já baixada', () => {
  const download = async () => {
    answer(currentWeek());
    render(todayScreen());
    await heading('Dia 3: quarta-feira, 09/01/2030');
    await waitFor(async () => expect(await store.get(WEEK_KEY)).not.toBeNull());
    cleanup();
  };

  it('sem internet, continua visível, diz o dia da leitura e desliga o vídeo', async () => {
    await download();
    offline();
    render(todayScreen());
    expect(await heading('Dia 3: quarta-feira, 09/01/2030')).toBeTruthy();
    expect(screen.getByText('Você está sem internet. O treino continua. O vídeo precisa de internet.')).toBeTruthy();
    expect(screen.getByText(/leitura feita em 09\/01\/2030/)).toBeTruthy();
    expect(isOff(screen.getByRole('link', { name: 'O vídeo precisa de internet: Agachamento' }))).toBe(true);

    answer(currentWeek({ todayDayIndex: 5, today: '2030-01-11' }));
    press(button(messages.state.retry));
    expect(await heading('Dia 5: sexta-feira, 11/01/2030')).toBeTruthy();
    expect(screen.queryByText(/leitura feita em/)).toBeNull();
    expect(isOff(screen.getByRole('link', { name: 'Ver vídeo de Agachamento. Abre fora do aplicativo.' }))).toBe(false);
  });

  it('a internet cai com a tela aberta: a semana fica e a tela avisa', async () => {
    answer(currentWeek());
    render(todayScreen());
    await heading('Dia 3: quarta-feira, 09/01/2030');
    server.use(http.get(API + PATH, () => refused(500, 'INTERNAL')));
    await backToApp();
    expect(await screen.findByText('Não foi possível atualizar a semana.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Dia 3: quarta-feira, 09/01/2030' })).toBeTruthy();
  });

  it('com a rede lenta, a cópia aparece antes da resposta, e a resposta a troca', async () => {
    await download();
    vi.useFakeTimers();
    let release = (_: Response) => undefined as void;
    server.use(http.get(API + PATH, () => new Promise<Response>((resolve) => {
      release = resolve;
    })));
    render(todayScreen());
    await act(() => vi.advanceTimersByTimeAsync(WAIT_WITH_COPY_MS - 1));
    expect(screen.getByText(messages.state.loading)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(screen.getByRole('heading', { name: 'Dia 3: quarta-feira, 09/01/2030' })).toBeTruthy();
    expect(screen.getByText('Atualizando a semana…')).toBeTruthy();
    vi.useRealTimers();
    release(HttpResponse.json(currentWeek({ todayDayIndex: 5, today: '2030-01-11' })));
    expect(await heading('Dia 5: sexta-feira, 11/01/2030')).toBeTruthy();
    expect(screen.queryByText('Atualizando a semana…')).toBeNull();
  });

  it('sem acesso, a semana guardada não aparece', async () => {
    await download();
    server.use(http.get(API + PATH, () => refused(403, 'FORBIDDEN')));
    render(todayScreen());
    expect((await screen.findByRole('alert')).textContent).toContain(messages.state.forbidden);
    expect(screen.queryByText(/Dia \d/)).toBeNull();
  });

  it('cópia estragada ou de outro formato é ignorada', async () => {
    offline();
    for (const bad of ['{', 'null', JSON.stringify({ format: 99, userId: A, week: currentWeek() })]) {
      await store.put(WEEK_KEY, bad);
      render(todayScreen());
      expect(await screen.findByText(t.offline), bad).toBeTruthy();
      cleanup();
    }
  });
});
