import { resolve } from 'node:path';
import { expect, test, type APIRequestContext, type BrowserContext, type Locator, type Page } from '@playwright/test';

// HIST-ET-019, critérios 15 e 16: treino sem internet, envio em lotes sem duplicata e "Senti dor" sem autorização.
const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const ONE = 'aluno@exemplo.test';
const SAFETY = 'Pare o exercício e fale direto com o seu treinador. Se a dor continuar, procure atendimento de saúde.';
/** As 20 séries do dia 1 do pacote de teste (`e2e/fixtures/pack.json`). */
const SETS = [
  ...Array.from({ length: 7 }, (_, i) => ['Agachamento', i + 1] as const),
  ...Array.from({ length: 7 }, (_, i) => ['Supino', i + 1] as const),
  ...Array.from({ length: 6 }, (_, i) => ['Remada', i + 1] as const),
];

// As outras telas da pilha continuam montadas, marcadas com `inert`.
const shown = (page: Page, locator: Locator) => locator.and(page.locator(':not([inert] *)')).filter({ visible: true });
const button = (page: Page, name: string) => shown(page, page.getByRole('button', { name, exact: true }));
const text = (page: Page, value: string) => shown(page, page.getByText(value, { exact: true }));
const counter = (page: Page) => shown(page, page.getByTestId('pending-count'));

interface ServerState { opsReceived: number; uniqueIds: number; duplicatesApplied: number; batches: number; painAlertsReceived: number; painAlertsApplied: number }
const serverState = async (request: APIRequestContext): Promise<ServerState> => (await request.get(`${API}/__state`)).json();
const control = async (request: APIRequestContext, data: object) => expect((await request.post(`${API}/__control`, { data })).status()).toBe(204);

test.beforeEach(async ({ page, request }) => {
  // No aparelho, todas as telas vêm dentro do aplicativo. Na exportação web, cada rota é um arquivo JS baixado na hora em que abre.
  // O teste serve esses arquivos do disco, como se já estivessem no aparelho; a API continua sem internet.
  await page.route('**/_expo/static/**', (route) => route.fulfill({ path: resolve('dist-web', `.${decodeURIComponent(new URL(route.request().url()).pathname)}`) }));
  await request.post(`${API}/__reset`);
  await control(request, { trainingWeekFor: ONE });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
});

/** Entra com internet e espera o pacote sem internet chegar. */
async function signInAndGetPack(page: Page) {
  const pack = page.waitForResponse((response) => response.url().endsWith('/v1/athletes/me/offline-pack') && response.status() === 200);
  await page.getByLabel('E-mail').fill(ONE);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
  await pack;
  await expect(button(page, 'Iniciar treino')).toBeVisible();
}

test('abrir duas vezes sem salvar não envia sessão e a primeira série envia só uma', async ({ page, request }) => {
  await signInAndGetPack(page);
  await button(page, 'Iniciar treino').click();
  const first = button(page, 'Salvar a série 1 de Agachamento');
  await expect(first).toBeVisible();
  await expect(counter(page)).toBeHidden();
  await page.goBack();
  await button(page, 'Continuar treino').click();
  await expect(first).toBeVisible();
  await expect(counter(page)).toBeHidden();
  expect((await serverState(request)).opsReceived).toBe(0);
  await first.click();
  await expect.poll(async () => (await serverState(request)).uniqueIds).toBe(2);
  expect((await serverState(request)).duplicatesApplied).toBe(0);
});

/** Tempo, medido na página, entre o toque e a primeira tela em que `done()` é verdadeiro. */
async function timed(page: Page, target: Locator, done: string) {
  await page.evaluate((check) => {
    const w = window as unknown as { __timing: Promise<number> };
    w.__timing = new Promise((resolve) => {
      let start = 0;
      document.addEventListener('pointerdown', () => void (start = performance.now()), { capture: true, once: true });
      const test = new Function(`return (${check})()`) as () => boolean;
      const tick = () => (start > 0 && test() ? resolve(performance.now() - start) : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
      setTimeout(() => resolve(Number.POSITIVE_INFINITY), 5_000); // a tela não chegou: o teste falha com tempo infinito
    });
  }, done);
  await target.click();
  return page.evaluate(() => (window as unknown as { __timing: Promise<number> }).__timing);
}
const counterIs = (n: number) =>
  `() => [...document.querySelectorAll('[data-testid="pending-count"]')].some((element) => !element.closest('[inert]') && element.textContent === '${n} para enviar')`;

/** Sem internet: abre "Hoje", começa o treino e salva as 20 séries, medindo cada passo. */
async function trainOffline(page: Page, context: BrowserContext) {
  await page.getByRole('tab', { name: 'Semana' }).click();
  await expect(page).toHaveURL(/\/semana$/);
  await context.setOffline(true);

  const openToday = await timed(page, page.getByRole('tab', { name: 'Hoje' }),
    `() => [...document.querySelectorAll('[role=button]')].some((element) => !element.closest('[inert]') && element.textContent === 'Iniciar treino')`);
  expect(openToday, 'abrir "Hoje" sem internet').toBeLessThanOrEqual(1000);
  const openDay = await timed(page, button(page, 'Iniciar treino'),
    `() => [...document.querySelectorAll('[aria-label="Série 1: Agachamento"]')].some((element) => !element.closest('[inert]'))`);
  expect(openDay, 'abrir o treino do dia sem internet').toBeLessThanOrEqual(1000);
  await expect(text(page, 'Você está sem internet. O treino e os registros continuam. O vídeo precisa de internet.')).toBeVisible();
  await expect(counter(page)).toBeHidden(); // apenas abrir não gera envio

  for (const [index, [name, setNo]] of SETS.entries()) {
    const row = shown(page, page.locator(`[aria-label="Série ${setNo}: ${name}"]`));
    await row.getByLabel('Repetições').fill('5');
    await row.getByLabel('Carga (kg)').fill('40');
    const elapsed = await timed(page, button(page, `Salvar a série ${setNo} de ${name}`), counterIs(index + 2));
    expect(elapsed, `salvar a série ${setNo} de ${name}`).toBeLessThanOrEqual(200);
  }
  await expect(counter(page)).toHaveText('21 para enviar');
  await expect(text(page, 'Todas as séries concluídas')).toBeVisible();
  await expect(text(page, '20 séries concluídas · Descanso 00:00')).toBeVisible();
  await expect(button(page, 'Finalizar treino')).toBeVisible();
}

test('critério 15: 20 séries sem internet; com a rede de volta o contador zera e o servidor tem 21 ids, sem duplicata', async ({ page, context, request }) => {
  await signInAndGetPack(page);
  await trainOffline(page, context);
  expect((await serverState(request)).uniqueIds).toBe(0);

  await context.setOffline(false);
  await expect(counter(page)).toBeHidden({ timeout: 60_000 });
  const state = await serverState(request);
  expect(state.uniqueIds).toBe(21);
  expect(state.duplicatesApplied).toBe(0);
});

test('critério 15: o primeiro lote é aplicado e responde 500; o reenvio não duplica', async ({ page, context, request }) => {
  await signInAndGetPack(page);
  await trainOffline(page, context);
  await control(request, { failNextBatch: true });

  await context.setOffline(false);
  await expect(counter(page)).toBeHidden({ timeout: 60_000 });
  const state = await serverState(request);
  expect(state.batches).toBeGreaterThanOrEqual(2);
  expect(state.opsReceived).toBeGreaterThan(21); // o lote foi reenviado
  expect(state.uniqueIds).toBe(21);
  expect(state.duplicatesApplied).toBe(0);
});

test('critério 16: sem a autorização de saúde, "Senti dor" mostra só o texto de segurança e o servidor não recebe alerta', async ({ page, request }) => {
  await control(request, { health: 'none' });
  await signInAndGetPack(page);
  await button(page, 'Iniciar treino').click();
  await shown(page, page.getByRole('button', { name: 'Senti dor em Agachamento' })).click();
  await expect(shown(page, page.getByRole('alert')).filter({ hasText: SAFETY })).toBeVisible();
  await expect(shown(page, page.getByLabel('O que você sentiu (opcional)'))).toHaveCount(0);
  await expect(button(page, 'Avisar o treinador')).toHaveCount(0);
  await button(page, 'Entendi').click();

  expect((await serverState(request)).uniqueIds).toBe(0); // sem série ou alerta, a sessão fica no aparelho
  expect((await serverState(request)).painAlertsReceived).toBe(0);
});

test('critério 16: com a autorização concedida, o servidor recebe um alerta de dor', async ({ page, request }) => {
  await signInAndGetPack(page);
  await button(page, 'Iniciar treino').click();
  await shown(page, page.getByRole('button', { name: 'Senti dor em Agachamento' })).click();
  await expect(shown(page, page.getByRole('alert')).filter({ hasText: SAFETY })).toBeVisible();
  await shown(page, page.getByLabel('O que você sentiu (opcional)')).fill('Incômodo no joelho.');
  await button(page, 'Avisar o treinador').click();
  await expect(text(page, 'Seu treinador será avisado quando houver internet.')).toBeVisible();

  await expect.poll(async () => (await serverState(request)).painAlertsApplied, { timeout: 60_000 }).toBe(1);
  const state = await serverState(request);
  expect(state.painAlertsReceived).toBeGreaterThanOrEqual(1);
  expect(state.duplicatesApplied).toBe(0);
});
