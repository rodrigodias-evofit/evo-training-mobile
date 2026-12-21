import { expect, test, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const NOTE = 'Sentinela de nota: dói ao levantar o braço';

// A tela de baixo da pilha continua montada, e escondida.
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
const link = (page: Page, name: string) => page.getByRole('link', { name }).filter({ visible: true });
const text = (page: Page, value: string) => page.getByText(value, { exact: true }).filter({ visible: true });
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true }).filter({ visible: true });
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true }).filter({ visible: true });

test.beforeEach(async ({ page, request }) => {
  await request.post(`${API}/__reset`);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('aluno@exemplo.test');
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
  await page.getByRole('tab', { name: 'Perfil' }).click();
  await link(page, 'Minha ficha').click();
});

/** A seta de voltar fica fora da medida: na web quem a desenha é a biblioteca de rotas; no aparelho o cabeçalho é o do sistema. */
async function expectFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  const targets = '[role=button]:visible, button:visible, [role=radio]:visible, [role=switch]:visible, [role=link]:not([aria-label$=", back"]):visible, input:visible, textarea:visible';
  for (const target of await page.locator(targets).all()) {
    const box = await target.boundingBox();
    const name = await target.getAttribute('aria-label');
    expect(box?.height, `altura de ${name}`).toBeGreaterThanOrEqual(44);
    expect(box?.width, `largura de ${name}`).toBeGreaterThanOrEqual(44);
  }
}

test('dados do treino na ficha; a chave do quadro começa desligada, volta sem rede e grava com rede', async ({ page, context }) => {
  for (const value of ['Força', 'Não informado', 'Barra, Halter']) await expect(text(page, value)).toBeVisible();
  await expectFits(page);
  const board = page.getByRole('switch', { name: 'Aparecer no quadro da turma' });
  await expect(board).not.toBeChecked();
  await context.setOffline(true);
  await board.click();
  await expect(page.getByRole('alert').filter({ visible: true })).toHaveText('Você está sem internet. A mudança não foi salva.');
  await expect(board).not.toBeChecked();
  await context.setOffline(false);
  await board.click();
  await expect(board).toBeChecked();
  await expect(board).toBeEnabled();
  await page.goBack();
  await link(page, 'Minha ficha').click();
  await expect(page.getByRole('switch', { name: 'Aparecer no quadro da turma' }).filter({ visible: true })).toBeChecked();
});

test('lesão: sem a autorização a tela leva a ela; depois o aluno registra e encerra, e a nota não fica no aparelho nem no log', async ({ page, context }) => {
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  await link(page, 'Minhas lesões').click();
  await expect(text(page, 'Autorização de dados de saúde desativada. Suas lesões ficam guardadas, sem uso.')).toBeVisible();
  await expect(button(page, 'Nova lesão')).toBeDisabled();
  await expectFits(page);
  await button(page, 'Ativar de novo').click();
  await expect(page).toHaveURL(/\/perfil\/autorizacoes\/health$/);
  await button(page, 'Ativar').click();
  await expect(text(page, 'Estado: Ativa')).toBeVisible();
  await page.goBack();

  await button(page, 'Nova lesão').click();
  await expectFits(page);
  await button(page, 'Salvar lesão').click();
  await expect(text(page, 'Escolha a região do corpo.')).toBeVisible();
  await radio(page, 'Ombro').click();
  await field(page, 'Nota (opcional)').fill(NOTE);
  await button(page, 'Salvar lesão').click();
  await expect(text(page, NOTE)).toBeVisible();

  const stored = await page.evaluate(async () => JSON.stringify([
    { ...localStorage }, { ...sessionStorage }, document.cookie, window.location.href, window.history.state, (await indexedDB.databases()).map((db) => db.name),
  ]));
  expect(stored).not.toContain('Sentinela');
  expect(JSON.stringify(await context.storageState({ indexedDB: true }))).not.toContain('Sentinela');
  await button(page, /^Encerrar lesão: Ombro/).click();
  await button(page, 'Sim, encerrar a lesão').click();
  await expect(text(page, 'Encerrada')).toBeVisible();
  await expect(button(page, /^Encerrar lesão/)).toHaveCount(0);
  expect(logs.join('\n')).not.toContain('Sentinela');
});

test('marca: peso com vírgula, limite da API e confirmação do valor fora do comum', async ({ page }) => {
  await link(page, 'Minhas marcas').click();
  await expect(text(page, 'Nenhuma marca registrada.')).toBeVisible();

  const fill = async (kg: string) => {
    await button(page, 'Nova marca').click();
    await field(page, 'Exercício de força').fill('agacha');
    await button(page, 'Buscar exercício').click();
    await radio(page, 'Agachamento').click();
    await field(page, 'Peso em kg').fill(kg);
    await button(page, 'Salvar marca').click();
  };
  await fill('1000');
  await expect(text(page, 'Este peso não é aceito. Confira o valor.')).toBeVisible();
  await expectFits(page);
  await field(page, 'Peso em kg').fill('82,5');
  await button(page, 'Salvar marca').click();
  await expect(text(page, 'A marca de Agachamento foi salva.')).toBeVisible();
  await expect(text(page, '82,5 kg')).toBeVisible();

  await fill('107,26'); // 82,5 × 1,30 = 107,25
  await expect(text(page, 'Marca anterior: 82,5 kg.')).toBeVisible();
  await expectFits(page);
  await button(page, 'Confirmar').click();
  await expect(text(page, '107,26 kg')).toBeVisible();
});
