import { resolve } from 'node:path';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

// HIST-ET-025, critérios 6b, 13, 14 e 15 (aparelho): peso e medidas sem internet, gráfico, diferença, histórico e autorização (f).
const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const ONE = 'aluno@exemplo.test';

// As outras telas da pilha continuam montadas, marcadas com `inert`.
const shown = (page: Page, locator: Locator) => locator.and(page.locator(':not([inert] *)')).filter({ visible: true });
const button = (page: Page, name: string) => shown(page, page.getByRole('button', { name, exact: true }));
const text = (page: Page, value: string | RegExp) => shown(page, page.getByText(value, typeof value === 'string' ? { exact: true } : undefined));
const field = (page: Page, label: string) => shown(page, page.getByLabel(label, { exact: true }));
const pending = (page: Page) => shown(page, page.getByTestId('measurement-pending-count'));

interface Measurement { id: string; measuredOn: string; weightKg: number; waistCm: number | null; rev: number }
const serverItems = async (request: APIRequestContext): Promise<Measurement[]> => (await (await request.get(`${API}/__measurements`)).json()).items;
const setDiary = async (request: APIRequestContext, diary: string) => expect((await request.post(`${API}/__meals`, { data: { diary } })).status()).toBe(204);
const id = (n: number) => `00000000-0000-7000-8000-0000000250${String(n).padStart(2, '0')}`;
/** O vetor da história, com datas relativas a hoje: duas linhas há 14 dias (80,0 e depois 79,6), 78,9 há 7 dias e 78,1 hoje. */
const seedVector = async (request: APIRequestContext) => {
  const seed = [
    { id: id(1), daysAgo: 14, weightKg: 80 }, { id: id(2), daysAgo: 14, weightKg: 79.6 },
    { id: id(3), daysAgo: 7, weightKg: 78.9, cm: { waistCm: 82 } }, { id: id(4), daysAgo: 0, weightKg: 78.1, cm: { waistCm: 81 } },
  ];
  expect((await request.post(`${API}/__measurements`, { data: { email: ONE, seed } })).status()).toBe(204);
};
/** Data em DD/MM/AAAA no fuso da equipe, `delta` dias a partir de hoje. */
const ddmm = (delta: number) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(Date.now() + delta * 86_400_000));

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

async function openEvolution(page: Page) {
  await page.getByRole('tab', { name: 'Evolução' }).click();
  await expect(page).toHaveURL(/\/evolucao$/);
}

const noHorizontalScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'sem rolagem horizontal a 360 px').toBeLessThanOrEqual(360);

test('sem (f): a aba pede a autorização e nada é gravado; "Ativar" abre a tela da autorização', async ({ page, request }) => {
  await signIn(page);
  await openEvolution(page);
  await expect(text(page, 'Diário de saúde')).toBeVisible();
  await expect(button(page, 'Registrar medidas')).toHaveCount(0);
  await expect(button(page, 'Agora não')).toBeVisible();
  await button(page, 'Ativar').click();
  await expect(page).toHaveURL(/\/perfil\/autorizacoes\/health_diary$/);
  expect(await serverItems(request)).toEqual([]);
});

test('critério 14: erro no campo preserva os outros; salvar sem internet deixa "1 pendente", que some com a rede', async ({ page, context, request }) => {
  await setDiary(request, 'granted');
  await signIn(page);
  await openEvolution(page);
  await expect(text(page, 'Registre pelo menos duas medidas para ver o gráfico.')).toBeVisible();
  await noHorizontalScroll(page);

  await context.setOffline(true);
  await button(page, 'Registrar medidas').click();
  await expect(page).toHaveURL(/\/evolucao\/nova$/);
  await expect(field(page, 'Data (DD/MM/AAAA)')).toHaveValue(ddmm(0));
  await field(page, 'Cintura (cm, opcional)').fill('82,5');
  for (const wrong of ['19,9', '400,1']) {
    await field(page, 'Peso (kg)').fill(wrong);
    await button(page, 'Salvar').click();
    await expect(text(page, 'Informe um peso entre 20 e 400 kg.')).toBeVisible();
    await expect(field(page, 'Cintura (cm, opcional)')).toHaveValue('82,5');
  }
  await field(page, 'Peso (kg)').fill('80.5');
  await button(page, 'Salvar').click();
  await expect(page).toHaveURL(/\/evolucao$/);
  await expect(pending(page)).toHaveText('1 pendente');
  await expect(text(page, `${ddmm(0)}: 80,5 kg`)).toBeVisible();
  expect(await serverItems(request)).toEqual([]);

  await context.setOffline(false);
  await expect(pending(page)).toBeHidden({ timeout: 60_000 });
  expect(await serverItems(request)).toEqual([expect.objectContaining({ weightKg: 80.5, waistCm: 82.5, rev: 1 })]);
});

test('critério 13 e 15: aparelho novo lê a rota 92; gráfico com rótulo, diferença e lista; o formulário mostra a diferença na hora', async ({ page, request }) => {
  await setDiary(request, 'granted');
  await seedVector(request);
  await signIn(page);
  await openEvolution(page);
  const chart = shown(page, page.getByRole('img', { name: `Gráfico de peso: 3 registros, de ${ddmm(-14)} a ${ddmm(0)}` }));
  await expect(chart).toBeVisible({ timeout: 30_000 });
  await expect(chart.locator('circle')).toHaveCount(3);
  await expect(shown(page, page.getByLabel('-1,5 kg desde o primeiro registro'))).toBeVisible();
  await expect(shown(page, page.getByLabel('-0,8 kg desde o último registro'))).toBeVisible();
  await expect(text(page, `${ddmm(-14)}: 79,6 kg`)).toBeVisible();
  await noHorizontalScroll(page);

  await shown(page, page.getByRole('radio', { name: 'Coxa' })).click();
  await expect(text(page, 'Registre pelo menos duas medidas para ver o gráfico.')).toBeVisible();
  await shown(page, page.getByRole('radio', { name: 'Cintura' })).click();
  await expect(shown(page, page.getByLabel('-1,0 cm desde o primeiro registro'))).toBeVisible();

  await button(page, 'Registrar medidas').click();
  await field(page, 'Peso (kg)').fill('77,5');
  await expect(text(page, '-2,1 kg desde o primeiro registro e -0,6 kg desde o último')).toBeVisible();
  await noHorizontalScroll(page);
});

test('critério 14: histórico edita com rev + 1 e apaga com confirmação', async ({ page, request }) => {
  await setDiary(request, 'granted');
  await seedVector(request);
  await signIn(page);
  await openEvolution(page);
  await expect(shown(page, page.getByRole('img'))).toBeVisible({ timeout: 30_000 });
  await shown(page, page.getByRole('link', { name: 'Ver histórico' })).click();
  await expect(page).toHaveURL(/\/evolucao\/historico$/);

  await button(page, `Editar a medida de ${ddmm(0)}, 78,1 kg`).click();
  await expect(page).toHaveURL(/\/evolucao\/nova\?id=/);
  await expect(field(page, 'Peso (kg)')).toHaveValue('78,1');
  await field(page, 'Peso (kg)').fill('78,4');
  await button(page, 'Salvar').click();
  await expect(page).toHaveURL(/\/evolucao\/historico$/);
  await expect.poll(async () => (await serverItems(request)).find((m) => m.id === id(4)), { timeout: 30_000 }).toMatchObject({ weightKg: 78.4, rev: 2 });

  await button(page, `Apagar a medida de ${ddmm(0)}, 78,4 kg`).click();
  await expect(text(page, `Apagar a medida de ${ddmm(0)}? Isso não tem volta.`)).toBeVisible();
  await button(page, 'Apagar').click();
  await expect(button(page, `Editar a medida de ${ddmm(0)}, 78,4 kg`)).toHaveCount(0);
  await expect.poll(async () => (await serverItems(request)).map((m) => m.id), { timeout: 30_000 }).toEqual([id(3), id(2), id(1)]);
});

test('critério 6b (L-55): medida sem internet sobrevive ao texto novo, fica retida e vai depois do novo aceite', async ({ page, context, request }) => {
  test.setTimeout(120_000); // espera a volta da rede e o pacote novo, como em `offline.spec.ts`
  await setDiary(request, 'granted');
  await signIn(page);
  await openEvolution(page);
  await context.setOffline(true);
  await button(page, 'Registrar medidas').click();
  await field(page, 'Peso (kg)').fill('81,3');
  await button(page, 'Salvar').click();
  await expect(pending(page)).toHaveText('1 pendente');

  // O texto de health_diary muda enquanto o aparelho está sem internet.
  await setDiary(request, 'stale');
  await context.setOffline(false);
  await expect(text(page, 'Autorização desativada')).toBeVisible({ timeout: 60_000 });
  await expect(text(page, /81,3/)).toHaveCount(0);
  expect(await serverItems(request)).toEqual([]);

  // Novo aceite: o pacote volta com granted e a medida guardada segue para o servidor.
  await setDiary(request, 'granted');
  await page.getByRole('tab', { name: 'Hoje' }).click();
  await openEvolution(page);
  await expect(text(page, `${ddmm(0)}: 81,3 kg`)).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await serverItems(request)).map((m) => m.weightKg), { timeout: 60_000 }).toEqual([81.3]);
});

test('revogar (f): a aba mostra "Autorização desativada" e nenhuma medida aparece', async ({ page, request }) => {
  await setDiary(request, 'granted');
  await seedVector(request);
  await signIn(page);
  await openEvolution(page);
  await expect(shown(page, page.getByRole('img'))).toBeVisible({ timeout: 30_000 });
  await setDiary(request, 'revoked');
  await page.getByRole('tab', { name: 'Hoje' }).click();
  await openEvolution(page);
  await expect(text(page, 'Autorização desativada')).toBeVisible({ timeout: 30_000 });
  await expect(shown(page, page.getByRole('img'))).toHaveCount(0);
  await expect(text(page, /78,1/)).toHaveCount(0);
  await expect(button(page, 'Registrar medidas')).toHaveCount(0);
});
