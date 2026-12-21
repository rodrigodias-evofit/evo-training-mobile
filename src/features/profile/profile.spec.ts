import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type ApiClient } from '@/api/client';
import type { components } from '@/api/schema';
import { formatDay } from '@/core/i18n/format';
import { todayInBrasilia } from '@/core/i18n/input';
import { messages } from '@/core/i18n/messages.pt-BR';
import { alerts, API, button, expectTouchTargets, isChecked, isOff, itHasTheSixStates, noContent, press, radio, refused, type } from '@/test/screen';
import { server } from '@/test/setup';
import { InjuriesScreen } from './injuries-screen';
import { MarksScreen } from './marks-screen';
import { SheetScreen } from './sheet-screen';

type Profile = components['schemas']['AthleteProfile'];
type Injury = components['schemas']['AthleteInjury'];
type Mark = components['schemas']['AthleteMark'];

const uuid = (n: number) => `00000000-0000-7000-8000-00000000000${n}`;
const PROFILE = '/v1/athletes/me/profile';
const PREFERENCES = '/v1/athletes/me/preferences';
const INJURIES = '/v1/athletes/me/injuries';
const MARKS = '/v1/athletes/me/marks';
const EXERCISES = '/v1/catalog/exercises';
const { sheet, injuries: words, marks: text, dates } = messages;
const TODAY = todayInBrasilia();

const META = {
  equipment: [{ code: 'barbell', namePt: 'Barra' }, { code: 'dumbbell', namePt: 'Halter' }], patterns: [{ code: 'overhead_press', namePt: 'Empurrar acima da cabeça' }],
};
const profile = (change: Partial<Profile> = {}): Profile => ({
  athleteId: uuid(1), goal: 'strength', level: 'intermediate', daysPerWeek: 4, minutesPerSession: 60, showOnBoard: false,
  equipment: ['barbell', 'dumbbell'], complete: true, missing: [], bodyweightOnly: false, ...change,
});
const EMPTY = profile({
  goal: null, level: null, daysPerWeek: null, minutesPerSession: null, equipment: [], complete: false, bodyweightOnly: true,
  missing: ['goal', 'level', 'daysPerWeek', 'minutesPerSession'],
});
const injury = (n: number, change: Partial<Injury> = {}): Injury => ({
  id: uuid(n), region: 'shoulder', patternCode: 'overhead_press', note: null, status: 'active', startedOn: '2026-12-01', closedOn: null, recordedBy: uuid(1), ...change,
});
const mark = (change: Partial<Mark> = {}): Mark => ({ exerciseId: uuid(1), exerciseNamePt: 'Agachamento', oneRmKg: 100, measuredOn: '2026-12-01', source: 'tested', ...change });

let client: ApiClient;
const onConsent = vi.fn();
const onInjuries = vi.fn();
const onMarks = vi.fn();
const sheetScreen = () => createElement(SheetScreen, { client, onInjuries, onMarks, onConsent });
const injuriesScreen = (visit = 0) => createElement(InjuriesScreen, { client, visit, onConsent });
const marksScreen = () => createElement(MarksScreen, { client, onConsent });
const get = (path: string, body: object) => server.use(http.get(API + path, () => HttpResponse.json(body)));

beforeEach(() => {
  vi.resetAllMocks();
  client = createApiClient({ baseUrl: API, getToken: async () => 'token-de-teste' });
  get('/v1/catalog/meta', META);
});
afterEach(() => void vi.restoreAllMocks());

describe('os seis estados da ficha', () => itHasTheSixStates({
  path: PROFILE, makeScreen: sheetScreen, offlineHelp: sheet.offline, onConsent, empty: { body: EMPTY, text: sheet.empty }, full: { body: profile(), text: 'Força' },
}));
describe('os seis estados das lesões', () => itHasTheSixStates({
  path: INJURIES, makeScreen: injuriesScreen, offlineHelp: words.offline, onConsent, consent: messages.consentHealth.missing,
  empty: { body: { injuries: [], hiddenByConsent: false }, text: words.empty }, full: { body: { injuries: [injury(1)], hiddenByConsent: false }, text: 'Ombro' },
}));
describe('os seis estados das marcas', () => itHasTheSixStates({
  path: MARKS, makeScreen: marksScreen, offlineHelp: text.offline, onConsent, empty: { body: { marks: [] }, text: text.empty }, full: { body: { marks: [mark()] }, text: '100 kg' },
}));

describe('ficha', () => {
  const board = () => screen.getByRole('switch', { name: sheet.board });
  const open = async (body = profile()) => {
    get(PROFILE, body);
    render(sheetScreen());
    await screen.findByRole('switch');
  };

  it('mostra os dados definidos pelo treinador com os nomes em português', async () => {
    await open(profile({ level: null }));
    for (const value of ['Força', sheet.unset, '4', '60', 'Barra, Halter', sheet.askCoach]) expect(screen.getByText(value)).toBeTruthy();
    expect(document.querySelectorAll('input')).toHaveLength(0);
    expectTouchTargets();
    press(screen.getByRole('link', { name: sheet.injuries }));
    press(screen.getByRole('link', { name: sheet.marks }));
    expect(onInjuries).toHaveBeenCalledOnce();
    expect(onMarks).toHaveBeenCalledOnce();
  });

  it('salva os equipamentos mesmo com a ficha vazia e mantém a escolha ao falhar', async () => {
    const sent: unknown[] = [];
    server.use(http.put(API + PREFERENCES, async ({ request }) => {
      sent.push(await request.json());
      return sent.length === 1 ? HttpResponse.error() : noContent();
    }));
    await open(EMPTY);
    const m = messages.equipment;
    press(button(m.edit));
    const box = (name: string) => screen.getByRole('checkbox', { name });
    expect(isChecked(box(m.none))).toBe(true);
    press(box('Barra'));
    expect(isChecked(box(m.none))).toBe(false);
    press(button(m.save));
    await screen.findByRole('alert');
    expect(isChecked(box('Barra'))).toBe(true);
    press(button(m.save));
    await screen.findByText(m.saved);
    expect(sent).toEqual([{ equipment: ['barbell'] }, { equipment: ['barbell'] }]);
    press(button(m.edit));
    press(box(m.none));
    expect(isChecked(box('Barra'))).toBe(false);
    press(button(m.cancel));
    expect(screen.getByText('Barra')).toBeTruthy();
    expect(sent).toHaveLength(2);
  });

  it('a chave do quadro vem desligada e liga quando a API confirma', async () => {
    const sent: unknown[] = [];
    server.use(http.put(API + PREFERENCES, async ({ request }) => {
      sent.push(await request.json());
      return noContent();
    }));
    await open(EMPTY);
    expect(isChecked(board())).toBe(false);
    press(board());
    await waitFor(() => expect(isOff(board())).toBe(false));
    expect(isChecked(board())).toBe(true);
    // L-125: o Pressable do react-native-web aplica `disabled` e `onPress` num efeito; sem esperar, o segundo toque pode cair no botão ainda ocupado.
    await act(async () => {});
    press(board());
    // A chave mostra o pedido na hora (ocupada) e só sai de ocupada quando a API responde: espera as duas coisas, como no primeiro toque.
    await waitFor(() => expect(isOff(board())).toBe(false));
    expect(isChecked(board())).toBe(false);
    await waitFor(() => expect(sent).toEqual([{ showOnBoard: true }, { showOnBoard: false }]));
  });

  it.each([[false], [true]])('sem rede, a chave volta ao estado anterior (%s) e a tela diz o motivo', async (before) => {
    let fail = () => undefined as void;
    server.use(http.put(API + PREFERENCES, async () => {
      await new Promise<void>((resolve) => {
        fail = resolve;
      });
      return HttpResponse.error();
    }));
    await open(profile({ showOnBoard: before }));
    press(board());
    await waitFor(() => expect(isOff(board())).toBe(true));
    expect(isChecked(board())).toBe(!before);
    await waitFor(() => {
      fail();
      expect(alerts()).toEqual([`${messages.state.offline} ${sheet.boardNotSaved}`]);
    });
    expect(isChecked(board())).toBe(before);
  });
});

describe('lesões', () => {
  const NOTE = 'Sentinela de nota: dói ao levantar o braço';
  const open = async (list: Injury[] = [], hiddenByConsent = false) => {
    get(INJURIES, { injuries: list, hiddenByConsent });
    const view = render(injuriesScreen());
    await screen.findByText(words.doctor);
    return view;
  };
  const fill = () => {
    press(button(words.add));
    press(radio('Ombro'));
    type(words.note, NOTE);
  };

  it('mostra região, movimento, datas e estado; só a ativa pode ser encerrada', async () => {
    await open([injury(1), injury(2, { region: 'knee', patternCode: null, status: 'closed', closedOn: '2026-12-10', note: 'Nota de teste' })]);
    const [first, second] = screen.getAllByRole('listitem');
    for (const value of ['Ombro', words.active, 'Empurrar acima da cabeça', 'Início em 01/12/2026']) expect(within(first!).getByText(value)).toBeTruthy();
    for (const value of ['Joelho', words.closed, 'Encerrada em 10/12/2026', 'Nota de teste']) expect(within(second!).getByText(value)).toBeTruthy();
    expect(within(first!).getByRole('button', { name: 'Encerrar lesão: Ombro, início em 01/12/2026' })).toBeTruthy();
    expect(within(second!).queryByRole('button')).toBeNull();
    expectTouchTargets();
  });

  it('sem a autorização: lista vazia, "Nova lesão" desativado, nenhum "Encerrar" e as três ações', async () => {
    await open([injury(1)], true); // mesmo que viesse uma lesão, a tela não a mostra
    expect(screen.getByText(words.hidden)).toBeTruthy();
    expect(screen.queryByText('Ombro')).toBeNull();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByText(words.empty)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Encerrar/ })).toBeNull();
    expect(isOff(button(words.add))).toBe(true);
    press(button(words.add));
    expect(screen.queryByRole('radiogroup')).toBeNull();
    for (const name of [words.export, words.erase]) {
      press(button(name));
      expect(screen.getByText(words.soon)).toBeTruthy();
    }
    expect(onConsent).not.toHaveBeenCalled();
    press(button(words.activate));
    expect(onConsent).toHaveBeenCalledOnce();
    expectTouchTargets();
  });

  it('a região é obrigatória e a data precisa existir; o formulário mostra hoje', async () => {
    const post = vi.fn();
    server.use(http.post(API + INJURIES, post));
    await open();
    press(button(words.add));
    expect(screen.getByLabelText<HTMLInputElement>(words.startedOn).value).toBe(formatDay(TODAY));
    expect(screen.getAllByRole('radio').filter(isChecked)).toEqual([radio(words.noPattern)]);
    expectTouchTargets();
    type(words.startedOn, '31022026');
    press(button(words.save));
    await waitFor(() => expect(alerts()).toEqual([words.regionRequired, dates.invalid]));
    expect(post).not.toHaveBeenCalled();
  });

  it('salva, lê a lista de novo, e avisa sobre a região "Outra"', async () => {
    const sent: unknown[] = [];
    server.use(http.post(API + INJURIES, async ({ request }) => {
      sent.push(await request.json());
      get(INJURIES, { injuries: [injury(1, { region: 'other' })], hiddenByConsent: false });
      return HttpResponse.json(injury(1, { region: 'other' }), { status: 201 });
    }));
    await open();
    press(button(words.add));
    press(radio('Outra'));
    expect(screen.getByText(words.otherHelp)).toBeTruthy();
    press(radio('Empurrar acima da cabeça'));
    type(words.startedOn, '01122026');
    press(button(words.save));
    expect(await screen.findByText('Início em 01/12/2026')).toBeTruthy();
    expect(sent).toEqual([{ region: 'other', patternCode: 'overhead_press', startedOn: '2026-12-01' }]);
    expect(button(words.add)).toBeTruthy();
  });

  it('CONSENT_REQUIRED ao salvar mostra o cartão, e o texto digitado continua até na volta para a tela', async () => {
    const post = vi.fn(() => refused(403, 'CONSENT_REQUIRED', [{ kinds: ['health'] }]));
    server.use(http.post(API + INJURIES, post));
    const view = await open([injury(1, { region: 'knee' })]);
    fill();
    press(button(words.save));
    expect(await screen.findByText(words.hidden)).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByLabelText<HTMLTextAreaElement>(words.note).value).toBe(NOTE);
    expect(isOff(button(words.save))).toBe(true);

    get(INJURIES, { injuries: [], hiddenByConsent: false });
    view.rerender(injuriesScreen(1)); // o aluno ativou a autorização na outra tela e voltou
    await waitFor(() => expect(screen.queryByText(words.hidden)).toBeNull());
    expect(screen.getByLabelText<HTMLTextAreaElement>(words.note).value).toBe(NOTE);
    expect(isChecked(radio('Ombro'))).toBe(true);
    expect(isOff(button(words.save))).toBe(false);
  });

  it.each([
    ['lesão repetida', () => refused(409, 'CONFLICT'), words.conflict],
    ['sem internet', () => HttpResponse.error(), `${messages.state.offline} ${words.notSaved}`],
    ['data futura', () => refused(422, 'VALIDATION_FAILED'), dates.future],
  ])('%s: mostra o motivo e mantém o texto', async (_, response, expected) => {
    server.use(http.post(API + INJURIES, response));
    await open();
    fill();
    type(words.startedOn, '01012099');
    press(button(words.save));
    await waitFor(() => expect(alerts()).toEqual([expected]));
    expect(screen.getByLabelText<HTMLTextAreaElement>(words.note).value).toBe(NOTE);
  });

  it('encerra pela API e lê a lista de novo; falha mantém a lesão ativa', async () => {
    const end = 'Encerrar lesão: Ombro, início em 01/12/2026';
    const sent: unknown[] = [];
    await open([injury(1)]);
    server.use(http.patch(`${API}${INJURIES}/${uuid(1)}`, () => HttpResponse.error()));
    press(button(end));
    expect(alerts()).toEqual([words.endAsk]); // um toque só pergunta: nada foi enviado ainda
    press(button(words.endNo));
    expect(alerts()).toEqual([]);
    press(button(end));
    press(button(words.endYes));
    await waitFor(() => expect(alerts()).toEqual([`${messages.state.offline} ${words.notEnded}`]));
    expect(screen.getByText(words.active)).toBeTruthy();

    server.use(http.patch(`${API}${INJURIES}/${uuid(1)}`, async ({ request }) => {
      sent.push(await request.json());
      const closed = injury(1, { status: 'closed', closedOn: '2026-12-17' });
      get(INJURIES, { injuries: [closed], hiddenByConsent: false });
      return HttpResponse.json(closed);
    }));
    press(button(end));
    expect(sent).toEqual([]);
    press(button(words.endYes));
    expect(await screen.findByText(words.until('17/12/2026'))).toBeTruthy();
    expect(sent).toEqual([{ status: 'closed' }]);
    expect(alerts()).toEqual([]);
  });

  it.each([[404, 'NOT_FOUND'], [422, 'VALIDATION_FAILED']])('encerrar uma lesão que já mudou (%s) atualiza a lista', async (status, code) => {
    await open([injury(1)]);
    get(INJURIES, { injuries: [], hiddenByConsent: false });
    server.use(http.patch(`${API}${INJURIES}/${uuid(1)}`, () => refused(status, code)));
    press(screen.getByRole('button', { name: /^Encerrar/ }));
    press(button(words.endYes));
    expect(await screen.findByText(words.empty)).toBeTruthy();
    expect(alerts()).toEqual([words.listChanged]);
  });

  it('a lesão e a nota não vão para o log, nem quando a API falha', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level));
    await open([injury(1, { note: `${NOTE} 2` })]);
    for (const response of [() => refused(500, 'INTERNAL'), () => HttpResponse.error(), () => new HttpResponse('<html></html>', { status: 201 })]) {
      server.use(http.post(API + INJURIES, response));
      if (screen.queryByRole('button', { name: words.add })) fill();
      press(button(words.save));
      await waitFor(() => expect(alerts()).toHaveLength(1));
      await waitFor(() => expect(isOff(button(words.save))).toBe(false));
    }
    const written = JSON.stringify(logs.flatMap((spy) => spy.mock.calls));
    expect(written).not.toContain('Sentinela');
    expect(written).not.toContain('shoulder');
  });
});

describe('marcas', () => {
  const exercise = { id: uuid(7), namePt: 'Supino' };
  const sent: { url: string; body: unknown }[] = [];
  const put = (response: () => Response) => server.use(http.put(`${API}${MARKS}/:exerciseId`, async ({ request }) => {
    sent.push({ url: new URL(request.url).pathname, body: await request.json() });
    return response();
  }));
  const body = (change: object = {}) => ({ oneRmKg: 82.5, measuredOn: TODAY, source: 'tested', ...change });

  /** Abre o formulário, busca e escolhe o exercício. */
  const openForm = async () => {
    sent.length = 0;
    get(MARKS, { marks: [mark()] });
    get(EXERCISES, { items: [exercise], nextCursor: null });
    render(marksScreen());
    press(await screen.findByRole('button', { name: text.add }));
    press(button(text.searchButton));
    press(await screen.findByRole('radio', { name: 'Supino' }));
  };

  it('lista a marca com vírgula, data e origem', async () => {
    get(MARKS, { marks: [mark(), mark({ exerciseId: uuid(2), exerciseNamePt: 'Terra', oneRmKg: 142.5, source: 'estimated' })] });
    render(marksScreen());
    expect(await screen.findByText('142,5 kg')).toBeTruthy();
    expect(screen.getByText('Testado em 01/12/2026')).toBeTruthy();
    expect(screen.getByText('Estimado em 01/12/2026')).toBeTruthy();
  });

  it('a busca pede só exercícios de força; diz quando não acha e quando há mais', async () => {
    const asked: string[] = [];
    get(MARKS, { marks: [] });
    const answers = [{ items: [], nextCursor: null }, { items: [exercise], nextCursor: 'x' }];
    server.use(http.get(API + EXERCISES, ({ request }) => {
      asked.push(new URL(request.url).search);
      return HttpResponse.json(answers[asked.length - 1]!);
    }));
    render(marksScreen());
    press(await screen.findByRole('button', { name: text.add }));
    press(button(text.searchButton));
    expect(await screen.findByText(text.noResults)).toBeTruthy();
    type(text.search, ' supino ');
    fireEvent.keyDown(screen.getByLabelText(text.search), { key: 'Enter' });
    expect(await screen.findByText(text.moreResults)).toBeTruthy();
    expect(asked).toEqual(['?kind=strength&limit=20', '?kind=strength&limit=20&q=supino']);
  });

  it('falha da busca aparece ao lado do campo', async () => {
    get(MARKS, { marks: [] });
    server.use(http.get(API + EXERCISES, () => HttpResponse.error()));
    render(marksScreen());
    press(await screen.findByRole('button', { name: text.add }));
    press(button(text.searchButton));
    await waitFor(() => expect(alerts()).toEqual([`${messages.state.offline} ${text.searchFailed}`]));
  });

  it('envia o peso com vírgula como número, avisa e lê a lista de novo', async () => {
    put(() => HttpResponse.json(mark({ exerciseId: uuid(7), exerciseNamePt: 'Supino', oneRmKg: 82.5 })));
    await openForm();
    expectTouchTargets();
    type(text.kg, '82,5');
    press(radio('Estimado'));
    get(MARKS, { marks: [mark(), mark({ exerciseId: uuid(7), exerciseNamePt: 'Supino', oneRmKg: 82.5 })] });
    press(button(text.save));
    expect(await screen.findByText('82,5 kg')).toBeTruthy();
    expect(screen.getByText(text.saved('Supino'))).toBeTruthy();
    expect(sent).toEqual([{ url: `${MARKS}/${uuid(7)}`, body: body({ source: 'estimated' }) }]);
  });

  it('peso com três casas, data que não existe e exercício sem escolha não saem do aparelho', async () => {
    put(() => HttpResponse.json(mark()));
    await openForm();
    press(button(text.searchButton)); // a nova busca desfaz a escolha
    await screen.findByRole('radio', { name: 'Supino' });
    type(text.kg, '80,555');
    type(text.date, '3102');
    press(button(text.save));
    await waitFor(() => expect(alerts()).toEqual([text.exerciseRequired, text.kgInvalid, dates.invalid]));
    expect(sent).toEqual([]);
  });

  it('o limite de peso é da API: 1000 vai, e a recusa aparece ao lado do peso', async () => {
    put(() => refused(400, 'VALIDATION_FAILED', [{ path: 'oneRmKg', code: 'too_big' }]));
    await openForm();
    type(text.kg, '1000');
    press(button(text.save));
    await waitFor(() => expect(alerts()).toEqual([text.kgRefused]));
    expect(sent).toEqual([{ url: `${MARKS}/${uuid(7)}`, body: body({ oneRmKg: 1000 }) }]);
  });

  it.each(['not_found', 'archived', 'not_strength'] as const)('MARK_EXERCISE_INVALID (%s) aparece ao lado do campo', async (reason) => {
    put(() => refused(422, 'MARK_EXERCISE_INVALID', [{ reason }]));
    await openForm();
    type(text.kg, '82,5');
    press(button(text.save));
    await waitFor(() => expect(alerts()).toEqual([text.exerciseInvalid[reason]]));
    expect(screen.getByLabelText(text.search).parentElement!.textContent).toContain(text.exerciseInvalid[reason]);
    expect(screen.getByLabelText<HTMLInputElement>(text.kg).value).toBe('82,5');
  });

  it('MARK_CONFIRM_REQUIRED pede a confirmação e reenvia a mesma chamada com confirmUnusual', async () => {
    put(() => refused(409, 'MARK_CONFIRM_REQUIRED', [{ oneRmKg: 130.01, previousKg: 100 }]));
    await openForm();
    type(text.kg, '130,01');
    press(button(text.save));
    expect(await screen.findByText(text.confirm)).toBeTruthy();
    expect(screen.getByText('130,01 kg')).toBeTruthy();
    expect(screen.getByText(text.previous('100 kg'))).toBeTruthy();
    expectTouchTargets();
    expect(sent).toHaveLength(1); // nada é reenviado sem o toque

    put(() => HttpResponse.json(mark({ exerciseId: uuid(7), exerciseNamePt: 'Supino', oneRmKg: 130.01 })));
    press(button(text.confirmYes));
    expect(await screen.findByText(text.saved('Supino'))).toBeTruthy();
    const url = `${MARKS}/${uuid(7)}`;
    expect(sent).toEqual([{ url, body: body({ oneRmKg: 130.01 }) }, { url, body: body({ oneRmKg: 130.01, confirmUnusual: true }) }]);
  });

  it('"Corrigir" volta ao formulário com o que foi digitado e não envia nada', async () => {
    put(() => refused(409, 'MARK_CONFIRM_REQUIRED', [{ oneRmKg: 301, previousKg: null }]));
    await openForm();
    type(text.kg, '301');
    press(button(text.save));
    await screen.findByText(text.confirm);
    expect(screen.queryByText(/Marca anterior/)).toBeNull();
    press(button(text.confirmNo));
    expect(screen.getByLabelText<HTMLInputElement>(text.kg).value).toBe('301');
    expect(isChecked(radio('Supino'))).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it('data futura: a API recusa e o motivo fica ao lado da data', async () => {
    put(() => refused(422, 'VALIDATION_FAILED'));
    await openForm();
    type(text.kg, '82,5');
    type(text.date, '01012099');
    press(button(text.save));
    await waitFor(() => expect(alerts()).toEqual([dates.future]));
  });
});
