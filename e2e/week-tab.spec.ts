import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const ONE = 'aluno@exemplo.test';
const OTHER = 'novo@exemplo.test';
const TODAY = 'Dia 3: quarta-feira, 09/01/2030';

// As outras telas da pilha e as outras abas continuam montadas. A biblioteca de rotas as marca com `inert`:
// ninguém as vê, toca nem ouve pelo leitor de tela.
const shown = (page: Page, locator: Locator) => locator.and(page.locator(':not([inert] *)')).filter({ visible: true });
const button = (page: Page, name: string | RegExp) => shown(page, page.getByRole('button', { name, exact: true }));
const link = (page: Page, name: string) => shown(page, page.getByRole('link', { name, exact: true }));
const text = (page: Page, value: string | RegExp) => shown(page, page.getByText(value, { exact: true }));
const headings = (page: Page, name: string | RegExp) => shown(page, page.getByRole('heading', { name }));
const PATHS = { Hoje: /\/hoje$/, Semana: /\/semana$/, Perfil: /\/perfil$/ };
/** Troca de aba e espera a aba nova. Sem a espera, o teste poderia tocar num botão igual da aba que está saindo. */
async function tab(page: Page, name: keyof typeof PATHS) {
  await page.getByRole('tab', { name }).click();
  await expect(page).toHaveURL(PATHS[name]);
  await expect(page.locator('[role=tab]:not([inert] *)', { hasText: name })).toHaveAttribute('aria-selected', 'true');
}

const publish = async (request: APIRequestContext, scenario: string, email = ONE) =>
  expect((await request.post(`${API}/__week`, { data: { email, scenario } })).status()).toBe(204);

async function signIn(page: Page, email = ONE) {
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
}

test.beforeEach(async ({ page, request }) => {
  await request.post(`${API}/__reset`);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
});

// O título do cabeçalho e os rótulos das abas ficam fora da medida de texto: quem os desenha é a biblioteca de rotas.
const TEXTS = '[dir=auto]:not([role=tablist] *):not([aria-level="1"]):not([inert] *)';

/** Nada passa da largura da tela, nenhum texto é cortado e todo alvo tem 44 px. */
async function expectFits(page: Page) {
  const cut = await page.evaluate((texts) => {
    const wide = document.documentElement.clientWidth;
    const found = [...document.querySelectorAll<HTMLElement>(texts)].filter((element) => element.checkVisibility({ visibilityProperty: true }) && element.textContent);
    if (found.length < 5) return ['a tela não tem texto para medir'];
    return found
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.left < 0 || box.right > wide + 0.5 || element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1;
      })
      .map((element) => element.textContent);
  }, TEXTS);
  expect(cut).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  for (const target of await shown(page, page.locator('[role=button], [role=link]:not([aria-label$=", back"]), [role=tab]')).all()) {
    const box = await target.boundingBox();
    const name = (await target.getAttribute('aria-label')) ?? (await target.textContent());
    expect(box?.height, `altura de ${name}`).toBeGreaterThanOrEqual(44);
    expect(box?.width, `largura de ${name}`).toBeGreaterThanOrEqual(44);
  }
}

/** A versão de navegador não lê o tamanho de letra do aparelho. O teste dobra a letra de cada texto da tela. */
const doubleText = (page: Page) => page.evaluate((selector) => {
  const texts = [...document.querySelectorAll<HTMLElement>(selector)];
  const sizes = texts.map((element) => [getComputedStyle(element).fontSize, getComputedStyle(element).lineHeight] as const);
  texts.forEach((element, i) => {
    const [size, line] = sizes[i]!;
    element.style.fontSize = `${Number.parseFloat(size) * 2}px`;
    if (line !== 'normal') element.style.lineHeight = `${Number.parseFloat(line) * 2}px`;
  });
}, TEXTS);

test('a semana publicada: hoje pela API, dia completo, vídeo fora do aplicativo e 360 px', async ({ page, request, context }) => {
  await publish(request, 'published');
  await signIn(page);
  await expect(headings(page, TODAY)).toBeVisible();
  await expect(text(page, '5 séries de 5 repetições')).toBeVisible();
  await expect(text(page, '3 séries de 40 s por lado')).toBeVisible();
  await expect(text(page, /^Carga: 75% do seu 1RM\..*Você ainda não tem marca de 1RM neste exercício\./)).toBeVisible();
  await expect(text(page, 'Carga sem valor. Combine a carga com o seu treinador.')).toBeVisible();
  await expect(text(page, 'Carga: 9,07 kg')).toBeVisible();
  await expect(text(page, 'Nota do treinador: Desça devagar e suba com força.')).toBeVisible();
  await expectFits(page);

  // O endereço vem da consulta da API. O teste não sai para a internet.
  await context.route('https://www.youtube.com/**', (route) => route.fulfill({ contentType: 'text/html', body: 'vídeo' }));
  const opened = context.waitForEvent('page');
  await button(page, 'Ver vídeo de Agachamento. Abre fora do aplicativo.').click();
  const video = await opened;
  await video.waitForURL('https://www.youtube.com/results?search_query=agachamento%20execucao');
  await video.close();

  await tab(page, 'Semana');
  await expect(text(page, 'Semana de 07/01/2030')).toBeVisible();
  await expect(headings(page, /^Dia \d/).first()).toHaveText(TODAY);
  await expect(text(page, 'Próxima semana, a partir de 14/01/2030')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/lesão|readapta/i);
  await expectFits(page);

  await link(page, 'Abrir o dia 1 da próxima semana').click();
  await expect(page).toHaveURL(/\/semana\/1\?semana=proxima$/);
  await expect(headings(page, 'Dia 1: segunda-feira, 14/01/2030')).toBeVisible();
  await page.goBack();
  await link(page, 'Abrir o dia 3').click();
  await expect(page).toHaveURL(/\/semana\/3$/);
  await expect(text(page, 'Faça o máximo de rodadas em 12 minutos.')).toBeVisible();
  await expectFits(page);
});

test('com a letra a 200%, nada é cortado em 360 px', async ({ page, request }) => {
  await publish(request, 'republished');
  await signIn(page);
  await expect(headings(page, TODAY)).toBeVisible();
  await doubleText(page);
  await expectFits(page);
  await tab(page, 'Semana');
  await expect(text(page, 'Semana de 07/01/2030')).toBeVisible();
  await doubleText(page);
  await expectFits(page);
});

test('o dia vira com o aplicativo aberto, e a próxima leitura muda o selo', async ({ page, request }) => {
  await publish(request, 'published');
  await signIn(page);
  await expect(headings(page, TODAY)).toBeVisible();
  await publish(request, 'next-day');
  await tab(page, 'Semana');
  await expect(headings(page, /^Dia \d/).first()).toHaveText('Dia 5: sexta-feira, 11/01/2030');
  await tab(page, 'Hoje');
  await expect(headings(page, 'Dia 5: sexta-feira, 11/01/2030')).toBeVisible();
  await expect(headings(page, TODAY)).toHaveCount(0);
});

test('dia sem treino mostra o próximo; semana que não começou e semana que terminou também se explicam', async ({ page, request }) => {
  await publish(request, 'rest');
  await signIn(page);
  await expect(text(page, 'Hoje não há treino na sua semana.')).toBeVisible();
  await expect(headings(page, 'Dia 5: sexta-feira, 11/01/2030')).toBeVisible();
  for (const [scenario, expected] of [['over', 'A semana publicada já terminou.'], ['next-only', 'A sua semana ainda não começou.']] as const) {
    await publish(request, scenario);
    await tab(page, 'Semana');
    await tab(page, 'Hoje');
    await expect(text(page, expected)).toBeVisible();
  }
  await publish(request, 'return');
  await tab(page, 'Semana');
  await expect(text(page, 'Objetivo da semana: Retorno gradual')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/lesão|readapta/i);
});

test('semana republicada: o resumo aparece nas duas abas e some quando o aluno confirma', async ({ page, request }) => {
  const notice = text(page, 'Seu treinador republicou a semana. Confira as mudanças.');
  await publish(request, 'republished');
  await signIn(page);
  await expect(notice).toBeVisible();
  await expect(text(page, /Dia 3: Agachamento \(subiu\)/)).toBeVisible();
  await tab(page, 'Semana');
  await expect(text(page, 'Semana de 07/01/2030')).toBeVisible();
  await expect(notice).toBeVisible();
  await button(page, 'Li as mudanças').click();
  await expect(notice).toHaveCount(0);
  await tab(page, 'Hoje');
  await expect(headings(page, TODAY)).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('sem internet, a semana já baixada continua, e o vídeo avisa', async ({ page, request, context }) => {
  await publish(request, 'published');
  await signIn(page);
  await tab(page, 'Semana');
  await expect(text(page, 'Semana de 07/01/2030')).toBeVisible();
  await context.setOffline(true);
  await tab(page, 'Hoje');
  await expect(text(page, 'Você está sem internet. O treino continua. O vídeo precisa de internet.')).toBeVisible();
  await expect(headings(page, TODAY)).toBeVisible();
  await expect(button(page, 'O vídeo precisa de internet: Agachamento')).toBeDisabled();
  await expectFits(page);
  await context.setOffline(false);
  await button(page, 'Tentar de novo').click();
  await expect(button(page, 'Ver vídeo de Agachamento. Abre fora do aplicativo.')).toBeEnabled();
});

test('outro aluno entra no mesmo aparelho e não vê a semana nem a leitura do anterior, nem por um instante', async ({ page, request }) => {
  await publish(request, 'republished');
  await publish(request, 'republished', OTHER);
  await signIn(page);
  await button(page, 'Li as mudanças').click();

  // Encerrar este aparelho é sair da conta.
  await tab(page, 'Perfil');
  await page.getByRole('link', { name: 'Aparelhos' }).filter({ visible: true }).click();
  await button(page, 'Encerrar este aparelho').click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('body')).not.toContainText('09/01/2030');

  // Segura a resposta da semana e guarda todo texto que passar pela tela enquanto isso.
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`${API}/v1/athletes/me/weeks/current`, async (route) => {
    await held;
    await route.continue();
  });
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => void seen.push(document.body.innerText)).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await signIn(page, OTHER);
  await page.getByRole('checkbox', { name: 'Li e aceito: Termos de uso' }).click();
  await page.getByRole('checkbox', { name: 'Li e aceito: Aviso de privacidade' }).click();
  await button(page, 'Continuar').click();
  await expect(text(page, 'Carregando…')).toBeVisible();
  await page.waitForTimeout(2_000); // passa do tempo em que a cópia do aparelho apareceria
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen.join('\n'));
  expect(seen).toContain('Carregando');
  expect(seen).not.toMatch(/Dia \d|2030|Agachamento/);
  release();
  await expect(headings(page, TODAY)).toBeVisible();
  await expect(text(page, 'Seu treinador republicou a semana. Confira as mudanças.')).toBeVisible();
});
