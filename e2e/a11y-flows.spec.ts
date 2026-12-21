import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

// HIST-ET-028, critério 12 (aparelho): os três fluxos do aluno da lista de acessibilidade, sem leitor de tela.
// Em cada passo, todo controle visível tem rótulo de acessibilidade e nenhum tem `tabindex` positivo; assim a ordem de foco
// segue a ordem do DOM. O teste percorre os controles nessa ordem e confere que os rótulos do roteiro aparecem na ordem dele.
// O leitor de tela (VoiceOver e TalkBack) e o aparelho físico continuam "pendente de pessoa" em `docs/a11y-checklist.md`.
const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const ONE = 'aluno@exemplo.test';

// As outras telas da pilha continuam montadas, marcadas com `inert`.
const shown = (page: Page, locator: Locator) => locator.and(page.locator(':not([inert] *)')).filter({ visible: true });
const button = (page: Page, name: string) => shown(page, page.getByRole('button', { name, exact: true }));
const text = (page: Page, value: string) => shown(page, page.getByText(value, { exact: true }));

interface Control { role: string; name: string; tabIndex: number }

/** Controles visíveis da tela de cima da pilha, na ordem do DOM, com o nome acessível. Uma leitura só, no navegador. */
function controls(page: Page): Promise<Control[]> {
  return page.evaluate(() => {
    const selector = 'button, a, input, select, textarea, [role=button], [role=link], [role=radio], [role=checkbox], [role=switch], [role=tab]';
    const visible = (el: Element) => {
      if (el.closest('[inert]')) return false;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    return [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => {
      const outer = el.parentElement?.closest(selector); // um controle dentro de outro conta uma vez só: vale o de fora
      return visible(el) && !(outer && visible(outer));
    }).map((el) => {
      const labelled = el.getAttribute('aria-labelledby');
      const byId = labelled ? labelled.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '';
      const forLabel = el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent ?? '' : '';
      const name = (el.getAttribute('aria-label') || byId || forLabel || (el.tagName === 'INPUT' ? '' : el.textContent) || '').trim();
      return { role: el.getAttribute('role') ?? el.tagName.toLowerCase(), name, tabIndex: el.tabIndex };
    });
  });
}

/**
 * Todo controle tem rótulo, nenhum tem `tabindex` positivo e os rótulos do roteiro aparecem nesta ordem.
 * Cada item do roteiro é um texto exato ou uma expressão que o nome do controle precisa casar.
 */
async function expectFlow(page: Page, step: string, script: (string | RegExp)[]) {
  const list = await controls(page);
  expect(list.filter(({ name }) => name === '').map(({ role }) => role), `${step}: controle sem rótulo`).toEqual([]);
  expect(list.filter(({ tabIndex }) => tabIndex > 0).map(({ name }) => name), `${step}: tabindex positivo muda a ordem de foco`).toEqual([]);
  let at = 0;
  for (const wanted of script) {
    const found = list.findIndex(({ name }, i) => i >= at && (typeof wanted === 'string' ? name === wanted : wanted.test(name)));
    expect(found, `${step}: "${String(wanted)}" depois de "${list[at - 1]?.name ?? 'início'}" na ordem de foco; ordem lida: ${list.map(({ name }) => name).join(' | ')}`).toBeGreaterThanOrEqual(0);
    at = found + 1;
  }
}

test.beforeEach(async ({ page, request }) => {
  await page.route('**/_expo/static/**', (route) => route.fulfill({ path: resolve('dist-web', `.${decodeURIComponent(new URL(route.request().url()).pathname)}`) }));
  await request.post(`${API}/__reset`);
  expect((await request.post(`${API}/__control`, { data: { trainingWeekFor: ONE } })).status()).toBe(204);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
  await expect(button(page, 'Entrar')).toBeVisible();
  await expectFlow(page, 'entrada', ['E-mail', 'Senha', 'Entrar']);
  const pack = page.waitForResponse((response) => response.url().endsWith('/v1/athletes/me/offline-pack') && response.status() === 200);
  await page.getByLabel('E-mail').fill(ONE);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
  await pack;
});

test('fluxo 1: o aluno registra uma série do treino sem internet e vê o contador de pendentes', async ({ page, context }) => {
  await context.setOffline(true);
  await expect(button(page, 'Iniciar treino')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Hoje' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  await expectFlow(page, 'Hoje', ['Iniciar treino', 'Hoje', 'Semana', 'Treino', 'Perfil', 'Refeições', 'Evolução']);
  await button(page, 'Iniciar treino').click();
  const row = shown(page, page.locator('[aria-label="Série 1: Agachamento"]'));
  await expect(row).toBeVisible();
  await expectFlow(page, 'treino do dia', [
    'Ajustar descanso de Agachamento', 'Iniciar descanso da série 1',
    'Carga (kg)', 'Repetições', 'RPE (1 a 10)', 'Salvar a série 1 de Agachamento', 'Senti dor em Agachamento', 'Finalizar treino', 'Hoje',
  ]);
  await row.getByLabel('Repetições').fill('5');
  await row.getByLabel('Carga (kg)').fill('40');
  await button(page, 'Salvar a série 1 de Agachamento').click();
  await expect(shown(page, page.getByTestId('pending-count'))).toHaveText('2 para enviar');
  await expectFlow(page, 'contador', ['Salvar a série 2 de Agachamento', 'Registros neste aparelho']);
});

test('fluxo 2: o aluno abre o WOD, informa o tempo e salva', async ({ page }) => {
  await page.getByRole('tab', { name: 'Treino' }).click();
  const fran = shown(page, page.getByRole('link', { name: /^Abrir o treino Fran de teste/ }));
  await expect(fran).toBeVisible();
  await expectFlow(page, 'lista de WOD', [/^Abrir o treino Fran de teste/, /^Abrir o treino AMRAP de teste/]);
  await fran.click();
  await expect(shown(page, page.getByRole('heading', { name: 'Fran de teste' }))).toBeVisible();
  await expectFlow(page, 'WOD', ['Rx', 'Escalado', 'Tempo (m:ss)', 'Salvar resultado']);
  await shown(page, page.getByRole('radio', { name: 'Rx' })).click();
  await shown(page, page.getByLabel('Tempo (m:ss)')).fill('9:30');
  await button(page, 'Salvar resultado').click();
  await expect(text(page, 'Rx · 9:30')).toBeVisible();
});

test('fluxo 4: o aluno abre as autorizações, lê o texto, ativa e revoga', async ({ page }) => {
  await page.getByRole('tab', { name: 'Perfil' }).click();
  await expect(shown(page, page.getByRole('link', { name: /^Autorizações/ }))).toBeVisible();
  await expectFlow(page, 'perfil', [/^Autorizações/]);
  await shown(page, page.getByRole('link', { name: /^Autorizações/ })).click();
  await expect(page).toHaveURL(/\/perfil\/autorizacoes$/);
  await expect(shown(page, page.getByRole('link', { name: /^Estimativa de gordura\./ }))).toBeVisible();
  await expectFlow(page, 'lista de autorizações', [
    /^Dados de saúde\./, /^Diário de saúde\./, /^Análise de refeição por IA\./, /^Álbum de evolução\./, /^Álbum para o treinador\./, /^Estimativa de gordura\./,
  ]);
  await shown(page, page.getByRole('link', { name: /^Dados de saúde/ })).click();
  await expect(text(page, 'Texto de teste de health, versão 1.')).toBeVisible();
  await expectFlow(page, 'autorização', ['Ativar', 'Agora não']);
  await button(page, 'Ativar').click();
  await expect(text(page, 'Estado: Ativa')).toBeVisible();
  await expectFlow(page, 'autorização ativa', ['Manter guardado, sem uso', 'Apagar agora', 'Revogar autorização']);
  await button(page, 'Revogar autorização').click();
  await expect(text(page, 'Estado: Revogada')).toBeVisible();
  await expectFlow(page, 'autorização revogada', ['Ativar']);
});

test('a série tem um único botão de descanso, o intervalo é numerado e o relógio geral continua', async ({ page, context }) => {
  await context.setOffline(true);
  const base = Date.now();
  const at = (seconds: number) => page.clock.setFixedTime(new Date(base + seconds * 1000));
  await at(0);
  await button(page, 'Iniciar treino').click();
  const total = shown(page, page.getByRole('timer', { name: 'Tempo total' }));
  const rest = shown(page, page.getByRole('timer', { name: 'Descanso' }));
  await expect(total).toHaveText('00:00');
  await expect(text(page, 'Descanso 01:15')).toBeVisible();
  await expect(text(page, 'Definido pelo treinador')).toBeVisible();
  await expect(text(page, 'Série 2 de 7')).toHaveCount(0);
  await at(20);
  await expect(text(page, 'Em execução')).toBeVisible();
  await expect(shown(page, page.getByRole('button', { name: /^Iniciar descanso/ }))).toHaveCount(1);
  await button(page, 'Iniciar descanso da série 1').click();
  await expect(text(page, '1º intervalo')).toBeVisible();
  await expect(text(page, 'Descanso 1')).toBeVisible();
  await expect(button(page, 'Iniciar descanso da série 1')).toHaveCount(0);
  await expect(rest).toHaveText('01:15');
  await at(35);
  await expect(rest).toHaveText('01:00');
  await button(page, 'Pausar').click();
  await expect(text(page, 'Descanso pausado')).toBeVisible();
  await at(90);
  await expect(total).toHaveText('01:30');
  await expect(rest).toHaveText('01:00');
  await button(page, 'Retomar').click();
  await expect(text(page, '1º intervalo')).toBeVisible();
  await button(page, 'Ajustar descanso de Agachamento').click();
  await button(page, '00:30').click();
  await button(page, 'Aplicar').click();
  await expect(rest).toHaveText('00:15');
  const row = shown(page, page.locator('[aria-label="Série 1: Agachamento"]'));
  await row.getByLabel('Carga (kg)').fill('40');
  await row.getByLabel('Repetições').fill('5');
  await row.getByLabel('RPE (1 a 10)').fill('7');
  await at(105);
  await expect(text(page, 'Série 2 de 7')).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(text(page, '1 série concluída · Descanso 00:30')).toBeVisible();
  await expect(total).toHaveText('01:45');
  await expect(text(page, 'Seu ajuste')).toBeVisible();
  await button(page, 'Revisar séries').click();
  await button(page, 'Revisar série 1 de Agachamento').click();
  await expect(row.getByLabel('Carga (kg)')).toHaveValue('40');
  await expect(row.getByLabel('Repetições')).toHaveValue('5');
  await expect(row.getByLabel('RPE (1 a 10)')).toHaveValue('7');
  await row.getByLabel('Repetições').fill('6');
  await button(page, 'Salvar a série 1 de Agachamento').click();
  await expect(text(page, 'Série 2 de 7')).toBeVisible();
  await expect(text(page, 'Em execução')).toBeVisible();
  await button(page, 'Iniciar descanso da série 2').click();
  await expect(text(page, '2º intervalo')).toBeVisible();
  await expect(text(page, 'Descanso 2')).toBeVisible();
  await expect(rest).toHaveText('00:30');
  await button(page, 'Ajustar descanso de Agachamento').click();
  await button(page, 'Usar tempo do treinador · 01:15').click();
  await expect(rest).toHaveText('01:15');
  await button(page, 'Zerar').click();
  await expect(rest).toHaveCount(0);
  await expect(total).toBeInViewport();
  await button(page, 'Finalizar treino').click();
  await expect(text(page, '1 série concluída · Descanso 00:30')).toBeVisible();
});

test('ao voltar de uma suspensão, salva o rascunho uma vez e passa ao próximo exercício', async ({ page, context }) => {
  await context.setOffline(true);
  await button(page, 'Iniciar treino').click();
  for (let i = 1; i <= 6; i++) await button(page, 'Salvar a série ' + i + ' de Agachamento').click();
  const now = Date.now();
  await page.clock.setFixedTime(new Date(now));
  await button(page, 'Iniciar descanso da série 7').click();
  await shown(page, page.getByLabel('Repetições', { exact: true })).fill('8');
  await page.goBack();
  await page.clock.setFixedTime(new Date(now + 48000));
  await button(page, 'Continuar treino').click();
  await expect(shown(page, page.getByRole('timer', { name: 'Descanso' }))).toHaveText('00:27');
  await expect(shown(page, page.getByLabel('Repetições', { exact: true }))).toHaveValue('8');
  await page.clock.setFixedTime(new Date(now + 90000));
  await expect(button(page, 'Salvar a série 1 de Supino')).toBeVisible();
  await expect(shown(page, page.getByTestId('pending-count'))).toHaveText('8 para enviar');
  await expect(text(page, '7 séries concluídas · Descanso 01:15')).toBeVisible();
});

test('dados inválidos no fim do descanso mantêm a série aberta para correção', async ({ page, context }) => {
  await context.setOffline(true);
  await button(page, 'Iniciar treino').click();
  await button(page, 'Iniciar descanso da série 1').click();
  const reps = shown(page, page.getByLabel('Repetições', { exact: true }));
  await reps.fill('1000');
  await page.clock.setFixedTime(new Date(Date.now() + 80000));
  await expect(text(page, 'Informe as repetições de 0 a 999.')).toBeVisible();
  await expect(reps).toHaveValue('1000');
  await reps.fill('12');
  await button(page, 'Encerrar descanso e avançar').click();
  await expect(text(page, 'Série 2 de 7')).toBeVisible();
});
