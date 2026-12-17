import { expect, test, type Page } from '@playwright/test';

const TOKEN = 'token-de-teste-do-mock';

async function signIn(page: Page, password: string) {
  await page.getByLabel('E-mail').fill('aluno@exemplo.test');
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

test('sem token, a aba "Hoje" manda para o login', async ({ page }) => {
  for (const path of ['/', '/hoje']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  }
  for (const target of [page.getByLabel('E-mail'), page.getByLabel('Senha'), page.getByRole('button', { name: 'Entrar' })]) {
    const box = await target.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
});

test('login correto abre a aba "Hoje" vazia, e o token não fica em armazenamento aberto nem em log', async ({ page, context }) => {
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  await page.goto('/login');
  await signIn(page, 'senha-de-teste-10');

  await expect(page).toHaveURL(/\/hoje$/);
  await expect(page.getByText('Nenhuma semana publicada.')).toBeVisible();
  await expect(page.getByText('Seu treinador ainda não aprovou a semana.')).toBeVisible();

  const stored = await page.evaluate(async () => JSON.stringify([
    { ...localStorage }, { ...sessionStorage }, document.cookie, document.documentElement.outerHTML,
    (await indexedDB.databases()).map((db) => db.name),
  ]));
  expect(stored).not.toContain(TOKEN);
  expect(JSON.stringify(await context.storageState({ indexedDB: true }))).not.toContain(TOKEN);
  expect(logs.join('\n')).not.toContain(TOKEN);
});

test('senha errada mostra o erro e mantém o e-mail', async ({ page }) => {
  await page.goto('/login');
  await signIn(page, 'senha-errada');
  await expect(page.getByRole('alert').filter({ hasText: 'E-mail ou senha incorretos.' })).toBeVisible();
  await expect(page.getByLabel('E-mail')).toHaveValue('aluno@exemplo.test');
  await expect(page).toHaveURL(/\/login$/);
});
