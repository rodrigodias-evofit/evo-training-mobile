import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const code = (name: string) => `00000000-0000-7000-8000-000000000100.${name.padEnd(43, '0')}`;

test.beforeEach(({ request }) => request.post(`${API}/__reset`));

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
// O login continua montado, e escondido, embaixo da tela aberta por cima dele.
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });

async function openInvite(page: Page, text: string) {
  await page.goto('/login');
  await button(page, 'Tenho um convite').click();
  await expect(page).toHaveURL(/\/invite$/);
  await field(page, 'Link ou código do convite').fill(text);
  await button(page, 'Continuar').click();
}

async function fillAnswer(page: Page, birth: string) {
  await field(page, 'Nome completo').fill('Aluno Convidado');
  await field(page, 'Senha').fill(PASSWORD);
  await field(page, 'Data de nascimento (dia, mês e ano)').pressSequentially(birth);
  await page.getByRole('checkbox', { name: 'Halter' }).click();
  await page.getByRole('checkbox', { name: 'Li e aceito: Termos de uso' }).click();
  await page.getByRole('checkbox', { name: 'Li e aceito: Aviso de privacidade' }).click();
}

async function expectNotStored(page: Page, context: BrowserContext, secret: string) {
  const stored = await page.evaluate(async () => JSON.stringify([
    { ...localStorage }, { ...sessionStorage }, document.cookie, window.location.href, window.history.state, document.documentElement.outerHTML,
    (await indexedDB.databases()).map((db) => db.name),
  ]));
  expect(stored).not.toContain(secret);
  expect(JSON.stringify(await context.storageState({ indexedDB: true }))).not.toContain(secret);
}

async function expectFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  for (const target of await page.locator('input:visible, [role=button]:visible, button:visible, [role=checkbox]:visible').all()) {
    const box = await target.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
}

test('aluno aceita o convite pelo link e entra; o código não fica guardado nem vai para o log', async ({ page, context, request }) => {
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  await page.setViewportSize({ width: 360, height: 740 });
  const token = code('convite-aluno');
  await openInvite(page, `https://web.exemplo.test/invite/${token}`);
  await expect(page.getByText('Equipe: Equipe Exemplo')).toBeVisible();
  await expect(page.getByText('Convite enviado para c***@exemplo.test')).toBeVisible();
  await expectFits(page);
  await expectNotStored(page, context, token);

  await fillAnswer(page, '20051990');
  await expect(field(page, 'Data de nascimento (dia, mês e ano)')).toHaveValue('20/05/1990');
  await button(page, 'Criar conta').click();
  await expect(page).toHaveURL(/\/hoje$/);
  await expect(page.getByText('Nenhuma semana publicada.')).toBeVisible();
  await expectNotStored(page, context, token);
  expect(logs.join('\n')).not.toContain(token);
  await page.getByRole('tab', { name: 'Perfil' }).click();
  await page.getByRole('link', { name: 'Minha ficha' }).click();
  await expect(page.getByText('Halter', { exact: true })).toBeVisible();
  await button(page, 'Editar equipamentos').click();
  await page.getByRole('checkbox', { name: 'Só peso do corpo' }).click();
  await button(page, 'Salvar equipamentos').click();
  await expect(page.getByText('Seu treinador já pode ver a lista atualizada.')).toBeVisible();
  await page.goBack();
  await page.getByRole('link', { name: 'Minha ficha' }).click();
  await expect(page.getByText('Nenhum item marcado. O sistema usa só peso do corpo.')).toBeVisible();
  expect((await request.post(`${API}/v1/auth/invites/inspect`, { data: { token } })).status()).toBe(410);
});

test('menor de 18 anos recebe a mensagem, e o convite continua valendo', async ({ page, request }) => {
  const sent: string[] = [];
  page.on('request', (sentRequest) => sent.push(sentRequest.url()));
  await openInvite(page, code('convite-aluno'));
  await fillAnswer(page, `0101${new Date().getFullYear() - 17}`);
  await button(page, 'Criar conta').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Esta versão atende só maiores de 18 anos.' })).toBeVisible();
  await expect(page).toHaveURL(/\/invite$/);
  expect(sent.filter((url) => url.endsWith('/invites/accept'))).toEqual([]);
  expect((await request.post(`${API}/v1/auth/invites/inspect`, { data: { token: code('convite-aluno') } })).status()).toBe(200);
});

test('convite de treinador explica que a conta é da web e não é consumido', async ({ page, request }) => {
  const sent: string[] = [];
  page.on('request', (sentRequest) => sent.push(sentRequest.url()));
  await openInvite(page, code('convite-treinador'));
  await expect(page.getByText('Este convite é para usar na web.')).toBeVisible();
  await expect(button(page, 'Criar conta')).toHaveCount(0);
  await expectFits(page);
  expect(sent.filter((url) => url.endsWith('/invites/accept'))).toEqual([]);
  expect((await request.post(`${API}/v1/auth/invites/inspect`, { data: { token: code('convite-treinador') } })).status()).toBe(200);
  await button(page, 'Voltar para o login').click();
  await expect(page).toHaveURL(/\/login$/);
});

test('convite usado e e-mail em uso mostram o motivo', async ({ page }) => {
  await openInvite(page, code('convite-usado'));
  await expect(page.getByRole('alert').filter({ hasText: 'Este link não vale mais. Peça um novo convite ao administrador.' })).toBeVisible();
  await field(page, 'Link ou código do convite').fill(code('convite-email-em-uso'));
  await button(page, 'Continuar').click();
  await fillAnswer(page, '20051990');
  await button(page, 'Criar conta').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Não foi possível usar este e-mail.' })).toBeVisible();
  await expect(page).toHaveURL(/\/invite$/);
});

test('com um aluno conectado, o convite não abre e a conta dele continua', async ({ page, request }) => {
  await page.goto('/login');
  await field(page, 'E-mail').fill('aluno@exemplo.test');
  await field(page, 'Senha').fill(PASSWORD);
  await button(page, 'Entrar').click();
  await expect(page).toHaveURL(/\/hoje$/);
  for (const path of ['/invite', '/reset-request', '/reset-confirm']) {
    await page.evaluate((to) => {
      window.history.pushState(null, '', to);
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    }, path);
    await expect(page).toHaveURL(/\/hoje$/);
    await expect(page.getByText('Nenhuma semana publicada.')).toBeVisible();
  }
  expect((await request.post(`${API}/v1/auth/invites/inspect`, { data: { token: code('convite-aluno') } })).status()).toBe(200);
});

test('redefinição: mesma mensagem com e sem cadastro, troca a senha e entra com a nova', async ({ page, context }) => {
  const token = code('redefinicao');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
  await button(page, 'Esqueci a senha').click();
  await expect(page).toHaveURL(/\/reset-request$/);
  await expectFits(page);
  for (const email of ['ninguem@exemplo.test', 'aluno@exemplo.test']) {
    await field(page, 'E-mail').fill(email);
    const answer = page.waitForResponse(`${API}/v1/auth/password-reset/request`);
    await button(page, 'Enviar link').click();
    expect((await answer).status()).toBe(202);
    await expect(page.getByText('Se o e-mail estiver cadastrado, enviamos um link.')).toBeVisible();
  }
  await button(page, 'Já tenho o link').click();
  await expect(page).toHaveURL(/\/reset-confirm$/);
  await expectFits(page);
  await field(page, 'Link ou código da redefinição').fill(`https://web.exemplo.test/reset?token=${token}`);
  await field(page, 'Nova senha').fill('senha-nova-de-teste');
  await button(page, 'Trocar a senha').click();
  await expect(page.getByText('A senha foi trocada.')).toBeVisible();
  await expectNotStored(page, context, token);

  await button(page, 'Ir para o login').click();
  await expect(page).toHaveURL(/\/login$/);
  await field(page, 'E-mail').fill('aluno@exemplo.test');
  await field(page, 'Senha').fill('senha-nova-de-teste');
  await button(page, 'Entrar').click();
  await expect(page).toHaveURL(/\/hoje$/);
});
