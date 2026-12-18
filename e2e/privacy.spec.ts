import { resolve } from 'node:path';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

// HIST-ET-027, critério 19 (aparelho): exportar, apagar a conta, histórico de acesso, aviso e "Meus dados pessoais".
const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const ONE = 'aluno@exemplo.test';
const WRONG = 'senha-errada-sentinela-55';

// As outras telas da pilha continuam montadas, marcadas com `inert`.
const shown = (page: Page, locator: Locator) => locator.and(page.locator(':not([inert] *)')).filter({ visible: true });
const button = (page: Page, name: string | RegExp) => shown(page, page.getByRole('button', { name, exact: typeof name === 'string' }));
const link = (page: Page, name: string) => shown(page, page.getByRole('link', { name, exact: true }));
const text = (page: Page, value: string) => shown(page, page.getByText(value, { exact: true }));
const field = (page: Page, label: string) => shown(page, page.getByLabel(label, { exact: true }));
const alert = (page: Page) => shown(page, page.getByRole('alert'));

const privacyState = async (request: APIRequestContext) =>
  (await (await request.get(`${API}/__privacy`)).json()) as { downloads: number; erased: string[]; people: string[] };
const seed = async (request: APIRequestContext, data: object) =>
  expect((await request.post(`${API}/__privacy`, { data: { email: ONE, ...data } })).status()).toBe(204);

test.beforeEach(async ({ page, request }) => {
  // Sem internet, as telas vêm do disco, como no aparelho (ver `offline.spec.ts`).
  await page.route('**/_expo/static/**', (route) => route.fulfill({ path: resolve('dist-web', `.${decodeURIComponent(new URL(route.request().url()).pathname)}`) }));
  await request.post(`${API}/__reset`);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
});

async function signIn(page: Page, email = ONE) {
  const pack = page.waitForResponse((response) => response.url().endsWith('/v1/athletes/me/offline-pack') && response.status() === 200);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
  await pack;
}

async function openPrivacy(page: Page, item?: string) {
  await page.getByRole('tab', { name: 'Perfil' }).click();
  await link(page, 'Privacidade e meus dados').click();
  await expect(page).toHaveURL(/\/perfil\/privacidade$/);
  if (item) await link(page, item).click();
}

/** 360 px sem rolagem horizontal; todo alvo de toque com 44 px e rótulo. A seta de voltar é da biblioteca de rotas. */
async function expectFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  const targets = '[role=button]:visible, button:visible, [role=checkbox]:visible, [role=link]:not([aria-label$=", back"]):visible, input:visible';
  for (const target of await page.locator(targets).and(page.locator(':not([inert] *)')).all()) {
    const box = await target.boundingBox();
    const name = await target.getAttribute('aria-label');
    expect(name, 'rótulo').toBeTruthy();
    expect(box?.height, `altura de ${name}`).toBeGreaterThanOrEqual(44);
    expect(box?.width, `largura de ${name}`).toBeGreaterThanOrEqual(44);
  }
}

test('menu e aviso: com internet o aviso mostra o texto e o contato; sem internet, a última cópia', async ({ page, context }) => {
  await signIn(page);
  await openPrivacy(page);
  for (const name of ['Meus dados pessoais', 'Baixar meus dados', 'Quem acessou meus dados', 'Apagar minha conta', 'Aviso de privacidade', 'Autorizações']) {
    await expect(link(page, name)).toBeVisible();
  }
  await expectFits(page);
  await link(page, 'Aviso de privacidade').click();
  await expect(text(page, 'Quais dados guardamos')).toBeVisible();
  await expect(text(page, 'Contato de Privacidade, privacidade@exemplo.test')).toBeVisible();
  await expect(text(page, 'Dados de saúde')).toBeVisible();
  await expectFits(page);

  await page.goBack();
  await context.setOffline(true);
  await link(page, 'Aviso de privacidade').click();
  await expect(text(page, 'Você está sem internet. Esta é a última cópia guardada no aparelho.')).toBeVisible();
  await expect(text(page, 'Quais dados guardamos')).toBeVisible();
  await expect(text(page, 'Contato de Privacidade, privacidade@exemplo.test')).toBeVisible();
});

test('exportar: pede, vê "Em preparo" e "Pronto"; baixar pede a senha; senha errada recusa; a certa abre o link no navegador', async ({ page, context, request }) => {
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  await signIn(page);
  await openPrivacy(page, 'Baixar meus dados');
  await expect(text(page, 'Você ainda não pediu uma cópia dos seus dados.')).toBeVisible();
  await expectFits(page);
  await button(page, 'Pedir cópia dos meus dados').click();
  await expect(text(page, 'Pedido recebido. A cópia fica pronta em até 24 horas.')).toBeVisible();
  await expect(text(page, 'Estado: Em preparo')).toBeVisible();
  await expect(button(page, 'Pedir cópia dos meus dados')).toBeDisabled();
  await expect(text(page, 'Já existe uma cópia em preparo. Aguarde ela ficar pronta.')).toBeVisible();

  await seed(request, { ready: true });
  await page.goBack();
  await link(page, 'Baixar meus dados').click();
  await expect(text(page, 'Estado: Pronto')).toBeVisible();
  await button(page, /^Baixar a cópia pedida em/).click();
  const password = field(page, 'Senha atual');
  await expect(password).toHaveAttribute('type', 'password');
  await password.fill(WRONG);
  await button(page, 'Abrir o arquivo').click();
  await expect(alert(page)).toHaveText('Senha incorreta.');
  await expect(password).toHaveValue('');
  expect((await privacyState(request)).downloads).toBe(0);
  await expectFits(page);

  // O link abre fora do aplicativo (outra aba, no navegador). O pedido que ela faz é o da rota 100, assinado.
  const opened = context.waitForEvent('request', (sent) => sent.url().includes('/download?'));
  await password.fill(PASSWORD);
  await button(page, 'Abrir o arquivo').click();
  expect((await opened).url()).toMatch(/^http:\/\/127\.0\.0\.1:4316\/v1\/me\/exports\/[0-9a-f-]{36}\/download\?exp=\d+&u=[0-9a-f-]{36}\.[0-9a-f-]{36}&sig=[0-9a-f]{64}$/);
  await expect(text(page, 'O arquivo foi aberto no navegador. O link vale por 5 minutos.')).toBeVisible();
  await expect.poll(async () => (await privacyState(request)).downloads).toBe(1);
  await expect(field(page, 'Senha atual')).toHaveCount(0);
  // A senha e o link não vão para o console nem para o armazenamento do navegador.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  for (const secret of [PASSWORD, WRONG, '/download?']) {
    expect(stored).not.toContain(secret);
    expect(logs.join('\n')).not.toContain(secret);
  }

  await context.setOffline(true);
  await expect(text(page, 'Você está sem internet. Pedir e baixar a cópia precisa de internet.')).toBeVisible();
  await expect(button(page, /^Baixar a cópia pedida em/)).toBeDisabled();
  await expect(button(page, 'Pedir cópia dos meus dados')).toBeDisabled();
});

test('exportar: EXPORT_TOO_LARGE mostra o motivo e o e-mail do contato de privacidade', async ({ page, request }) => {
  await seed(request, { exports: [{ status: 'failed', failureCode: 'EXPORT_TOO_LARGE' }, { status: 'expired' }] });
  await signIn(page);
  await openPrivacy(page, 'Baixar meus dados');
  await expect(text(page, 'Estado: Falhou')).toBeVisible();
  await expect(text(page, 'Estado: Expirado')).toBeVisible();
  await expect(text(page, 'Seus dados passam do limite. Fale com o contato de privacidade.')).toBeVisible();
  await expect(text(page, 'Contato de privacidade: privacidade@exemplo.test')).toBeVisible();
});

test('histórico de acesso: vazio; com 25 acessos, 20 e depois "Carregar mais"', async ({ page, request }) => {
  await signIn(page);
  await openPrivacy(page, 'Quem acessou meus dados');
  await expect(text(page, 'Ninguém acessou seus dados de saúde.')).toBeVisible();

  await seed(request, { access: 25 });
  await button(page, 'Atualizar').click();
  await expect(text(page, 'Treinador Exemplo (treinador) viu seus dados de saúde em 10/01/2027 às 14:32')).toBeVisible();
  await expect(text(page, 'Treinador Exemplo (treinador) abriu uma foto de refeição em 10/01/2027 às 13:32')).toBeVisible();
  await expect(text(page, 'Treinador Exemplo (treinador) abriu uma foto do seu álbum em 10/01/2027 às 12:32')).toBeVisible();
  await expect(text(page, 'Administrador Exemplo (administrador) viu seus dados de saúde em 10/01/2027 às 11:32')).toBeVisible();
  const items = shown(page, page.getByRole('listitem'));
  await expect(items).toHaveCount(20);
  await expectFits(page);
  await button(page, 'Carregar mais').click();
  await expect(items).toHaveCount(25);
  await expect(button(page, 'Carregar mais')).toHaveCount(0);
});

test('meus dados: nome sem senha; e-mail pede a senha; com a senha o e-mail muda', async ({ page, request }) => {
  await signIn(page);
  await openPrivacy(page, 'Meus dados pessoais');
  await expect(field(page, 'Nome')).toHaveValue('Aluno Exemplo');
  await expectFits(page);
  await field(page, 'Nome').fill('Aluno Exemplo Silva');
  await button(page, 'Salvar').click();
  await expect(text(page, 'Dados salvos.')).toBeVisible();

  await field(page, 'E-mail').fill('aluno.novo@exemplo.test');
  await button(page, 'Salvar').click();
  await expect(shown(page, page.getByText('Para mudar o e-mail ou a data de nascimento, digite a sua senha atual.'))).toBeVisible();
  await field(page, 'Senha atual').fill(WRONG);
  await button(page, 'Salvar').click();
  await expect(alert(page)).toHaveText('Senha incorreta.');
  await field(page, 'Senha atual').fill(PASSWORD);
  await button(page, 'Salvar').click();
  await expect(text(page, 'Dados salvos. Os outros aparelhos saíram da conta.')).toBeVisible();
  await expect(field(page, 'Senha atual')).toHaveValue('');
  expect((await privacyState(request)).people).toContain('aluno.novo@exemplo.test');
});

test('apagar a conta: sem internet desligado e com aviso do registro não enviado; senha errada recusa; com a senha e o aceite volta ao login', async ({ page, context, request }) => {
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  expect((await request.post(`${API}/__meals`, { data: { diary: 'granted' } })).status()).toBe(204);
  await signIn(page);

  // Uma medida gravada sem internet fica pendente no aparelho.
  await context.setOffline(true);
  await page.getByRole('tab', { name: 'Evolução' }).click();
  await button(page, 'Registrar medidas').click();
  await field(page, 'Peso (kg)').fill('80,5');
  await button(page, 'Salvar').click();
  await expect(page).toHaveURL(/\/evolucao$/);
  await openPrivacy(page, 'Apagar minha conta');
  await expect(text(page, 'Este aparelho tem 1 registro que ainda não foi enviado. Se você apagar a conta, ele será perdido.')).toBeVisible();
  await expect(text(page, 'Você está sem internet. Apagar a conta precisa de internet.')).toBeVisible();
  await expect(button(page, 'Apagar minha conta')).toBeDisabled();
  await expectFits(page);

  // Com a rede, a medida sai. Depois disso não há o que perder.
  await context.setOffline(false);
  await expect.poll(async () => ((await (await request.get(`${API}/__measurements`)).json()) as { items: unknown[] }).items.length, { timeout: 60_000 }).toBe(1);

  await field(page, 'Senha atual').fill(PASSWORD);
  await button(page, 'Apagar minha conta').click();
  await expect(alert(page)).toHaveText('Marque "Entendo que não dá para desfazer" para continuar.');
  await shown(page, page.getByRole('checkbox', { name: 'Entendo que não dá para desfazer' })).click();
  await field(page, 'Senha atual').fill(WRONG);
  await button(page, 'Apagar minha conta').click();
  await expect(alert(page)).toHaveText('Senha incorreta.');
  expect((await privacyState(request)).erased).toEqual([]);

  await field(page, 'Senha atual').fill(PASSWORD);
  await button(page, 'Apagar minha conta').click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(text(page, 'Pedido de apagamento recebido.')).toBeVisible();
  expect((await privacyState(request)).erased).toHaveLength(1);
  for (const secret of [PASSWORD, WRONG]) expect(logs.join('\n')).not.toContain(secret);

  // O e-mail antigo não entra mais.
  await page.getByLabel('E-mail').fill(ONE);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
  await expect(alert(page)).toHaveText('E-mail ou senha incorretos.');
});
