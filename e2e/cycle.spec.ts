import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { apiUrl, loadSeed, makeApi, stackReady } from './helpers/stack';

// HIST-ET-020, critério 7: o aluno treina sem internet no aplicativo (exportação web) contra a API REAL da pilha de ponta a ponta.
// Pré-requisitos: a pilha da API de pé (scripts/e2e-stack.mjs up e scripts/e2e-seed.mjs; o ciclo da API já publicou a semana de hoje)
// e `yarn export:web` sem EXPO_PUBLIC_API_BASE_URL (o padrão do código é http://127.0.0.1:4310, a API real).
// Banco cifrado no aparelho e câmera não são exercitados aqui (TP-8).

type Any = any;

const SETS = 20;

// As outras telas da pilha continuam montadas, marcadas com `inert`.
const shown = (page: Page, locator: Locator) => locator.and(page.locator(':not([inert] *)')).filter({ visible: true });
const button = (page: Page, name: string) => shown(page, page.getByRole('button', { name, exact: true }));
const counter = (page: Page) => shown(page, page.getByTestId('pending-count'));

/** Tempo, medido na página, entre o toque e a primeira tela em que `done()` é verdadeiro (mesma medida do e2e offline da HIST-ET-019). */
async function timed(page: Page, target: Locator, done: string) {
  await page.evaluate((check) => {
    const w = window as unknown as { __timing: Promise<number> };
    w.__timing = new Promise((resolve) => {
      let start = 0;
      document.addEventListener('pointerdown', () => void (start = performance.now()), { capture: true, once: true });
      const test = new Function(`return (${check})()`) as () => boolean;
      const tick = () => (start > 0 && test() ? resolve(performance.now() - start) : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
      setTimeout(() => resolve(Number.POSITIVE_INFINITY), 5_000);
    });
  }, done);
  await target.click();
  return page.evaluate(() => (window as unknown as { __timing: Promise<number> }).__timing);
}
const counterIs = (n: number) =>
  `() => [...document.querySelectorAll('[data-testid="pending-count"]')].some((element) => !element.closest('[inert]') && element.textContent === '${n} para enviar')`;

test.skip(!stackReady, 'pilha da API fora do ar: rode scripts/e2e-stack.mjs up e scripts/e2e-seed.mjs na API');

test('ciclo real: 20 séries sem internet, contador zera com a rede de volta, 1 sessão e 20 séries no servidor, reenvio dá duplicate', async ({ page, context }) => {
  test.setTimeout(240_000);
  const seed = loadSeed();
  const api = makeApi(apiUrl());
  const A = seed.A;
  const coach = await api.login(A.coach.email, seed.password);
  const athleteApi = await api.login(A.athlete.email, seed.password, 'mobile');

  // Preparação pela API: o dia de hoje da semana que a IA falsa montou tem menos de 20 linhas de série.
  // O treinador cria uma nova versão, aumenta as séries do bloco de força do dia de hoje até o dia somar 20 e aprova.
  const cur = await api.get('/v1/athletes/me/weeks/current', athleteApi);
  expect(cur.status).toBe(200);
  expect(cur.body.current, 'o ciclo da API precisa ter publicado a semana de hoje').not.toBeNull();
  const today = cur.body.todayDayIndex as number;
  const nv = await api.post(`/v1/week-versions/${cur.body.current.versionId}/new-version`, {}, coach, crypto.randomUUID());
  expect(nv.status).toBe(201);
  const draft = await api.get(`/v1/week-versions/${nv.body.versionId}`, coach);
  const days = draft.body.days.map((d: Any) => ({
    dayIndex: d.dayIndex, title: d.title, parts: d.parts,
    blocks: d.blocks.map((b: Any) => ({
      part: b.part, kind: b.kind, title: b.title, format: b.format, formatParams: b.formatParams, description: b.description,
      items: b.items.map((i: Any) => ({
        id: i.id, exerciseId: i.exerciseId, sets: i.sets, reps: i.reps, perSide: i.perSide, durationSec: i.durationSec, distanceM: i.distanceM,
        calories: i.calories, loadKind: i.loadKind, loadValue: i.loadValue, rpe: i.rpe, note: i.note,
      })),
    })),
  }));
  const day = days.find((d: Any) => d.dayIndex === today);
  const rows = () => day.blocks.flatMap((b: Any) => b.items).reduce((n: number, i: Any) => n + (i.sets ?? 1), 0);
  const strength = day.blocks.filter((b: Any) => b.kind === 'strength').flatMap((b: Any) => b.items);
  for (let k = 0; rows() < SETS; k++) strength[k % strength.length].sets += 1;
  expect(rows()).toBe(SETS);
  const put = await api.put(`/v1/week-versions/${nv.body.versionId}/content`, { days }, coach, draft.body.revision);
  expect(put.status, JSON.stringify(put.body?.error ?? '')).toBe(200);
  let ok = await api.post(`/v1/week-versions/${nv.body.versionId}/approve`, { confirmedWarnings: [], restrictionConfirmed: true }, coach, crypto.randomUUID());
  if (ok.status === 422 && ok.body.error.code === 'WARNING_NOT_CONFIRMED') {
    ok = await api.post(`/v1/week-versions/${nv.body.versionId}/approve`, { confirmedWarnings: ok.body.error.details[0].codes, restrictionConfirmed: true }, coach, crypto.randomUUID());
  }
  expect(ok.status, JSON.stringify(ok.body?.error ?? '')).toBe(200);
  const before = await api.get(`/v1/athletes/${A.athlete.id}/sessions?limit=100`, coach);
  expect(before.status).toBe(200);
  const known = new Set<string>(before.body.items.map((s: Any) => s.id));

  // Lotes que o aplicativo manda: guardados para o reenvio manual com os mesmos ids e rev.
  const sent: Any[] = [];
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/v1/sync/batch')) sent.push(req.postDataJSON());
  });
  // Na exportação web, cada rota é um arquivo JS baixado na hora em que abre. O teste serve esses arquivos do disco, como se já
  // estivessem no aparelho; a API continua sem internet.
  await page.route('**/_expo/static/**', (route) => route.fulfill({ path: resolve('dist-web', `.${decodeURIComponent(new URL(route.request().url()).pathname)}`) }));
  await page.setViewportSize({ width: 360, height: 740 });

  await test.step('o aluno entra e o pacote sem internet é baixado', async () => {
    await page.goto('/login');
    const pack = page.waitForResponse((r) => r.url().endsWith('/v1/athletes/me/offline-pack') && r.status() === 200);
    await page.getByLabel('E-mail').fill(A.athlete.email);
    await page.getByLabel('Senha', { exact: true }).fill(seed.password);
    await button(page, 'Entrar').click();
    const body = await (await pack).json();
    expect(body.weeks.current.versionId).toBe(nv.body.versionId);
    await expect(button(page, 'Iniciar treino')).toBeVisible();
  });

  const times: number[] = [];
  await test.step('sem internet: abre "Hoje" em até 1000 ms e salva 20 séries, cada uma em até 200 ms', async () => {
    await page.getByRole('tab', { name: 'Semana' }).click();
    await expect(page).toHaveURL(/\/semana$/);
    await context.setOffline(true);
    const openToday = await timed(page, page.getByRole('tab', { name: 'Hoje' }),
      `() => [...document.querySelectorAll('[role=button]')].some((element) => !element.closest('[inert]') && element.textContent === 'Iniciar treino')`);
    console.log(`abrir "Hoje" sem internet: ${Math.round(openToday)} ms`);
    expect(openToday, 'abrir "Hoje" sem internet').toBeLessThanOrEqual(1000);
    await button(page, 'Iniciar treino').click();
    await expect(shown(page, page.getByText('Você está sem internet. O treino e os registros continuam. O vídeo precisa de internet.', { exact: true }))).toBeVisible();
    await expect(counter(page)).toBeHidden(); // apenas abrir não gera envio

    const setRows = shown(page, page.locator('[aria-label^="Série "][aria-label*=": "]'));
    await expect(setRows).toHaveCount(1);
    for (let i = 0; i < SETS; i++) {
      const row = setRows.first();
      await row.getByLabel('Repetições').fill('5');
      await row.getByLabel('Carga (kg)').fill('40');
      const label = await row.getAttribute('aria-label');
      const elapsed = await timed(page, row.getByRole('button', { name: /^Salvar a série / }), counterIs(i + 2));
      times.push(elapsed);
      expect(elapsed, `salvar ${label}`).toBeLessThanOrEqual(200);
    }
    await expect(counter(page)).toHaveText(`${SETS + 1} para enviar`);
    console.log(`maior tempo por série: ${Math.round(Math.max(...times))} ms`);
  });

  await test.step('com a rede de volta, o contador chega a 0 em até 60 s', async () => {
    const t0 = Date.now();
    await context.setOffline(false);
    await expect(counter(page)).toBeHidden({ timeout: 60_000 });
    console.log(`contador zerado em ${Date.now() - t0} ms`);
  });

  let sessionId = '';
  await test.step('o treinador vê pela API 1 sessão nova com 20 séries', async () => {
    const after = await api.get(`/v1/athletes/${A.athlete.id}/sessions?limit=100`, coach);
    const fresh = after.body.items.filter((s: Any) => !known.has(s.id));
    expect(fresh).toHaveLength(1);
    sessionId = fresh[0].id;
    expect(fresh[0]).toMatchObject({ weekVersionId: nv.body.versionId, dayIndex: today, setsDone: SETS });
    const one = await api.get(`/v1/sessions/${sessionId}`, coach);
    expect(one.status).toBe(200);
    expect(one.body.sets).toHaveLength(SETS);
  });

  await test.step('reenvio manual do lote com os mesmos ids e rev: todos duplicate, mesmas contagens', async () => {
    const last = new Map<string, Any>();
    for (const batch of sent) for (const op of batch.ops) last.set(op.id, op);
    const ops = [...last.values()].map((op, seq) => ({ ...op, seq }));
    expect(ops).toHaveLength(SETS + 1);
    expect(ops.filter((op) => op.entity === 'session').map((op) => op.id)).toEqual([sessionId]);
    const one = await api.get(`/v1/sessions/${sessionId}`, coach);
    expect(new Set(ops.filter((op) => op.entity === 'set').map((op) => op.id))).toEqual(new Set(one.body.sets.map((s: Any) => s.id)));
    const again = await api.post('/v1/sync/batch', { deviceId: sent[0].deviceId, ops }, athleteApi);
    expect(again.status).toBe(200);
    expect(again.body.results.map((r: Any) => r.result)).toEqual(Array(SETS + 1).fill('duplicate'));
    const after = await api.get(`/v1/athletes/${A.athlete.id}/sessions?limit=100`, coach);
    expect(after.body.items.filter((s: Any) => !known.has(s.id))).toHaveLength(1);
    expect((await api.get(`/v1/sessions/${sessionId}`, coach)).body.sets).toHaveLength(SETS);
  });
});
