import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

// HIST-ET-028, critério 11 (aparelho): nas telas principais do aplicativo, na versão web a 360 × 740, cada controle visível
// é medido com `getBoundingClientRect`. O relatório `test-results/touch-targets-report.json` lista os que ficam abaixo de
// 44 × 44 pontos (nome, rota, tamanho). O teste reprova um controle primário abaixo de 44 (botão, campo, aba, link de menu)
// e só avisa os secundários. Cada tela também cabe em 360 px, sem rolagem horizontal da página.
const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const ONE = 'aluno@exemplo.test';
const MIN = 44;
const REPORT = resolve('test-results', 'touch-targets-report.json');

// As outras telas da pilha continuam montadas, marcadas com `inert`.
const shown = (page: Page, locator: Locator) => locator.and(page.locator(':not([inert] *)')).filter({ visible: true });
const button = (page: Page, name: string) => shown(page, page.getByRole('button', { name, exact: true }));
const link = (page: Page, name: string | RegExp) => shown(page, page.getByRole('link', { name: typeof name === 'string' ? new RegExp(`^${name}`) : name }));

interface Control { name: string; role: string; width: number; height: number; secondary: boolean }
interface Finding { route: string; name: string; role: string; width: number; height: number }
interface Screen { route: string; controls: number; overflow: string[]; scrollWidth: number }

/**
 * Controles visíveis da tela de cima da pilha, medidos no navegador. Secundário: a seta de voltar do cabeçalho, desenhada
 * pela biblioteca de navegação (igual em todas as pilhas); ela entra no relatório só como aviso.
 */
function measure(page: Page): Promise<{ controls: Control[]; overflow: string[]; scrollWidth: number; innerWidth: number }> {
  return page.evaluate(() => {
    const visible = (el: Element) => {
      if (el.closest('[inert]')) return false;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    const name = (el: Element) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const selector = 'button, a, input, select, textarea, [role=button], [role=link], [role=radio], [role=checkbox], [role=switch], [role=tab]';
    const seen = new Set<Element>();
    const controls = [...document.querySelectorAll(selector)].filter((el) => {
      // Um `a` com `role=button` ou um `input` dentro de um `label` contam uma vez só: vale o de fora.
      const outer = el.parentElement?.closest(selector);
      if (outer && visible(outer)) return false;
      if (seen.has(el)) return false;
      seen.add(el);
      return visible(el);
    }).map((el) => {
      const box = el.getBoundingClientRect();
      return {
        name: name(el), role: el.getAttribute('role') ?? el.tagName.toLowerCase(),
        width: Math.round(box.width * 10) / 10, height: Math.round(box.height * 10) / 10,
        secondary: (el.getAttribute('aria-label') ?? '').endsWith(', back'),
      };
    });
    // Elemento fora da tela, salvo dentro de um contêiner com rolagem lateral própria.
    const scrolls = (el: Element) => {
      for (let up = el.parentElement; up; up = up.parentElement) if (['auto', 'scroll'].includes(getComputedStyle(up).overflowX)) return true;
      return false;
    };
    const overflow = [...document.querySelectorAll('body *')]
      .filter((el) => visible(el) && el.getBoundingClientRect().right > innerWidth + 1 && !scrolls(el))
      .map((el) => `${el.tagName.toLowerCase()} "${name(el).slice(0, 40)}" right=${Math.round(el.getBoundingClientRect().right)}`);
    return { controls, overflow, scrollWidth: document.documentElement.scrollWidth, innerWidth };
  });
}

test('critério 11: telas principais do aplicativo a 360 px, sem rolagem lateral e sem controle primário abaixo de 44 pontos', async ({ page, request }) => {
  test.setTimeout(180_000);
  await page.route('**/_expo/static/**', (route) => route.fulfill({ path: resolve('dist-web', `.${decodeURIComponent(new URL(route.request().url()).pathname)}`) }));
  await request.post(`${API}/__reset`);
  for (const [path, data] of [
    ['/__control', { trainingWeekFor: ONE }],
    ['/__consents', { email: ONE }],
    ['/__album', { email: ONE, seed: [{ angle: 'front', daysAgo: 7 }, { angle: 'front', daysAgo: 0 }] }],
    ['/__measurements', { email: ONE, seed: [{ id: '00000000-0000-7000-8000-000000028001', daysAgo: 7, weightKg: 80 }, { id: '00000000-0000-7000-8000-000000028002', daysAgo: 0, weightKg: 79 }] }],
  ] as const) expect((await request.post(`${API}${path}`, { data })).status()).toBe(204);
  await page.setViewportSize({ width: 360, height: 740 });

  const findings: Finding[] = [];
  const screens: Screen[] = [];
  /** Mede a tela aberta. `route` é o endereço sem o servidor. */
  async function check(ready: Locator) {
    await expect(ready).toBeVisible({ timeout: 30_000 });
    const route = new URL(page.url()).pathname;
    const { controls, overflow, scrollWidth } = await measure(page);
    screens.push({ route, controls: controls.length, overflow, scrollWidth });
    for (const one of controls) {
      if (one.width >= MIN && one.height >= MIN) continue;
      findings.push({ route, name: one.name, role: one.role, width: one.width, height: one.height, ...(one.secondary ? { secondary: true } : {}) });
    }
  }

  await page.goto('/login');
  await check(button(page, 'Entrar'));
  await page.getByLabel('E-mail').fill(ONE);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  const pack = page.waitForResponse((response) => response.url().endsWith('/v1/athletes/me/offline-pack') && response.status() === 200);
  await button(page, 'Entrar').click();
  await pack;

  await check(button(page, 'Iniciar treino'));
  await button(page, 'Iniciar treino').click();
  await check(shown(page, page.locator('[aria-label="Série 1: Agachamento"]')));

  await page.getByRole('tab', { name: 'Semana' }).click();
  await expect(page).toHaveURL(/\/semana$/);
  await check(link(page, /^Abrir o dia 1/).first());

  await page.getByRole('tab', { name: 'Treino' }).click();
  await check(link(page, /^Abrir o treino Fran de teste/));
  await link(page, /^Abrir o treino Fran de teste/).click();
  await check(shown(page, page.getByRole('heading', { name: 'Fran de teste' })));

  await page.getByRole('tab', { name: 'Refeições' }).click();
  await check(button(page, 'Nova refeição'));
  await button(page, 'Nova refeição').click();
  await check(shown(page, page.getByLabel('O que você comeu', { exact: true })));

  await page.getByRole('tab', { name: 'Evolução' }).click();
  await check(button(page, 'Registrar medidas'));
  await button(page, 'Registrar medidas').click();
  await check(shown(page, page.getByLabel('Peso (kg)', { exact: true })));
  await page.goBack();
  await link(page, 'Ver histórico').click();
  await check(shown(page, page.getByRole('button', { name: /^Editar a medida/ })).first());
  await page.goBack();
  await button(page, 'Álbum de evolução').click();
  await check(button(page, 'Adicionar foto'));
  await button(page, 'Adicionar foto').click();
  await check(button(page, 'Galeria'));

  await page.getByRole('tab', { name: 'Perfil' }).click();
  await check(link(page, 'Autorizações'));
  await link(page, 'Autorizações').click();
  await check(link(page, 'Dados de saúde'));
  await link(page, 'Dados de saúde').click();
  await check(button(page, 'Revogar autorização'));
  await page.goBack();
  await page.goBack();
  await link(page, 'Minha ficha').click();
  await check(shown(page, page.getByRole('switch', { name: 'Aparecer no quadro da turma' })));
  await page.goBack();
  await link(page, 'Privacidade e meus dados').click();
  await check(link(page, 'Baixar meus dados'));
  await link(page, 'Baixar meus dados').click();
  await check(button(page, 'Pedir cópia dos meus dados'));

  const primary = findings.filter((one) => !('secondary' in one));
  const report = {
    generatedAt: new Date().toISOString(), viewport: { width: 360, height: 740 }, minimum: MIN,
    screens, primary, secondary: findings.filter((one) => 'secondary' in one),
  };
  mkdirSync(resolve('test-results'), { recursive: true });
  writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`);
  await test.info().attach('touch-targets-report.json', { path: REPORT, contentType: 'application/json' });
  for (const warn of report.secondary) console.warn(`aviso: ${warn.route} "${warn.name}" ${warn.width}×${warn.height}`);

  expect(screens.length).toBeGreaterThanOrEqual(17);
  expect(screens.filter(({ scrollWidth }) => scrollWidth > 360).map(({ route, scrollWidth }) => `${route}: ${scrollWidth}px`), 'rolagem lateral').toEqual([]);
  expect(screens.flatMap(({ route, overflow }) => overflow.map((one) => `${route}: ${one}`)), 'elemento fora da tela').toEqual([]);
  expect(primary.map(({ route, name, width, height }) => `${route}: "${name}" ${width}×${height}`), 'controle primário abaixo de 44 pontos').toEqual([]);
});
