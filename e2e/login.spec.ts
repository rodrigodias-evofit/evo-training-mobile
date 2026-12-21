import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';

test.beforeEach(({ request }) => request.post(`${API}/__reset`));

async function signIn(page: Page, password = PASSWORD, email = 'aluno@exemplo.test') {
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

/** Abre a sessão de outro aparelho do mesmo aluno, direto na API. */
async function otherDevice(request: APIRequestContext, deviceLabel: string, email = 'aluno@exemplo.test') {
  const response = await request.post(`${API}/v1/auth/login`, { data: { email, password: PASSWORD, client: 'web', deviceLabel } });
  const { token } = (await response.json()) as { token: string };
  return { authorization: `Bearer ${token}` };
}

async function openDevices(page: Page) {
  await page.getByRole('tab', { name: 'Perfil' }).click();
  await page.getByRole('link', { name: 'Aparelhos' }).click();
  await expect(page).toHaveURL(/\/perfil\/aparelhos$/);
}

async function expectTouchSize(page: Page, names: [role: 'button' | 'checkbox' | 'link' | 'tab', name: string][]) {
  for (const [role, name] of names) {
    const box = await page.getByRole(role, { name }).boundingBox();
    expect(box?.height, name).toBeGreaterThanOrEqual(44);
    expect(box?.width, name).toBeGreaterThanOrEqual(44);
  }
}

test('sem token, toda rota do aplicativo manda para o login', async ({ page }) => {
  for (const path of ['/', '/hoje', '/perfil', '/perfil/aparelhos', '/terms']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('E-mail')).toBeVisible();
  }
  for (const target of [page.getByLabel('E-mail'), page.getByLabel('Senha', { exact: true }), page.getByRole('button', { name: 'Entrar' })]) {
    const box = await target.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
});

test('login correto abre a aba "Hoje" vazia, e o token não fica em armazenamento aberto nem em log', async ({ page, context }) => {
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  const answer = page.waitForResponse(`${API}/v1/auth/login`);
  await page.goto('/login');
  await signIn(page);

  await expect(page).toHaveURL(/\/hoje$/);
  await expect(page.getByText('Nenhuma semana publicada.')).toBeVisible();
  await expect(page.getByText('Seu treinador ainda não aprovou a semana.')).toBeVisible();

  const { token } = (await (await answer).json()) as { token: string };
  expect(token.length).toBeGreaterThan(70);
  const stored = await page.evaluate(async () => JSON.stringify([
    { ...localStorage }, { ...sessionStorage }, document.cookie, document.documentElement.outerHTML,
    (await indexedDB.databases()).map((db) => db.name),
  ]));
  expect(stored).not.toContain(token);
  expect(JSON.stringify(await context.storageState({ indexedDB: true }))).not.toContain(token);
  expect(logs.join('\n')).not.toContain(token);
});

test('senha errada e e-mail travado mostram o erro e mantêm o e-mail', async ({ page }) => {
  await page.goto('/login');
  await signIn(page, 'senha-errada');
  await expect(page.getByRole('alert').filter({ hasText: /^E-mail ou senha incorretos\.$/ })).toBeVisible();
  await expect(page.getByLabel('E-mail')).toHaveValue('aluno@exemplo.test');
  await signIn(page, PASSWORD, 'travado@exemplo.test');
  await expect(page.getByRole('alert').filter({ hasText: 'E-mail ou senha incorretos. Tente de novo em 15 minutos.' })).toBeVisible();
  await expect(page.getByLabel('E-mail')).toHaveValue('travado@exemplo.test');
  await expect(page).toHaveURL(/\/login$/);
});

test('treinador não entra no aplicativo do aluno', async ({ page }) => {
  await page.goto('/login');
  await signIn(page, PASSWORD, 'treinador@exemplo.test');
  await expect(page.getByRole('alert').filter({ hasText: 'O aplicativo é só do aluno.' })).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test('quem tem termos pendentes só vê a tela de termos, até aceitar os dois', async ({ page }) => {
  await page.goto('/login');
  await signIn(page, PASSWORD, 'novo@exemplo.test');
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByText('Termos de uso de teste, versão 1.')).toBeVisible();
  await expect(page.getByText('Aviso de privacidade de teste, versão 1.')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);

  // Voltar no histórico não abre outra tela do aplicativo.
  for (const path of ['/hoje', '/perfil', '/login']) {
    await page.evaluate((to) => {
      window.history.pushState(null, '', to);
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    }, path);
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByText('Termos de uso de teste, versão 1.')).toBeVisible();
    await expect(page.getByText('Nenhuma semana publicada.')).toHaveCount(0);
  }

  const submit = page.getByRole('button', { name: 'Continuar' });
  await expect(submit).toBeDisabled();
  await expectTouchSize(page, [['checkbox', 'Li e aceito: Termos de uso'], ['checkbox', 'Li e aceito: Aviso de privacidade'], ['button', 'Continuar'], ['button', 'Sair da conta']]);
  await page.getByRole('checkbox', { name: 'Li e aceito: Termos de uso' }).click();
  await expect(submit).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Li e aceito: Aviso de privacidade' }).click();
  await submit.click();
  await expect(page).toHaveURL(/\/hoje$/);
  await expect(page.getByText('Nenhuma semana publicada.')).toBeVisible();
});

test('quem não aceita os termos pode sair da conta', async ({ page }) => {
  await page.goto('/login');
  await signIn(page, PASSWORD, 'novo@exemplo.test');
  await page.getByRole('button', { name: 'Sair da conta' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page);
  await expect(page).toHaveURL(/\/hoje$/);
});

test('aparelhos: encerra um, encerra os outros, mostra o vazio e sai ao encerrar este', async ({ page, request }) => {
  const one = await otherDevice(request, 'Navegador Um');
  const two = await otherDevice(request, 'Navegador Dois');
  await page.goto('/login');
  await signIn(page);
  await openDevices(page);
  await expect(page.getByRole('listitem').filter({ hasText: 'Navegador Um' })).toBeVisible();
  await expect(page.getByText('Este aparelho')).toHaveCount(1);
  await expectTouchSize(page, [['button', 'Encerrar Navegador Um'], ['button', 'Encerrar todas as outras'], ['tab', 'Perfil']]);

  await page.getByRole('button', { name: 'Encerrar Navegador Um' }).click();
  await expect(page.getByText('Navegador Um')).toHaveCount(0);
  expect((await request.get(`${API}/v1/me`, { headers: one })).status()).toBe(401);
  expect((await request.get(`${API}/v1/me`, { headers: two })).status()).toBe(200);

  await page.getByRole('button', { name: 'Encerrar todas as outras' }).click();
  await expect(page.getByText('Nenhum outro aparelho com sessão aberta.')).toBeVisible();
  expect((await request.get(`${API}/v1/me`, { headers: two })).status()).toBe(401);

  await page.getByRole('button', { name: 'Encerrar este aparelho' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Sua sessão terminou. Entre de novo.')).toHaveCount(0);
});

test('sessão encerrada por outro aparelho leva ao login com o motivo, e o aluno entra de novo', async ({ page, request }) => {
  await page.goto('/login');
  await signIn(page);
  await expect(page).toHaveURL(/\/hoje$/);
  // Espera a leitura da semana: depois do encerramento, ela mesma levaria ao login.
  await expect(page.getByText('Nenhuma semana publicada.')).toBeVisible();
  const other = await otherDevice(request, 'Navegador Um');
  await request.delete(`${API}/v1/me/sessions`, { headers: other });
  // Uma leitura em segundo plano pode receber o 401 antes do clique: aí o aplicativo já foi para o login sozinho.
  // Os dois caminhos estão certos. Sem leitura em segundo plano, abrir "Aparelhos" faz a leitura que leva ao login.
  await expect(async () => {
    if (/\/login$/.test(page.url())) return;
    await page.getByRole('tab', { name: 'Perfil' }).click({ timeout: 2_000 });
    await page.getByRole('link', { name: 'Aparelhos' }).click({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Sua sessão terminou. Entre de novo.')).toBeVisible();
  await signIn(page);
  await expect(page).toHaveURL(/\/hoje$/);
});

test('sem internet, o aluno continua dentro do aplicativo e a tela de aparelhos explica', async ({ page, context }) => {
  await page.goto('/login');
  await signIn(page);
  // A exportação web baixa cada tela no primeiro uso. No aparelho, todas já estão no pacote.
  await openDevices(page);
  await expect(page.getByText('Este aparelho')).toBeVisible();
  await page.goBack();
  await context.setOffline(true);
  await page.getByRole('link', { name: 'Aparelhos' }).click();
  await expect(page.getByText('Você está sem internet.')).toBeVisible();
  await page.getByRole('tab', { name: 'Hoje' }).click();
  await expect(page.getByText('Nenhuma semana publicada.')).toBeVisible();
  await page.getByRole('tab', { name: 'Perfil' }).click();
  await context.setOffline(false);
  // A aba "Hoje" também oferece a nova tentativa. Fora da tela, ela fica com `inert`.
  const onScreen = page.locator(':not([inert] *)');
  await expect(page.getByText('A lista de aparelhos precisa de internet.').and(onScreen)).toBeVisible();
  await page.getByRole('button', { name: 'Tentar de novo' }).and(onScreen).click();
  await expect(page.getByText('Este aparelho')).toBeVisible();
});
