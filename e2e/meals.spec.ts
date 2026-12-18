import { resolve } from 'node:path';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

// HIST-ET-023, critérios 17 e 19 (aparelho): refeição sem internet, foto reduzida sem EXIF, falha de envio e autorização (f).
const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const ONE = 'aluno@exemplo.test';
const SENTINEL = 'refeicao-sentinela-7f3a';

// As outras telas da pilha continuam montadas, marcadas com `inert`.
const shown = (page: Page, locator: Locator) => locator.and(page.locator(':not([inert] *)')).filter({ visible: true });
const button = (page: Page, name: string) => shown(page, page.getByRole('button', { name, exact: true }));
const text = (page: Page, value: string | RegExp) => shown(page, page.getByText(value, typeof value === 'string' ? { exact: true } : undefined));
const field = (page: Page, label: string) => shown(page, page.getByLabel(label, { exact: true }));
const pending = (page: Page) => shown(page, page.getByTestId('meal-pending-count'));

interface Upload { bytes: number; width: number; height: number; jpeg: boolean; exif: boolean; gps: boolean }
interface MealsState { uploads: Upload[]; meals: { id: string; description: string; photoId: string | null; kcal: number | null }[]; contentServed: number }
const mealsState = async (request: APIRequestContext): Promise<MealsState> => (await request.get(`${API}/__meals`)).json();
const setMeals = async (request: APIRequestContext, data: object) => expect((await request.post(`${API}/__meals`, { data })).status()).toBe(204);

test.beforeEach(async ({ page, request }) => {
  // Sem internet, as telas vêm do disco, como no aparelho (ver `offline.spec.ts`).
  await page.route('**/_expo/static/**', (route) => route.fulfill({ path: resolve('dist-web', `.${decodeURIComponent(new URL(route.request().url()).pathname)}`) }));
  await request.post(`${API}/__reset`);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
});

async function signIn(page: Page) {
  const pack = page.waitForResponse((response) => response.url().endsWith('/v1/athletes/me/offline-pack') && response.status() === 200);
  await page.getByLabel('E-mail').fill(ONE);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
  await pack;
}

async function openMeals(page: Page) {
  await page.getByRole('tab', { name: 'Refeições' }).click();
  await expect(page).toHaveURL(/\/refeicoes$/);
}

async function fillMeal(page: Page, description = SENTINEL) {
  await shown(page, page.getByRole('radio', { name: 'Almoço' })).click();
  await field(page, 'O que você comeu').fill(description);
  await field(page, 'Calorias (kcal, opcional)').fill('450');
}

/** JPEG de 2400 × 1800 com um bloco EXIF que leva a marca "GPS". O aparelho precisa tirar tudo isso antes do envio. */
async function photoWithExif(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2400;
    canvas.height = 1800;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#c08040';
    g.fillRect(0, 0, 2400, 1800);
    g.fillStyle = '#2050a0';
    g.fillRect(200, 200, 800, 600);
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]!;
  });
  const jpeg = Buffer.from(base64, 'base64');
  const tiff = Buffer.concat([Buffer.from('MM\0*\0\0\0\x08\0\0', 'latin1'), Buffer.from('GPS-local-do-aluno\0', 'latin1')]);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]), payload]);
  return Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
}

test('critério 17: sem (f) a aba pede a autorização e nada é gravado; "Ativar" abre a tela da autorização', async ({ page, request }) => {
  await signIn(page);
  await openMeals(page);
  await expect(text(page, 'Diário de saúde')).toBeVisible();
  await expect(button(page, 'Nova refeição')).toHaveCount(0);
  await expect(button(page, 'Agora não')).toBeVisible();
  await button(page, 'Ativar').click();
  await expect(page).toHaveURL(/\/perfil\/autorizacoes\/health_diary$/);
  expect((await mealsState(request)).meals).toEqual([]);
});

test('critério 17: com (f), salvar sem internet deixa "1 pendente"; com a rede de volta o contador some e o servidor tem a refeição', async ({ page, context, request }) => {
  await setMeals(request, { diary: 'granted' });
  await signIn(page);
  await openMeals(page);
  await expect(text(page, 'Nenhuma refeição neste dia.')).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, 'sem rolagem horizontal a 360 px').toBeLessThanOrEqual(360);

  await context.setOffline(true);
  await button(page, 'Nova refeição').click();
  await expect(page).toHaveURL(/\/refeicoes\/nova$/);
  await expect(text(page, 'A foto precisa de internet. Você pode salvar a refeição sem foto.')).toBeVisible();
  await expect(button(page, 'Câmera')).toHaveAttribute('aria-disabled', 'true');
  await expect(button(page, 'Galeria')).toHaveAttribute('aria-disabled', 'true');
  await fillMeal(page);
  await button(page, 'Salvar').click();
  await expect(page).toHaveURL(/\/refeicoes$/);
  await expect(pending(page)).toHaveText('1 pendente');
  await expect(text(page, new RegExp(SENTINEL))).toBeVisible();
  expect((await mealsState(request)).meals).toEqual([]);

  await context.setOffline(false);
  await expect(pending(page)).toBeHidden({ timeout: 60_000 });
  const { meals } = await mealsState(request);
  expect(meals).toEqual([expect.objectContaining({ description: SENTINEL, kcal: 450, photoId: null })]);
});

test('critério 17: a foto é reduzida no aparelho (lado maior 1600, JPEG, sem EXIF) e aberta pelo link da rota 89', async ({ page, request }) => {
  await setMeals(request, { diary: 'granted' });
  await signIn(page);
  await openMeals(page);
  await button(page, 'Nova refeição').click();
  await fillMeal(page);
  const photo = await photoWithExif(page);
  expect(photo.toString('latin1')).toContain('GPS-local-do-aluno');
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Galeria').click();
  await (await chooser).setFiles({ name: 'refeicao.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(text(page, 'Foto pronta para enviar.')).toBeVisible();
  await button(page, 'Salvar').click();
  await expect(page).toHaveURL(/\/refeicoes$/);

  const [upload] = (await mealsState(request)).uploads;
  expect(upload).toMatchObject({ jpeg: true, exif: false, gps: false, width: 1600, height: 1200 });
  expect(upload!.bytes).toBeLessThanOrEqual(10 * 1024 * 1024);
  await expect.poll(async () => (await mealsState(request)).meals[0]?.photoId ?? null, { timeout: 30_000 }).toMatch(/^00000000-0000-7000-8000-0000230/);

  await text(page, new RegExp(SENTINEL)).click();
  await expect(page).toHaveURL(/\/refeicoes\/[0-9a-f-]{36}$/);
  // O `Image` do React Native na web desenha um `div role=img` e um `<img>` dentro; o `<img>` prova que os bytes chegaram.
  const img = shown(page, page.locator('img[alt="Foto da refeição"]'));
  await expect(img).toBeVisible();
  expect(await img.getAttribute('src')).toMatch(/^http:\/\/127\.0\.0\.1:4316\/v1\/photos\/[0-9a-f-]{36}\/content\?exp=/);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(async () => (await mealsState(request)).contentServed, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
});

test('critério 17: falha no envio da foto mantém o formulário; "Salvar sem foto" grava a refeição sem foto', async ({ page, request }) => {
  await setMeals(request, { diary: 'granted', failUpload: true });
  await signIn(page);
  await openMeals(page);
  await button(page, 'Nova refeição').click();
  await fillMeal(page);
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Câmera').click();
  await (await chooser).setFiles({ name: 'refeicao.jpg', mimeType: 'image/jpeg', buffer: await photoWithExif(page) });
  await expect(text(page, 'Foto pronta para enviar.')).toBeVisible();
  await button(page, 'Salvar').click();

  await expect(text(page, 'A foto não foi enviada. A refeição continua preenchida.')).toBeVisible();
  await expect(field(page, 'O que você comeu')).toHaveValue(SENTINEL);
  await expect(button(page, 'Tentar de novo')).toBeVisible();
  await button(page, 'Salvar sem foto').click();
  await expect(page).toHaveURL(/\/refeicoes$/);
  await expect.poll(async () => (await mealsState(request)).meals, { timeout: 30_000 }).toEqual([expect.objectContaining({ description: SENTINEL, photoId: null })]);
  expect((await mealsState(request)).uploads).toEqual([]);
});

test('critério 19 (L-55): refeição sem internet sobrevive ao texto novo, fica retida e vai depois do novo aceite', async ({ page, context, request }) => {
  test.setTimeout(120_000); // espera a volta da rede e o pacote novo, como em `offline.spec.ts`
  await setMeals(request, { diary: 'granted' });
  await signIn(page);
  await openMeals(page);
  await context.setOffline(true);
  await button(page, 'Nova refeição').click();
  await fillMeal(page);
  await button(page, 'Salvar').click();
  await expect(pending(page)).toHaveText('1 pendente');

  // O texto de health_diary muda enquanto o aparelho está sem internet.
  await setMeals(request, { diary: 'stale' });
  await context.setOffline(false);
  await expect(text(page, 'Autorização desativada')).toBeVisible({ timeout: 60_000 });
  await expect(text(page, new RegExp(SENTINEL))).toHaveCount(0);
  expect((await mealsState(request)).meals).toEqual([]);

  // Novo aceite: o pacote volta com granted e a refeição guardada segue para o servidor.
  await setMeals(request, { diary: 'granted' });
  await page.getByRole('tab', { name: 'Hoje' }).click();
  await openMeals(page);
  await expect(text(page, new RegExp(SENTINEL))).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await mealsState(request)).meals.map(({ description }) => description), { timeout: 60_000 }).toEqual([SENTINEL]);
});
