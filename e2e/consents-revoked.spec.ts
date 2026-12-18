import { resolve } from 'node:path';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

// HIST-ET-028, critério 7 (aparelho): o aluno revoga as seis autorizações sem apagar. Refeição, análise, medidas e álbum
// mostram "Autorização desativada" com o atalho da autorização e nenhum dado; o item de saúde pendente sai do aparelho;
// nenhuma operação de saúde nova sai da fila; treino e WOD continuam, também sem internet; nada de saúde vai para o console.
const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const ONE = 'aluno@exemplo.test';
const MEAL = 'refeicao-revogada-5c1e';
const WEIGHT = '83,7'; // medida enviada antes da revogação
const PENDING_WEIGHT = '84,2'; // medida que fica na fila do aparelho quando a revogação chega
/** Entidades de saúde da rota 64 (L-49, L-55). Depois da revogação, nenhuma delas pode chegar ao servidor. */
const HEALTH_ENTITIES = ['meal', 'measurement', 'pain_alert', 'album_photo'];
/** Nome na lista, tipo e se a tela oferece "Manter guardado, sem uso" (só os tipos com dado guardado). */
const SIX = [
  ['Análise de refeição por IA', 'meal_ai', false],
  ['Dados de saúde', 'health', true],
  ['Diário de saúde', 'health_diary', true],
  ['Álbum de evolução', 'album', true],
  ['Álbum para o treinador', 'album_coach', false],
  ['Estimativa de gordura', 'bodyfat', false],
] as const;

// As outras telas da pilha continuam montadas, marcadas com `inert`.
const shown = (page: Page, locator: Locator) => locator.and(page.locator(':not([inert] *)')).filter({ visible: true });
const button = (page: Page, name: string) => shown(page, page.getByRole('button', { name, exact: true }));
const link = (page: Page, name: string | RegExp) => shown(page, page.getByRole('link', { name: typeof name === 'string' ? new RegExp(`^${name}`) : name }));
const text = (page: Page, value: string | RegExp) => shown(page, page.getByText(value, typeof value === 'string' ? { exact: true } : undefined));
const field = (page: Page, label: string) => shown(page, page.getByLabel(label, { exact: true }));
const trainingCounter = (page: Page) => shown(page, page.getByTestId('pending-count'));
const measurementCounter = (page: Page) => shown(page, page.getByTestId('measurement-pending-count'));
/**
 * L-125: no react-native-web, o `Pressable` recebe `disabled` e `onPress` num efeito, depois da mudança no DOM.
 * Antes de clicar num botão que acabou de sair de `busy`, o teste espera dois quadros.
 */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
/** Data em DD/MM/AAAA no fuso da equipe, `delta` dias a partir de hoje. */
const ddmm = (delta: number) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(Date.now() + delta * 86_400_000));

const json = async <T>(request: APIRequestContext, path: string): Promise<T> => (await request.get(`${API}${path}`)).json() as Promise<T>;
const post = async (request: APIRequestContext, path: string, data: object) => expect((await request.post(`${API}${path}`, { data })).status()).toBe(204);
const trainingState = (request: APIRequestContext) => json<{ uniqueIds: number; duplicatesApplied: number; painAlertsReceived: number }>(request, '/__state');
const wodResults = async (request: APIRequestContext) => (await json<{ results: { resultKind: string }[] }>(request, '/__wod')).results;
const serverMeals = async (request: APIRequestContext) => (await json<{ meals: { id: string; description: string; photoId: string | null }[] }>(request, '/__meals')).meals;
const serverWeights = async (request: APIRequestContext) => (await json<{ items: { weightKg: number }[] }>(request, '/__measurements')).items.map(({ weightKg }) => weightKg);
const serverAlbum = async (request: APIRequestContext) => (await json<{ photos: unknown[] }>(request, `/__album?email=${encodeURIComponent(ONE)}`)).photos;
const serverConsents = async (request: APIRequestContext) =>
  Object.fromEntries((await json<{ consents: { kind: string; state: string }[] }>(request, `/__consents?email=${encodeURIComponent(ONE)}`)).consents.map(({ kind, state }) => [kind, state]));

test.beforeEach(async ({ page, request }) => {
  // Sem internet, as telas vêm do disco, como no aparelho (ver `offline.spec.ts`).
  await page.route('**/_expo/static/**', (route) => route.fulfill({ path: resolve('dist-web', `.${decodeURIComponent(new URL(route.request().url()).pathname)}`) }));
  await request.post(`${API}/__reset`);
  await post(request, '/__control', { trainingWeekFor: ONE });
  await post(request, '/__consents', { email: ONE }); // as seis concedidas, como o teste da API faz por SQL
  await post(request, '/__meals', { realPhotoAi: true });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
});

/** JPEG de 1200 × 900 feito no navegador. */
async function photo(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 900;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#4080c0';
    g.fillRect(0, 0, 1200, 900);
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]!;
  });
  return Buffer.from(base64, 'base64');
}

async function choosePhoto(page: Page) {
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Galeria').click();
  await (await chooser).setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await photo(page) });
  await expect(text(page, 'Foto pronta para enviar.')).toBeVisible();
  await settle(page);
}

async function openConsents(page: Page) {
  await page.getByRole('tab', { name: 'Perfil' }).click();
  await link(page, 'Autorizações').click();
  await expect(page).toHaveURL(/\/perfil\/autorizacoes$/);
}

/** Revoga pela tela da autorização, com a escolha padrão "Manter guardado, sem uso", e confere o corpo da rota 39. */
async function revoke(page: Page, [name, kind, erasable]: (typeof SIX)[number]) {
  await link(page, `${name}. Ativa`).click();
  await expect(page).toHaveURL(new RegExp(`/perfil/autorizacoes/${kind}$`));
  await expect(text(page, 'Estado: Ativa')).toBeVisible();
  if (erasable) await expect(shown(page, page.getByRole('radio', { name: 'Manter guardado, sem uso' }))).toBeChecked();
  const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url() === `${API}/v1/athletes/me/consents`);
  await button(page, 'Revogar autorização').click();
  await expect(text(page, 'Estado: Revogada')).toBeVisible();
  expect((await sent).postDataJSON()).toEqual({ kind, textVersion: 1, decision: 'revoked', ...(erasable ? { eraseData: false } : {}) });
  await page.goBack();
  await expect(link(page, `${name}. Revogada`)).toBeVisible();
}

test('critério 7: as seis revogadas sem apagar; telas de saúde sem dado, fila sem saúde, treino e WOD seguem sem internet', async ({ page, context, request }) => {
  test.setTimeout(240_000);
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  // Lotes da rota 64 que chegaram ao servidor, e se a primeira revogação já tinha acontecido.
  let revoked = false;
  const batches: { afterRevocation: boolean; entities: string[] }[] = [];
  page.on('response', (response) => {
    if (!response.url().endsWith('/v1/sync/batch') || response.request().method() !== 'POST') return;
    const ops = (response.request().postDataJSON() as { ops: { entity: string }[] }).ops;
    batches.push({ afterRevocation: revoked, entities: ops.map(({ entity }) => entity) });
  });

  const pack = page.waitForResponse((response) => response.url().endsWith('/v1/athletes/me/offline-pack') && response.status() === 200);
  await page.getByLabel('E-mail').fill(ONE);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
  await pack;

  // 1. Treino: sessão e uma série.
  await button(page, 'Começar treino').click();
  const firstSet = shown(page, page.locator('[aria-label="Série 1: Agachamento"]'));
  await firstSet.getByLabel('Repetições').fill('5');
  await firstSet.getByLabel('Carga (kg)').fill('40');
  await button(page, 'Salvar a série 1 de Agachamento').click();
  await expect.poll(async () => (await trainingState(request)).uniqueIds, { timeout: 30_000 }).toBe(2);

  // 2. WOD: resultado do "Fran de teste".
  await page.getByRole('tab', { name: 'Treino' }).click();
  await link(page, /^Abrir o treino Fran de teste/).click();
  await shown(page, page.getByRole('radio', { name: 'Rx' })).click();
  await field(page, 'Tempo (m:ss)').fill('9:30');
  await button(page, 'Salvar resultado').click();
  await expect.poll(async () => (await wodResults(request)).length, { timeout: 30_000 }).toBe(1);

  // 3. Refeição com foto.
  await page.getByRole('tab', { name: 'Refeições' }).click();
  await button(page, 'Nova refeição').click();
  await shown(page, page.getByRole('radio', { name: 'Almoço' })).click();
  await field(page, 'O que você comeu').fill(MEAL);
  await choosePhoto(page);
  await button(page, 'Salvar').click();
  await expect(page).toHaveURL(/\/refeicoes$/);
  await expect.poll(async () => (await serverMeals(request))[0]?.photoId ?? null, { timeout: 30_000 }).toMatch(/^00000000-0000-7000-8000-0000230/);
  const [meal] = await serverMeals(request);

  // 4. Análise da foto (a chave `realPhotoAi` está ligada no servidor falso).
  await text(page, new RegExp(MEAL)).click();
  await expect(page).toHaveURL(new RegExp(`/refeicoes/${meal!.id}$`));
  await button(page, 'Analisar').click();
  await expect(shown(page, page.getByRole('heading', { name: 'Estimativa da IA' }))).toBeVisible({ timeout: 30_000 });
  await page.goBack();
  await expect(page).toHaveURL(/\/refeicoes$/);

  // 5. Medida.
  await page.getByRole('tab', { name: 'Evolução' }).click();
  await button(page, 'Registrar medidas').click();
  await field(page, 'Peso (kg)').fill(WEIGHT);
  await button(page, 'Salvar').click();
  await expect(page).toHaveURL(/\/evolucao$/);
  await expect.poll(() => serverWeights(request), { timeout: 30_000 }).toEqual([83.7]);

  // 6. Foto do álbum.
  await button(page, 'Álbum de evolução').click();
  await button(page, 'Adicionar foto').click();
  await shown(page, page.getByRole('radio', { name: 'Frente' })).click();
  await choosePhoto(page);
  await button(page, 'Enviar foto').click();
  await expect(page).toHaveURL(/\/evolucao\/album$/);
  const tile = `Abrir a foto de frente de ${ddmm(0)}`;
  await expect(shown(page, page.getByRole('link', { name: tile, exact: true }))).toBeVisible();
  expect(await serverAlbum(request)).toHaveLength(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/evolucao$/);

  // 7. Uma medida fica na fila do aparelho: o envio falha até a revogação chegar (L-49).
  await page.route('**/v1/sync/batch', (route) => route.abort('internetdisconnected'));
  await button(page, 'Registrar medidas').click();
  await field(page, 'Peso (kg)').fill(PENDING_WEIGHT);
  await button(page, 'Salvar').click();
  await expect(page).toHaveURL(/\/evolucao$/);
  await expect(measurementCounter(page)).toHaveText('1 pendente');

  // 8. Revoga (b) primeiro: a análise mostra o motivo e o atalho, sem a estimativa.
  await openConsents(page);
  revoked = true;
  await revoke(page, SIX[0]);
  await page.getByRole('tab', { name: 'Refeições' }).click(); // a aba lê o pacote de novo
  await text(page, new RegExp(MEAL)).click();
  await expect(text(page, 'Para analisar a foto por IA, ative a autorização de análise por IA. Ela envia a foto ao exterior. Você pode preencher à mão.')).toBeVisible({ timeout: 30_000 });
  await expect(shown(page, page.getByRole('heading', { name: 'Estimativa da IA' }))).toHaveCount(0);
  await expect(button(page, 'Analisar')).toHaveCount(0);
  await button(page, 'Ativar a autorização').click();
  await expect(page).toHaveURL(/\/perfil\/autorizacoes\/meal_ai$/);
  await expect(text(page, 'Estado: Revogada')).toBeVisible();

  // 9. Revoga as outras cinco, sem apagar.
  await page.getByRole('tab', { name: 'Perfil' }).click(); // a aba já aberta volta ao começo da pilha
  await link(page, 'Autorizações').click();
  for (const one of SIX.slice(1)) await revoke(page, one);
  expect(await serverConsents(request)).toEqual(Object.fromEntries(SIX.map(([, kind]) => [kind, 'revoked'])));

  // 10. Medidas: motivo e atalho; nenhuma medida; a pendente saiu do aparelho.
  await page.getByRole('tab', { name: 'Evolução' }).click();
  await expect(text(page, 'Autorização desativada')).toBeVisible({ timeout: 30_000 });
  await expect(text(page, 'As medidas ficam escondidas e nada novo é guardado até você ativar a autorização de novo.')).toBeVisible();
  await expect(text(page, new RegExp(`${WEIGHT}|${PENDING_WEIGHT}`))).toHaveCount(0);
  await expect(shown(page, page.getByTestId('measurement-chart'))).toHaveCount(0);
  await expect(measurementCounter(page)).toHaveCount(0);
  await expect(button(page, 'Registrar medidas')).toHaveCount(0);
  await page.unroute('**/v1/sync/batch');
  await button(page, 'Ativar').click();
  await expect(page).toHaveURL(/\/perfil\/autorizacoes\/health_diary$/);
  await page.getByRole('tab', { name: 'Evolução' }).click();
  await expect(page).toHaveURL(/\/evolucao$/);

  // 11. Álbum: motivo e atalho; nenhuma foto nem botão de adicionar.
  await button(page, 'Álbum de evolução').click();
  await expect(page).toHaveURL(/\/evolucao\/album$/);
  await expect(text(page, 'As fotos ficam escondidas e nenhuma foto nova é guardada até você ativar a autorização de novo.')).toBeVisible({ timeout: 30_000 });
  await expect(text(page, 'Autorização desativada')).toBeVisible();
  await expect(shown(page, page.getByRole('link', { name: tile, exact: true }))).toHaveCount(0);
  await expect(button(page, 'Adicionar foto')).toHaveCount(0);
  await button(page, 'Ativar').click();
  await expect(page).toHaveURL(/\/perfil\/autorizacoes\/album$/);

  // 12. Análise (a tela da refeição) e refeições: motivo e atalho do diário; nenhuma refeição nem estimativa.
  await page.getByRole('tab', { name: 'Refeições' }).click();
  await expect(page).toHaveURL(new RegExp(`/refeicoes/${meal!.id}$`));
  await expect(text(page, 'Autorização desativada')).toBeVisible({ timeout: 30_000 });
  await expect(text(page, 'As refeições ficam escondidas e nada novo é guardado até você ativar a autorização de novo.')).toBeVisible();
  await expect(shown(page, page.getByRole('heading', { name: 'Análise por IA' }))).toHaveCount(0);
  await expect(shown(page, page.getByRole('heading', { name: 'Estimativa da IA' }))).toHaveCount(0);
  await expect(button(page, 'Analisar')).toHaveCount(0);
  await expect(shown(page, page.getByLabel('O que você comeu'))).toHaveCount(0);
  await page.getByRole('tab', { name: 'Refeições' }).click(); // a aba já aberta volta à lista
  await expect(page).toHaveURL(/\/refeicoes$/);
  await expect(text(page, 'Autorização desativada')).toBeVisible();
  await expect(text(page, new RegExp(MEAL))).toHaveCount(0);
  await expect(button(page, 'Nova refeição')).toHaveCount(0);
  await button(page, 'Ativar').click();
  await expect(page).toHaveURL(/\/perfil\/autorizacoes\/health_diary$/);

  // 13. Treino e WOD seguem sem internet e chegam ao servidor quando a rede volta.
  await context.setOffline(true);
  await page.getByRole('tab', { name: 'Hoje' }).click();
  const secondSet = shown(page, page.locator('[aria-label="Série 2: Agachamento"]'));
  await secondSet.getByLabel('Repetições').fill('5');
  await secondSet.getByLabel('Carga (kg)').fill('45');
  await button(page, 'Salvar a série 2 de Agachamento').click();
  await expect(trainingCounter(page)).toHaveText('1 para enviar');
  await page.getByRole('tab', { name: 'Treino' }).click();
  await page.getByRole('tab', { name: 'Treino' }).click(); // volta à lista
  await link(page, /^Abrir o treino AMRAP de teste/).click();
  await shown(page, page.getByRole('radio', { name: 'Rx' })).click();
  await field(page, 'Rodadas completas').fill('6');
  await field(page, 'Repetições extras').fill('4');
  await button(page, 'Salvar resultado').click();
  await expect(trainingCounter(page)).toHaveText('2 para enviar');
  await context.setOffline(false);
  await expect(trainingCounter(page)).toBeHidden({ timeout: 60_000 });
  expect((await trainingState(request)).uniqueIds).toBe(3); // a sessão e as duas séries
  expect((await trainingState(request)).duplicatesApplied).toBe(0);
  expect((await wodResults(request)).map(({ resultKind }) => resultKind).sort()).toEqual(['rounds_reps', 'time']);

  // 14. Revogar sem apagar: o servidor guarda tudo, sem uso; a medida da fila nunca chegou.
  expect(await serverMeals(request)).toEqual([expect.objectContaining({ id: meal!.id, description: MEAL })]);
  expect(await serverWeights(request)).toEqual([83.7]);
  expect(await serverAlbum(request)).toHaveLength(1);
  // Nenhuma operação de saúde chegou ao servidor depois da primeira revogação; treino e WOD chegaram.
  const after = batches.filter(({ afterRevocation }) => afterRevocation).flatMap(({ entities }) => entities);
  expect(after.filter((entity) => HEALTH_ENTITIES.includes(entity))).toEqual([]);
  expect(after.every((entity) => ['session', 'set', 'wod_result'].includes(entity))).toBe(true);
  expect(after).toEqual(expect.arrayContaining(['set', 'wod_result']));
  expect((await trainingState(request)).painAlertsReceived).toBe(0);
  // Nada de saúde no console.
  const printed = logs.join('\n');
  for (const secret of [MEAL, WEIGHT, PENDING_WEIGHT, '83.7', '84.2', 'base64', 'Arroz', meal!.photoId!]) expect(printed).not.toContain(secret);
});
