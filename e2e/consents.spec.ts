import { expect, test, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const NAMES = ['Dados de saúde', 'Diário de saúde', 'Análise de refeição por IA', 'Álbum de evolução', 'Álbum para o treinador', 'Estimativa de gordura'];

// A tela de baixo da pilha continua montada, e escondida.
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
const link = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(`^${name}`) }).filter({ visible: true });
const text = (page: Page, value: string) => page.getByText(value, { exact: true }).filter({ visible: true });

test.beforeEach(async ({ page, request }) => {
  await request.post(`${API}/__reset`);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('aluno@exemplo.test');
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
  await page.getByRole('tab', { name: 'Perfil' }).click();
});

/** A seta de voltar fica fora da medida: na web quem a desenha é a biblioteca de rotas; no aparelho o cabeçalho é o do sistema. */
async function expectFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  for (const target of await page.locator('[role=button]:visible, button:visible, [role=radio]:visible, [role=link]:not([aria-label$=", back"]):visible').all()) {
    const box = await target.boundingBox();
    const name = await target.getAttribute('aria-label');
    expect(box?.height, `altura de ${name}`).toBeGreaterThanOrEqual(44);
    expect(box?.width, `largura de ${name}`).toBeGreaterThanOrEqual(44);
  }
}

test('ativar e revogar em três toques a partir do Perfil; a lista mostra o estado novo na volta', async ({ page }) => {
  await link(page, 'Autorizações').click();
  await expect(page.getByRole('listitem').filter({ visible: true })).toHaveCount(6);
  await expectFits(page);
  await link(page, 'Dados de saúde').click();
  await expect(text(page, 'Texto de teste de health, versão 1.')).toBeVisible();
  await button(page, 'Ativar').click();
  await expect(text(page, 'Estado: Ativa')).toBeVisible();
  await page.goBack();
  await expect(link(page, 'Dados de saúde. Ativa')).toBeVisible();
  await page.goBack();

  await link(page, 'Autorizações').click(); // 1
  await link(page, 'Dados de saúde').click(); // 2
  await expect(page.getByRole('radio', { name: 'Manter guardado, sem uso' })).toBeChecked();
  await expectFits(page);
  const sent = page.waitForRequest((request) => request.method() === 'POST' && request.url() === `${API}/v1/athletes/me/consents`);
  await button(page, 'Revogar autorização').click(); // 3
  await expect(text(page, 'Estado: Revogada')).toBeVisible();
  expect((await sent).postDataJSON()).toEqual({ kind: 'health', textVersion: 1, decision: 'revoked', eraseData: false });
  await page.goBack();
  await expect(link(page, 'Dados de saúde. Revogada')).toBeVisible();
});

test('recusar as seis não bloqueia a aba "Hoje" nem a ficha', async ({ page }) => {
  await link(page, 'Autorizações').click();
  for (const name of NAMES) {
    await link(page, name).click();
    await button(page, 'Agora não').click();
    await expect(text(page, 'Estado: Recusada')).toBeVisible();
    await page.goBack();
    await expect(link(page, `${name}. Recusada`)).toBeVisible();
  }
  await page.goBack();
  await page.getByRole('tab', { name: 'Hoje' }).click();
  await expect(text(page, 'Nenhuma semana publicada.')).toBeVisible();
  await page.getByRole('tab', { name: 'Perfil' }).click();
  await link(page, 'Minha ficha').click();
  await expect(text(page, 'Força')).toBeVisible();
});

test('texto novo durante a leitura: a tela mostra a versão nova e só então aceita; função desligada não grava', async ({ page, request }) => {
  await link(page, 'Autorizações').click();
  await link(page, 'Dados de saúde').click();
  await expect(text(page, 'Texto de teste de health, versão 1.')).toBeVisible();
  await request.post(`${API}/__new-health-text`);
  await button(page, 'Ativar').click();
  await expect(text(page, 'Texto de teste de health, versão 2.')).toBeVisible();
  await expect(page.getByRole('alert').filter({ visible: true })).toHaveText('O texto desta autorização mudou. Leia a nova versão.');
  await expect(text(page, 'Estado: Ainda não respondeu')).toBeVisible();
  await button(page, 'Ativar').click();
  await expect(text(page, 'Estado: Ativa')).toBeVisible();
  await page.goBack();

  await link(page, 'Estimativa de gordura').click();
  await button(page, 'Ativar').click();
  await expect(page.getByRole('alert').filter({ visible: true })).toHaveText('Esta função ainda não está disponível.');
  await expect(text(page, 'Estado: Ainda não respondeu')).toBeVisible();
});
