import { resolve } from 'node:path';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

// HIST-ET-022, critérios 18b, 19 e 20: WOD do pacote, resultado sem internet, quadro e DUPLICATE_RESULT.
const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const ONE = 'aluno@exemplo.test';
const OTHER_NAME = 'Outra Pessoa Exemplo'; // tem resultado no WOD, mas não ativou a opção do quadro
const BOARD_OFFLINE = 'O quadro precisa de internet. Seu resultado continua guardado.';

// As outras telas da pilha continuam montadas, marcadas com `inert`.
const shown = (page: Page, locator: Locator) => locator.and(page.locator(':not([inert] *)')).filter({ visible: true });
const button = (page: Page, name: string) => shown(page, page.getByRole('button', { name, exact: true }));
const text = (page: Page, value: string) => shown(page, page.getByText(value, { exact: true }));
const counter = (page: Page) => shown(page, page.getByTestId('pending-count'));

interface WodState { results: { id: string; rev: number; timeMs: number | null }[]; applied: number }
const wodState = async (request: APIRequestContext): Promise<WodState> => (await request.get(`${API}/__wod`)).json();

test.beforeEach(async ({ page, request }) => {
  // Na exportação web, cada rota é um arquivo JS baixado na hora em que abre. O teste serve esses arquivos do disco,
  // como se já estivessem no aparelho; a API continua sem internet.
  await page.route('**/_expo/static/**', (route) => route.fulfill({ path: resolve('dist-web', `.${decodeURIComponent(new URL(route.request().url()).pathname)}`) }));
  await request.post(`${API}/__reset`);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
});

/** Entra com internet, espera o pacote (que traz `wods`) e abre o WOD "Fran de teste". */
async function openFran(page: Page) {
  const pack = page.waitForResponse((response) => response.url().endsWith('/v1/athletes/me/offline-pack') && response.status() === 200);
  await page.getByLabel('E-mail').fill(ONE);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
  await pack;
  await page.getByRole('tab', { name: 'Treino' }).click();
  await shown(page, page.getByRole('link', { name: /^Abrir o treino Fran de teste/ })).click();
  await expect(shown(page, page.getByRole('heading', { name: 'Fran de teste' }))).toBeVisible();
}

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

/** Registra o tempo em Rx, sem internet, e mede o toque em "Salvar resultado" até o contador mostrar 1 pendente. */
async function recordOffline(page: Page, time: string) {
  await shown(page, page.getByRole('radio', { name: 'Rx' })).click();
  await shown(page, page.getByLabel('Tempo (m:ss)')).fill(time);
  const elapsed = await timed(page, button(page, 'Salvar resultado'), counterIs(1));
  expect(elapsed, 'registrar o resultado sem internet').toBeLessThanOrEqual(200);
  await expect(counter(page)).toHaveText('1 para enviar');
}

/**
 * Cada campo e botão visível da tela tem rótulo e ao menos 44 pontos de altura.
 * O botão de voltar do cabeçalho é da biblioteca de navegação, igual em todas as pilhas do aplicativo, e fica fora.
 */
async function expectTargets(page: Page) {
  const targets = shown(page, page.locator('[role=button], [role=radio], [role=link], input').and(page.locator(':not([aria-label$=", back"])')));
  const n = await targets.count();
  expect(n).toBeGreaterThan(0);
  const small: string[] = [];
  for (let i = 0; i < n; i++) {
    const target = targets.nth(i);
    const label = await target.getAttribute('aria-label');
    const height = (await target.boundingBox())?.height ?? 0;
    if (!label || height < 44) small.push(`${height}px ${await target.evaluate((el) => el.outerHTML.slice(0, 160))}`);
  }
  expect(small).toEqual([]);
}

test('critérios 19 e 20: resultado sem internet, contador, envio quando a rede volta e quadro sem o nome de outro aluno', async ({ page, context, request }) => {
  await openFran(page);
  await expect(text(page, '21-15-9 · For Time')).toBeVisible();
  await expect(text(page, 'Tempo limite: 10 min')).toBeVisible();
  await expect(text(page, 'Rx: 43 kg')).toBeVisible();
  await expect(text(page, 'Escalado: Remada no anel')).toBeVisible();
  await expect(text(page, 'Seu nome só aparece no quadro se você ativar a opção no seu perfil.')).toBeVisible();
  await expectTargets(page);
  // A tela cabe em 360 px, sem rolagem lateral.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await context.setOffline(true);
  await recordOffline(page, '9:30');
  await expect(text(page, 'Rx · 9:30')).toBeVisible();
  await expect(text(page, BOARD_OFFLINE)).toBeVisible();
  await expect(button(page, 'Baixar PDF do treino. O PDF precisa de internet.')).toHaveAttribute('aria-disabled', 'true');
  expect((await wodState(request)).results).toEqual([]);

  await context.setOffline(false);
  await expect(counter(page)).toBeHidden({ timeout: 60_000 });
  const state = await wodState(request);
  expect(state.results).toEqual([expect.objectContaining({ rev: 1, timeMs: 570_000 })]);
  await expect(text(page, '1º Você: 9:30')).toBeVisible({ timeout: 30_000 });
  await expect(shown(page, page.getByText(OTHER_NAME))).toHaveCount(0);
  await expect(text(page, BOARD_OFFLINE)).toHaveCount(0);

  // Na lista, o selo do resultado.
  await page.getByRole('tab', { name: 'Treino' }).click();
  await expect(shown(page, page.getByRole('link', { name: /^Abrir o treino Fran de teste.*Resultado registrado/ }))).toBeVisible();
});

test('critério 19: sem internet, a lista e o WOD abrem do pacote guardado no aparelho', async ({ page, context }) => {
  const pack = page.waitForResponse((response) => response.url().endsWith('/v1/athletes/me/offline-pack') && response.status() === 200);
  await page.getByLabel('E-mail').fill(ONE);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
  await pack;
  await context.setOffline(true);
  await page.getByRole('tab', { name: 'Treino' }).click();
  await expect(text(page, 'Você está sem internet. A lista vem do aparelho e o resultado fica guardado até a internet voltar.')).toBeVisible();
  await shown(page, page.getByRole('link', { name: /^Abrir o treino AMRAP de teste/ })).click();
  await expect(shown(page, page.getByRole('heading', { name: 'AMRAP de teste' }))).toBeVisible();
  // O AMRAP aceita só rodadas e repetições: os campos de tempo e carga não aparecem.
  await expect(shown(page, page.getByLabel('Rodadas completas'))).toBeVisible();
  await expect(shown(page, page.getByLabel('Tempo (m:ss)'))).toHaveCount(0);
  await expect(shown(page, page.getByLabel('Carga (kg)'))).toHaveCount(0);
  await expectTargets(page);
});

test('critério 18b: DUPLICATE_RESULT guarda o valor; "Usar o meu" vira edição do resultado do servidor', async ({ page, context, request }) => {
  await openFran(page);
  await context.setOffline(true);
  await recordOffline(page, '9:00');
  // Enquanto este aparelho estava sem internet, o outro aparelho do aluno registrou 10:00 no mesmo WOD.
  expect((await request.post(`${API}/__wod`, { data: { otherDeviceTimeMs: 600_000 } })).status()).toBe(204);
  const [other] = (await wodState(request)).results;

  await context.setOffline(false);
  await expect(text(page, 'Você já tem um resultado neste treino. Edite o resultado existente.')).toBeVisible({ timeout: 60_000 });
  await expect(text(page, 'Valor neste aparelho: Rx · 9:00')).toBeVisible();
  await expect(text(page, 'Valor no servidor: Rx · 10:00')).toBeVisible({ timeout: 30_000 });
  await expect(button(page, 'Manter o do servidor')).toBeVisible();
  // Nada foi apagado: o servidor continua com o valor do outro aparelho.
  expect((await wodState(request)).results).toEqual([expect.objectContaining({ id: other?.id, rev: 1, timeMs: 600_000 })]);

  await button(page, 'Usar o meu').click();
  await expect.poll(async () => (await wodState(request)).results, { timeout: 60_000 })
    .toEqual([expect.objectContaining({ id: other?.id, rev: 2, timeMs: 540_000 })]);
  await expect(text(page, 'Rx · 9:00')).toBeVisible();
  await expect(text(page, 'Você já tem um resultado neste treino. Edite o resultado existente.')).toHaveCount(0);
});
